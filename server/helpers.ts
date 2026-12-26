import crypto from 'crypto';
import { db } from '../src/db/index.ts';
import { auditLogs, notifications } from '../src/db/schema.ts';
import type { AppNotification, SystemSettings, UserRole } from '../src/types/domain.ts';
import { sendPushToUser } from './webPush.ts';
import { sendFcmToUser } from './fcmPush.ts';

export function makeId(prefix = 'id'): string {
  const rand = crypto.randomBytes(4).toString('hex');
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(storedHash, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function createOpaqueSessionToken(): { token: string; tokenHash: string; expiresAt: string } {
  const token = `dlb_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  return { token, tokenHash, expiresAt };
}

export function generateSecureOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateOrderNumber(): string {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const r = crypto.randomInt(1000, 9999);
  return `DLB-${y}${m}${d}-${r}`;
}

export function normalizeFlyerCode(raw: string): string {
  let clean = raw.trim().toUpperCase();
  if (clean.startsWith('DOLABY:')) {
    clean = clean.slice('DOLABY:'.length);
  }
  return clean.replace(/\s+/g, '');
}

export function randomChunk(len = 4): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = crypto.randomBytes(len);
  return Array.from(buf, (v) => chars[v % chars.length]).join('');
}

export const DEFAULT_SERVER_SETTINGS: SystemSettings = {
  companyNameAr: 'دولابي',
  companyNameEn: 'DOLABY',
  supportPhone: '',
  supportEmail: '',
  currency: 'EGP',
  defaultLanguage: 'ar',
  timezone: 'Africa/Cairo',
  minOrderPieces: 3,
  expressFee: null,
  tokenUnitValue: null,
  tokenRulesNote: '',
  activePricingVersion: 'v1',
  otpValidityMinutes: 30,
  otpMaxAttempts: 5,
  businessHours: 'السبت إلى الخميس — 9 صباحاً حتى 10 مساءً',
  cancellationPolicy: '',
  refundPolicy: '',
  fcmEnabled: false,
  smsProviderConfigured: false,
  whatsappProviderConfigured: false,
  vodafoneCashNumber: '',
  instapayHandle: '',
  instapayLink: '',
  transferInstructions: '',
  updatedAt: new Date().toISOString(),
};

export async function recordAuditLog(params: {
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  previousValue?: string | null;
  newValue?: string | null;
  reason?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      id: makeId('aud'),
      userId: params.userId,
      userName: params.userName,
      userRole: params.userRole,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      previousValue: params.previousValue ?? null,
      newValue: params.newValue ?? null,
      reason: params.reason ?? null,
      metadata: params.metadata ?? {},
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

export async function recordNotification(params: {
  userId: string;
  title: string;
  body: string;
  type: AppNotification['type'];
  orderId?: string | null;
}): Promise<void> {
  try {
    await db.insert(notifications).values({
      id: makeId('ntf'),
      userId: params.userId,
      title: params.title,
      body: params.body,
      type: params.type,
      orderId: params.orderId ?? null,
      read: false,
      createdAt: new Date().toISOString(),
    });
    // Fire-and-forget Web Push + native FCM so background/closed-app alerts never block core transactions
    void sendPushToUser(params.userId, {
      title: params.title,
      body: params.body,
      type: params.type,
      orderId: params.orderId ?? null,
      url: '/',
    });
    void sendFcmToUser(params.userId, {
      title: params.title,
      body: params.body,
      type: params.type,
      orderId: params.orderId ?? null,
    });
  } catch (err) {
    console.error('Failed to write notification:', err);
  }
}
