import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';
import { hasPermission } from '../lib/rbac.ts';
import type { AppUser, Permission, UserRole } from '../types/domain.ts';

export const SESSION_COOKIE_NAME = 'dolaby_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface AuthRequest extends Request {
  authToken?: DecodedIdToken;
  authUid?: string;
  authSource?: 'bearer' | 'cookie';
  sessionTokenHash?: string;
  dbUser?: AppUser;
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const raw of parts) {
    const idx = raw.indexOf('=');
    if (idx === -1) continue;
    const key = raw.slice(0, idx).trim();
    if (key === name) {
      const value = raw.slice(idx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function verifyCookieCsrf(req: Request): boolean {
  const expectedHostRaw = req.headers['x-forwarded-host'] || req.headers.host || '';
  const expectedHost = String(Array.isArray(expectedHostRaw) ? expectedHostRaw[0] : expectedHostRaw)
    .split(',')[0]
    .trim()
    .toLowerCase();

  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim()) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        return false;
      }
      if (expectedHost && originHost === expectedHost) {
        return true;
      }
    } catch {
      return false;
    }
  }

  const customHeader = req.headers['x-requested-with'];
  return typeof customHeader === 'string' && customHeader.trim().length > 0;
}

export function mapDbUserToAppUser(row: typeof users.$inferSelect): AppUser {
  return {
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    whatsappPhone: row.whatsappPhone,
    city: row.city,
    district: row.district,
    street: row.street,
    building: row.building,
    floor: row.floor,
    apartment: row.apartment,
    profileCompleted: row.profileCompleted,
    role: row.role as UserRole,
    customPermissions: row.customPermissions ?? undefined,
    status: row.status === 'suspended' ? 'suspended' : 'active',
    department: row.department,
    jobTitle: row.jobTitle,
    availability: (row.availability as AppUser['availability']) ?? 'available',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  let source: 'bearer' | 'cookie' = 'bearer';

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
    source = 'bearer';
  } else {
    const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
    if (cookieToken) {
      token = cookieToken;
      source = 'cookie';
    }
  }

  if (!token) {
    res.status(401).json({ error: 'غير مصرح: يرجى تسجيل الدخول.' });
    return;
  }

  if (source === 'cookie' && STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
    if (!verifyCookieCsrf(req)) {
      res.status(403).json({ error: 'تم رفض الطلب لحماية الجلسة.' });
      return;
    }
  }

  req.authSource = source;
  let resolvedUid: string | null = null;

  // 1. Check opaque manual-auth session token stored hashed in Cloud SQL
  if (token.startsWith('dlb_')) {
    try {
      const tokenHash = hashSessionToken(token);
      const sessRows = await db
        .select()
        .from(userSessions)
        .where(eq(userSessions.tokenHash, tokenHash))
        .limit(1);
      const sess = sessRows[0];
      if (!sess || new Date(sess.expiresAt).getTime() <= Date.now()) {
        if (sess) {
          await db.delete(userSessions).where(eq(userSessions.tokenHash, tokenHash));
        }
        if (source === 'cookie') {
          clearSessionCookie(res);
        }
        res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول.' });
        return;
      }
      resolvedUid = sess.uid;
      req.sessionTokenHash = tokenHash;
    } catch (error) {
      console.error('Session verification error:', error);
      res.status(500).json({ error: 'تعذر التحقق من الجلسة حالياً.' });
      return;
    }
  } else {
    // 2. Otherwise verify Firebase ID token (Google Sign-In)
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      req.authToken = decoded;
      resolvedUid = decoded.uid;
    } catch (error) {
      console.error('Error verifying Firebase ID token:', error);
      res.status(401).json({ error: 'غير مصرح: انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول.' });
      return;
    }
  }

  req.authUid = resolvedUid;

  try {
    const rows = await db.select().from(users).where(eq(users.uid, resolvedUid)).limit(1);
    if (rows[0]) {
      if (rows[0].status === 'suspended') {
        res.status(403).json({ error: 'تم تعليق هذا الحساب. يرجى التواصل مع إدارة دولابي.' });
        return;
      }
      req.dbUser = mapDbUserToAppUser(rows[0]);
    }
    next();
  } catch (error) {
    console.error('Database lookup error in requireAuth:', error);
    res.status(500).json({ error: 'تعذر التحقق من بيانات الحساب حالياً.' });
  }
};

export function requireDbUser(req: AuthRequest, res: Response): AppUser | null {
  if (!req.dbUser) {
    res.status(401).json({ error: 'يرجى إكمال تسجيل الدخول أولاً.' });
    return null;
  }
  return req.dbUser;
}

export function requirePermission(
  req: AuthRequest,
  res: Response,
  permission: Permission
): AppUser | null {
  const user = requireDbUser(req, res);
  if (!user) return null;
  if (!hasPermission(user.role, permission, user.customPermissions)) {
    res.status(403).json({ error: 'ليس لديك صلاحية لتنفيذ هذا الإجراء.' });
    return null;
  }
  return user;
}
