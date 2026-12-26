import 'dotenv/config';
import { randomBytes } from 'crypto';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  addresses,
  auditLogs,
  clothingItems,
  complaintMessages,
  complaints,
  deliveryRoutes,
  fcmTokens,
  flyerBatches,
  flyerMovements,
  flyers,
  notifications,
  orderDeliveryOtps,
  orders,
  orderStatusHistory,
  paymentTopups,
  pricingVersions,
  pushSubscriptions,
  serviceAreas,
  systemSettings,
  userCredentials,
  userSessions,
  users,
  walletAccounts,
  walletTransactions,
} from './src/db/schema.ts';
import {
  clearSessionCookie,
  mapDbUserToAppUser,
  parseCookieValue,
  requireAuth,
  requireDbUser,
  requirePermission,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyCookieCsrf,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  canTransitionOrder,
  hasPermission,
  ORDER_STATUS_LABELS,
  WALLET_TX_LABELS,
} from './src/lib/rbac.ts';
import {
  createOpaqueSessionToken,
  DEFAULT_SERVER_SETTINGS,
  generateOrderNumber,
  generateSecureOtp,
  hashPassword,
  makeId,
  normalizeFlyerCode,
  randomChunk,
  recordAuditLog,
  recordNotification,
  sha256Hex,
  verifyPassword,
} from './server/helpers.ts';
import {
  createPaymobIntention,
  getPaymobConfig,
  resolveAppBaseUrl,
  verifyPaymobHmac,
} from './server/paymob.ts';
import {
  countAllPushSubscriptions,
  countPushSubscriptionsForUser,
  ensureVapidConfigured,
  getPublicVapidKey,
  isPushConfigured,
  sendPushToUser,
  subscriptionIdFromEndpoint,
  validatePushEndpoint,
} from './server/webPush.ts';
import {
  countAllFcmTokens,
  countFcmTokensForUser,
  fcmTokenId,
  normalizeFcmToken,
  sendFcmToUser,
} from './server/fcmPush.ts';
import {
  ALLOWED_TTS_VOICES,
  convertWebmToMp4,
  generatePromoVoiceover,
  type PromoVoiceName,
} from './server/promoVideo.ts';
import type {
  CustomerAddress,
  FlyerBatch,
  FlyerStatus,
  OrderItemLine,
  OrderRecord,
  OrderStatus,
  PaymentMethodType,
  PriceBreakdown,
  ServiceType,
  SystemSettings,
  TicketCategory,
  TicketPriority,
  TicketStatus,
  UserRole,
  WalletTransactionType,
} from './src/types/domain.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SUGGESTED_ITEMS = [
  { nameAr: 'قميص', nameEn: 'Shirt', category: 'ملابس يومية', displayOrder: 1 },
  { nameAr: 'بنطلون', nameEn: 'Trousers', category: 'ملابس يومية', displayOrder: 2 },
  { nameAr: 'تيشيرت', nameEn: 'T-Shirt', category: 'ملابس يومية', displayOrder: 3 },
  { nameAr: 'جاكيت', nameEn: 'Jacket', category: 'ملابس خارجية', displayOrder: 4 },
  { nameAr: 'بدلة', nameEn: 'Suit', category: 'ملابس رسمية', displayOrder: 5 },
  { nameAr: 'فستان', nameEn: 'Dress', category: 'مناسبات', displayOrder: 6 },
  { nameAr: 'عباية', nameEn: 'Abaya', category: 'ملابس تقليدية', displayOrder: 7 },
  { nameAr: 'ملابس أطفال', nameEn: 'Kids Wear', category: 'أطفال', displayOrder: 8 },
  { nameAr: 'ملايات', nameEn: 'Bed Sheets', category: 'مفروشات', displayOrder: 9 },
  { nameAr: 'مفروشات', nameEn: 'Linens', category: 'مفروشات', displayOrder: 10 },
  { nameAr: 'أصناف أخرى', nameEn: 'Other Items', category: 'متنوع', displayOrder: 11 },
];

function stripOrderSecrets(row: typeof orders.$inferSelect): OrderRecord {
  return {
    ...(row as unknown as OrderRecord),
    deliveryOtpHash: null, // Never send OTP hashes to clients
  };
}

function dbError(res: Response, err: unknown, fallback: string) {
  console.error(fallback, err);
  const msg = err instanceof Error && (err as { code?: string }).code === undefined
    ? err.message
    : fallback;
  res.status(500).json({ error: msg });
}

async function getSettingsRow(): Promise<SystemSettings> {
  const rows = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.id, 'global'))
    .limit(1);
  if (!rows[0]) return DEFAULT_SERVER_SETTINGS;
  const { id: _id, ...rest } = rows[0];
  return { ...DEFAULT_SERVER_SETTINGS, ...(rest as Partial<SystemSettings>) };
}

const app = express();
app.set('trust proxy', 1);

// Strict allowlisted CORS only for Capacitor native Android/iOS WebView origins (no wildcard, no cross-origin cookies)
const NATIVE_CAPACITOR_ORIGINS = new Set([
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
]);
app.use((req, res, next) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim().toLowerCase() : '';
  if (origin && NATIVE_CAPACITOR_ORIGINS.has(origin) && req.path.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-Dolaby-Client');
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

app.use(express.json({ limit: '12mb' }));

// Lightweight in-memory sliding-window rate limiter
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(key) ?? [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= maxRequests) {
    rateBuckets.set(key, active);
    return false;
  }
  active.push(now);
  rateBuckets.set(key, active);
  if (rateBuckets.size > 5000) {
    for (const [k, list] of rateBuckets.entries()) {
      const kept = list.filter((ts) => now - ts < windowMs);
      if (kept.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, kept);
    }
  }
  return true;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(10);
  let out = '';
  for (let i = 0; i < 10; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// ==================== AUTH & PROFILE ====================

function validateRequiredProfileFields(body: Record<string, unknown>) {
  const fullName = String(body.fullName ?? '').trim();
  const phone = String(body.phone ?? '').trim();
  const whatsappPhone = String(body.whatsappPhone ?? '').trim();
  const city = String(body.city ?? '').trim();
  const district = String(body.district ?? '').trim();
  const street = String(body.street ?? '').trim();
  const building = String(body.building ?? '').trim();
  const floor = String(body.floor ?? '').trim();
  const apartment = String(body.apartment ?? '').trim();

  if (fullName.length < 2) return { error: 'يرجى إدخال الاسم بالكامل.' } as const;
  if (phone.length < 8) return { error: 'يرجى إدخال رقم تلفون صحيح.' } as const;
  if (whatsappPhone.length < 8) return { error: 'يرجى إدخال رقم واتساب صحيح.' } as const;
  if (!city) return { error: 'يرجى إدخال المدينة.' } as const;
  if (!district) return { error: 'يرجى إدخال المنطقة.' } as const;
  if (!street) return { error: 'يرجى إدخال اسم الشارع.' } as const;
  if (!building) return { error: 'يرجى إدخال رقم العمارة.' } as const;
  if (!floor) return { error: 'يرجى إدخال رقم الدور.' } as const;
  if (!apartment) return { error: 'يرجى إدخال رقم الشقة.' } as const;

  return {
    data: { fullName, phone, whatsappPhone, city, district, street, building, floor, apartment },
  } as const;
}

app.post('/api/auth/register', async (req: Request, res: Response) => {
  if (!checkRateLimit(`reg:${getClientIp(req)}`, 8, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'تم تجاوز عدد محاولات التسجيل. يرجى المحاولة بعد 15 دقيقة.' });
    return;
  }
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');

    if (!email.includes('@')) {
      res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }

    const validated = validateRequiredProfileFields(body);
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const p = validated.data;
    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(password);
    const { token, tokenHash, expiresAt } = createOpaqueSessionToken();

    const createdUser = await db.transaction(async (tx) => {
      const existingCred = await tx
        .select({ uid: userCredentials.uid })
        .from(userCredentials)
        .where(eq(userCredentials.email, email))
        .limit(1);
      if (existingCred.length > 0) {
        throw new Error('هذا البريد الإلكتروني مسجل بالفعل. يمكنك تسجيل الدخول مباشرة.');
      }

      const existingUser = await tx
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      let userRow: typeof users.$inferSelect;
      if (existingUser[0] && existingUser[0].uid.startsWith('pending_')) {
        const realUid = makeId('usr');
        const [updated] = await tx
          .update(users)
          .set({
            uid: realUid,
            fullName: p.fullName,
            phone: p.phone,
            whatsappPhone: p.whatsappPhone,
            city: p.city,
            district: p.district,
            street: p.street,
            building: p.building,
            floor: p.floor,
            apartment: p.apartment,
            profileCompleted: true,
            updatedAt: now,
          })
          .where(eq(users.id, existingUser[0].id))
          .returning();
        userRow = updated;
      } else if (existingUser[0]) {
        throw new Error('هذا البريد الإلكتروني مسجل بالفعل عبر Google. يرجى المتابعة بحساب Google.');
      } else {
        const uid = makeId('usr');
        const [inserted] = await tx
          .insert(users)
          .values({
            uid,
            email,
            fullName: p.fullName,
            phone: p.phone,
            whatsappPhone: p.whatsappPhone,
            city: p.city,
            district: p.district,
            street: p.street,
            building: p.building,
            floor: p.floor,
            apartment: p.apartment,
            profileCompleted: true,
            role: 'customer',
            status: 'active',
            department: '',
            jobTitle: '',
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        userRow = inserted;
      }

      await tx.insert(userCredentials).values({
        uid: userRow.uid,
        email,
        passwordHash: hash,
        salt,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(userSessions).values({
        tokenHash,
        uid: userRow.uid,
        expiresAt,
        createdAt: now,
      });

      if (userRow.role === 'customer') {
        await tx
          .insert(walletAccounts)
          .values({
            id: userRow.uid,
            customerId: userRow.uid,
            customerName: userRow.fullName,
            customerEmail: email,
            balance: 0,
            totalCredits: 0,
            totalDebits: 0,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }

      await tx.insert(addresses).values({
        id: makeId('adr'),
        customerId: userRow.uid,
        label: 'العنوان الرئيسي',
        governorate: p.city,
        city: p.city,
        district: p.district,
        street: p.street,
        building: p.building,
        floor: p.floor,
        apartment: p.apartment,
        landmark: '',
        phone: p.phone,
        instructions: `واتساب: ${p.whatsappPhone}`,
        lat: null,
        lng: null,
        isDefault: true,
        createdAt: now,
      });

      return userRow;
    });

    await recordAuditLog({
      userId: createdUser.uid,
      userName: createdUser.fullName,
      userRole: createdUser.role as UserRole,
      action: 'account.registered_manual',
      entityType: 'users',
      entityId: createdUser.uid,
      newValue: `${createdUser.email} | ${p.city} - ${p.district}`,
    });

    const adminCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'super_admin'));
    const bootstrapAvailable = (adminCountRes[0]?.count ?? 0) === 0;

    setSessionCookie(res, token);
    const isNativeClient =
      String(req.headers['x-dolaby-client'] || '').trim().toLowerCase() === 'capacitor';
    res.status(201).json({
      user: mapDbUserToAppUser(createdUser),
      bootstrapAvailable,
      ...(isNativeClient ? { sessionToken: token } : {}),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر إنشاء الحساب.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const identifier = String(req.body?.identifier ?? req.body?.email ?? '').trim();
    const password = String(req.body?.password ?? '');
    const rlKey = `login:${getClientIp(req)}:${identifier.toLowerCase().slice(0, 60)}`;
    if (!checkRateLimit(rlKey, 8, 15 * 60 * 1000)) {
      res.status(429).json({
        error: 'تم تجاوز عدد محاولات تسجيل الدخول. يرجى الانتظار 15 دقيقة ثم المحاولة مجدداً.',
      });
      return;
    }

    if (!identifier || !password) {
      res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني أو رقم التلفون وكلمة المرور.' });
      return;
    }

    const isEmail = identifier.includes('@');
    const matchedUserRows = isEmail
      ? await db.select().from(users).where(eq(users.email, identifier.toLowerCase())).limit(1)
      : await db.select().from(users).where(eq(users.phone, identifier)).limit(1);

    const userRow = matchedUserRows[0];
    if (!userRow) {
      res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
      return;
    }

    const credRows = await db
      .select()
      .from(userCredentials)
      .where(eq(userCredentials.uid, userRow.uid))
      .limit(1);
    const cred = credRows[0];
    if (!cred) {
      const isNativeLogin =
        String(req.headers['x-dolaby-client'] || '').trim().toLowerCase() === 'capacitor';
      res.status(401).json({
        error: isNativeLogin
          ? 'هذا الحساب مسجل عبر Google ولا توجد له كلمة مرور للتطبيق بعد. افتح dolaby-1.ai.studio من المتصفح، سجّل دخول بجوجل، ثم اضغط «تغيير كلمة المرور» لإنشاء كلمة مرور واستخدمها هنا.'
          : 'هذا الحساب مسجل عبر Google. يرجى الضغط على المتابعة بحساب Google.',
      });
      return;
    }

    if (!verifyPassword(password, cred.passwordHash, cred.salt)) {
      res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
      return;
    }

    if (userRow.status === 'suspended') {
      res.status(403).json({ error: 'تم تعليق هذا الحساب. يرجى التواصل مع إدارة دولابي.' });
      return;
    }

    const { token, tokenHash, expiresAt } = createOpaqueSessionToken();
    await db.insert(userSessions).values({
      tokenHash,
      uid: userRow.uid,
      expiresAt,
      createdAt: new Date().toISOString(),
    });

    const adminCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'super_admin'));
    const bootstrapAvailable = (adminCountRes[0]?.count ?? 0) === 0;

    setSessionCookie(res, token);
    const isNativeClient =
      String(req.headers['x-dolaby-client'] || '').trim().toLowerCase() === 'capacitor';
    res.json({
      user: mapDbUserToAppUser(userRow),
      bootstrapAvailable,
      ...(isNativeClient ? { sessionToken: token } : {}),
    });
  } catch (err) {
    dbError(res, err, 'تعذر تسجيل الدخول حالياً.');
  }
});

app.get('/api/auth/session', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
    return;
  }
  try {
    const adminCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'super_admin'));
    res.json({
      user: req.dbUser,
      bootstrapAvailable: (adminCountRes[0]?.count ?? 0) === 0,
    });
  } catch (err) {
    dbError(res, err, 'تعذر التحقق من الجلسة.');
  }
});

app.post('/api/auth/logout', async (req: Request, res: Response) => {
  try {
    const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : null;

    if (cookieToken && !bearerToken && !verifyCookieCsrf(req)) {
      res.status(403).json({ error: 'تم رفض الطلب لحماية الجلسة.' });
      return;
    }

    const tokenToDelete =
      bearerToken && bearerToken.startsWith('dlb_')
        ? bearerToken
        : cookieToken && cookieToken.startsWith('dlb_')
          ? cookieToken
          : null;

    if (tokenToDelete) {
      await db.delete(userSessions).where(eq(userSessions.tokenHash, sha256Hex(tokenToDelete)));
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر تسجيل الخروج.');
  }
});

app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
  try {
    const identifier = String(req.body?.identifier ?? '').trim();
    if (!identifier || identifier.length < 4) {
      res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني أو رقم التلفون المسجل.' });
      return;
    }
    const rlKey = `forgot:${getClientIp(req)}:${identifier.toLowerCase().slice(0, 60)}`;
    if (!checkRateLimit(rlKey, 5, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'تم إرسال عدة طلبات مؤخراً. يرجى الانتظار قليلاً.' });
      return;
    }

    const isEmail = identifier.includes('@');
    const matched = isEmail
      ? await db.select().from(users).where(eq(users.email, identifier.toLowerCase())).limit(1)
      : await db.select().from(users).where(eq(users.phone, identifier)).limit(1);

    const userRow = matched[0];
    if (userRow && userRow.status === 'active') {
      const admins = await db
        .select({ uid: users.uid })
        .from(users)
        .where(and(eq(users.status, 'active'), eq(users.role, 'super_admin')));
      await Promise.all(
        admins.map((adm) =>
          recordNotification({
            userId: adm.uid,
            title: `طلب إعادة تعيين كلمة مرور — ${userRow.fullName}`,
            body: `المستخدم (${userRow.phone || userRow.email}) طلب إعادة تعيين كلمة المرور. يرجى التحقق من هويته عبر الهاتف أو واتساب ثم إصدار كلمة مرور مؤقتة من قائمة العملاء أو الموظفين.`,
            type: 'system',
          })
        )
      );
      await recordAuditLog({
        userId: userRow.uid,
        userName: userRow.fullName,
        userRole: userRow.role as UserRole,
        action: 'auth.password_reset_requested',
        entityType: 'users',
        entityId: userRow.uid,
      });
    }

    // Generic response prevents account enumeration
    res.json({
      ok: true,
      message:
        'تم استلام طلبك بنجاح. إذا كان الحساب مسجلاً لدينا ستتواصل معك إدارة دولابي خلال دقائق للتحقق وإرسال كلمة مرور مؤقتة.',
    });
  } catch (err) {
    dbError(res, err, 'تعذر إرسال طلب استعادة كلمة المرور.');
  }
});

app.get('/api/auth/password-status', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const credRows = await db
      .select({ uid: userCredentials.uid })
      .from(userCredentials)
      .where(eq(userCredentials.uid, actor.uid))
      .limit(1);
    res.json({ hasPassword: Boolean(credRows[0]) });
  } catch (err) {
    dbError(res, err, 'تعذر التحقق من حالة كلمة المرور.');
  }
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }

    const credRows = await db
      .select()
      .from(userCredentials)
      .where(eq(userCredentials.uid, actor.uid))
      .limit(1);
    const cred = credRows[0];
    const now = new Date().toISOString();

    if (!cred) {
      // Allow setting a first-time password only when verified by Firebase Google Sign-In ID token
      if (!req.authToken) {
        res.status(400).json({
          error: 'هذا الحساب مسجل عبر Google. يرجى تسجيل الدخول بجوجل من المتصفح أولاً لإنشاء كلمة مرور.',
        });
        return;
      }
      const { hash, salt } = hashPassword(newPassword);
      await db
        .insert(userCredentials)
        .values({
          uid: actor.uid,
          email: actor.email.toLowerCase(),
          passwordHash: hash,
          salt,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: userCredentials.uid });

      await recordAuditLog({
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'auth.password_created',
        entityType: 'users',
        entityId: actor.uid,
      });

      res.json({ ok: true, created: true });
      return;
    }

    if (!verifyPassword(currentPassword, cred.passwordHash, cred.salt)) {
      res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
      return;
    }

    const { hash, salt } = hashPassword(newPassword);
    const currentCookie = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
    const currentHash =
      req.sessionTokenHash ||
      (currentCookie && currentCookie.startsWith('dlb_') ? sha256Hex(currentCookie) : null);

    await db.transaction(async (tx) => {
      await tx
        .update(userCredentials)
        .set({ passwordHash: hash, salt, updatedAt: now })
        .where(eq(userCredentials.uid, actor.uid));
      if (currentHash) {
        await tx
          .delete(userSessions)
          .where(and(eq(userSessions.uid, actor.uid), ne(userSessions.tokenHash, currentHash)));
      }
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'auth.password_changed',
      entityType: 'users',
      entityId: actor.uid,
    });

    res.json({ ok: true, created: false });
  } catch (err) {
    dbError(res, err, 'تعذر تغيير كلمة المرور.');
  }
});

app.post('/api/admin/users/:uid/reset-password', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'staff:manage');
  if (!actor) return;
  try {
    const targetUid = String(req.params['uid'] || '').trim();
    const [target] = await db.select().from(users).where(eq(users.uid, targetUid)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'المستخدم غير موجود.' });
      return;
    }
    if (target.uid.startsWith('pending_')) {
      res.status(400).json({
        error: 'هذا الحساب لم يُفعّل بعد. يرجى من الموظف الدخول أولاً بحساب Google أو إكمال التسجيل.',
      });
      return;
    }

    const tempPassword = generateTempPassword();
    const { hash, salt } = hashPassword(tempPassword);
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      await tx
        .insert(userCredentials)
        .values({
          uid: target.uid,
          email: target.email.toLowerCase(),
          passwordHash: hash,
          salt,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: userCredentials.uid,
          set: {
            passwordHash: hash,
            salt,
            updatedAt: now,
          },
        });
      // Revoke all old sessions for security
      await tx.delete(userSessions).where(eq(userSessions.uid, target.uid));
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'admin.password_reset_issued',
      entityType: 'users',
      entityId: target.uid,
      newValue: 'تم إصدار كلمة مرور مؤقتة وإغلاق الجلسات القديمة',
    });

    res.json({
      ok: true,
      temporaryPassword: tempPassword,
      userEmail: target.email,
      userPhone: target.phone,
      userName: target.fullName,
    });
  } catch (err) {
    dbError(res, err, 'تعذر إعادة تعيين كلمة المرور.');
  }
});

app.post('/api/auth/complete-profile', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const validated = validateRequiredProfileFields((req.body ?? {}) as Record<string, unknown>);
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const p = validated.data;
    const now = new Date().toISOString();

    const updated = await db.transaction(async (tx) => {
      const [userRow] = await tx
        .update(users)
        .set({
          fullName: p.fullName,
          phone: p.phone,
          whatsappPhone: p.whatsappPhone,
          city: p.city,
          district: p.district,
          street: p.street,
          building: p.building,
          floor: p.floor,
          apartment: p.apartment,
          profileCompleted: true,
          updatedAt: now,
        })
        .where(eq(users.uid, actor.uid))
        .returning();

      const existingAddrs = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(eq(addresses.customerId, actor.uid))
        .limit(1);

      if (existingAddrs.length === 0) {
        await tx.insert(addresses).values({
          id: makeId('adr'),
          customerId: actor.uid,
          label: 'العنوان الرئيسي',
          governorate: p.city,
          city: p.city,
          district: p.district,
          street: p.street,
          building: p.building,
          floor: p.floor,
          apartment: p.apartment,
          landmark: '',
          phone: p.phone,
          instructions: `واتساب: ${p.whatsappPhone}`,
          lat: null,
          lng: null,
          isDefault: true,
          createdAt: now,
        });
      }

      return userRow;
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: updated.fullName,
      userRole: actor.role,
      action: 'account.profile_completed',
      entityType: 'users',
      entityId: actor.uid,
      newValue: `${p.city} - ${p.district}`,
    });

    res.json({ user: mapDbUserToAppUser(updated) });
  } catch (err) {
    dbError(res, err, 'تعذر حفظ بيانات العميل.');
  }
});

app.post('/api/auth/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.authToken) {
      if (req.dbUser) {
        const adminCountRes = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.role, 'super_admin'));
        res.json({
          user: req.dbUser,
          bootstrapAvailable: (adminCountRes[0]?.count ?? 0) === 0,
        });
        return;
      }
      res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
      return;
    }
    clearSessionCookie(res);
    const token = req.authToken;
    const uid = token.uid;
    const email = (token.email || '').trim().toLowerCase();
    const displayName =
      (typeof req.body?.fullName === 'string' && req.body.fullName.trim()) ||
      token.name ||
      email.split('@')[0] ||
      'مستخدم دولابي';
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const now = new Date().toISOString();

    if (!email) {
      res.status(400).json({ error: 'لا يوجد بريد إلكتروني مرتبط بحساب Google.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      // Check if user already exists by UID
      const byUid = await tx.select().from(users).where(eq(users.uid, uid)).limit(1);
      if (byUid[0]) {
        const updated = await tx
          .update(users)
          .set({
            email,
            phone: phone || byUid[0].phone,
            updatedAt: now,
          })
          .where(eq(users.uid, uid))
          .returning();
        return updated[0];
      }

      // Check if pre-invited by admin via email
      const byEmail = await tx.select().from(users).where(eq(users.email, email)).limit(1);
      if (byEmail[0]) {
        const updated = await tx
          .update(users)
          .set({
            uid,
            fullName: byEmail[0].fullName || displayName,
            phone: phone || byEmail[0].phone,
            updatedAt: now,
          })
          .where(eq(users.id, byEmail[0].id))
          .returning();
        return updated[0];
      }

      // Otherwise atomic insert as customer (zero self-privilege escalation!)
      const inserted = await tx
        .insert(users)
        .values({
          uid,
          email,
          fullName: displayName,
          phone,
          role: 'customer',
          status: 'active',
          department: '',
          jobTitle: '',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email, updatedAt: now },
        })
        .returning();

      const newUser = inserted[0];

      // Create wallet account automatically for customers
      await tx
        .insert(walletAccounts)
        .values({
          id: uid,
          customerId: uid,
          customerName: newUser.fullName,
          customerEmail: email,
          balance: 0,
          totalCredits: 0,
          totalDebits: 0,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();

      return newUser;
    });

    if (result.status === 'suspended') {
      res.status(403).json({ error: 'تم تعليق هذا الحساب. يرجى التواصل مع إدارة دولابي.' });
      return;
    }

    const adminCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'super_admin'));
    const bootstrapAvailable = (adminCountRes[0]?.count ?? 0) === 0;

    res.json({ user: mapDbUserToAppUser(result), bootstrapAvailable });
  } catch (err) {
    dbError(res, err, 'تعذر مزامنة الحساب حالياً.');
  }
});

app.post('/api/auth/bootstrap-admin', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;

  try {
    const now = new Date().toISOString();
    const promoted = await db.transaction(async (tx) => {
      const adminRows = await tx
        .select({ uid: users.uid })
        .from(users)
        .where(eq(users.role, 'super_admin'))
        .limit(1);
      if (adminRows.length > 0) {
        throw new Error('يوجد حساب مدير عام بالفعل. لا يمكن ترقية حساب آخر ذاتياً.');
      }

      const [updated] = await tx
        .update(users)
        .set({ role: 'super_admin', updatedAt: now })
        .where(eq(users.uid, actor.uid))
        .returning();
      return updated;
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: 'super_admin',
      action: 'account.super_admin_bootstrapped',
      entityType: 'users',
      entityId: actor.uid,
      newValue: 'super_admin',
    });

    res.json({ user: mapDbUserToAppUser(promoted), bootstrapAvailable: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذر تفعيل صلاحية المدير العام.';
    res.status(409).json({ error: msg });
  }
});

app.patch('/api/auth/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const fullName =
      typeof req.body?.fullName === 'string' && req.body.fullName.trim().length >= 2
        ? req.body.fullName.trim()
        : actor.fullName;
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim() : actor.phone;
    const now = new Date().toISOString();
    const [updated] = await db
      .update(users)
      .set({ fullName, phone, updatedAt: now })
      .where(eq(users.uid, actor.uid))
      .returning();
    res.json({ user: mapDbUserToAppUser(updated) });
  } catch (err) {
    dbError(res, err, 'تعذر تحديث البيانات.');
  }
});

// ==================== WORKSPACE (ROLE-SCOPED) ====================

app.get('/api/workspace', requireAuth, async (req: AuthRequest, res: Response) => {
  const activeUser = requireDbUser(req, res);
  if (!activeUser) return;

  try {
    const [settings, catalogRows, notifRows, adminCountRes] = await Promise.all([
      getSettingsRow(),
      db.select().from(clothingItems),
      db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, activeUser.uid))
        .orderBy(desc(notifications.createdAt))
        .limit(50),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.role, 'super_admin')),
    ]);

    const catalog = catalogRows.sort((a, b) => a.displayOrder - b.displayOrder);

    const allServiceAreas = await db.select().from(serviceAreas);
    const courierAreaIds =
      activeUser.role === 'delivery_rep'
        ? allServiceAreas
            .filter(
              (a) =>
                a.active &&
                Array.isArray(a.assignedRepIds) &&
                a.assignedRepIds.includes(activeUser.uid)
            )
            .map((a) => a.id)
        : [];

    let orderRows: Array<typeof orders.$inferSelect>;
    if (hasPermission(activeUser.role, 'orders:view_all', activeUser.customPermissions)) {
      orderRows = await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(500);
    } else if (activeUser.role === 'delivery_rep') {
      const repFilter =
        courierAreaIds.length > 0
          ? or(
              eq(orders.pickupRepId, activeUser.uid),
              eq(orders.deliveryRepId, activeUser.uid),
              and(
                inArray(orders.areaId, courierAreaIds),
                inArray(orders.status, ['awaiting_pickup', 'assigned_for_pickup', 'courier_on_the_way'])
              )
            )
          : or(eq(orders.pickupRepId, activeUser.uid), eq(orders.deliveryRepId, activeUser.uid));
      orderRows = await db.select().from(orders).where(repFilter).orderBy(desc(orders.createdAt));
    } else {
      orderRows = await db
        .select()
        .from(orders)
        .where(eq(orders.customerId, activeUser.uid))
        .orderBy(desc(orders.createdAt));
    }

    const canFlyers = hasPermission(activeUser.role, 'flyers:view', activeUser.customPermissions);
    const canWalletAll = hasPermission(activeUser.role, 'wallet:view_all', activeUser.customPermissions);
    const canRoutes =
      hasPermission(activeUser.role, 'routes:manage', activeUser.customPermissions) ||
      hasPermission(activeUser.role, 'routes:view_assigned', activeUser.customPermissions);
    const canUsers =
      hasPermission(activeUser.role, 'staff:manage', activeUser.customPermissions) ||
      hasPermission(activeUser.role, 'customers:view', activeUser.customPermissions) ||
      hasPermission(activeUser.role, 'orders:assign_courier', activeUser.customPermissions) ||
      hasPermission(activeUser.role, 'reports:view', activeUser.customPermissions);
    const canPricing = hasPermission(activeUser.role, 'pricing:manage', activeUser.customPermissions);
    const canComplaintsAll = hasPermission(activeUser.role, 'complaints:manage', activeUser.customPermissions);
    const canAudit = hasPermission(activeUser.role, 'audit:view', activeUser.customPermissions);

    const [
      addrRows,
      ownWalletRows,
      ownWalletTxRows,
      ownPaymentTopups,
      batchRows,
      flyerRows,
      allWalletRows,
      allWalletTxRows,
      allPaymentTopups,
      areaRows,
      routeRows,
      allUserRows,
      pricingRows,
      ticketRows,
      auditRows,
    ] = await Promise.all([
      activeUser.role === 'customer'
        ? db.select().from(addresses).where(eq(addresses.customerId, activeUser.uid))
        : Promise.resolve([]),
      activeUser.role === 'customer'
        ? db.select().from(walletAccounts).where(eq(walletAccounts.customerId, activeUser.uid)).limit(1)
        : Promise.resolve([]),
      activeUser.role === 'customer'
        ? db
            .select()
            .from(walletTransactions)
            .where(eq(walletTransactions.customerId, activeUser.uid))
            .orderBy(desc(walletTransactions.createdAt))
        : Promise.resolve([]),
      activeUser.role === 'customer'
        ? db
            .select()
            .from(paymentTopups)
            .where(eq(paymentTopups.customerId, activeUser.uid))
            .orderBy(desc(paymentTopups.createdAt))
            .limit(50)
        : Promise.resolve([]),
      canFlyers ? db.select().from(flyerBatches).orderBy(desc(flyerBatches.createdAt)) : Promise.resolve([]),
      canFlyers ? db.select().from(flyers).orderBy(desc(flyers.createdAt)).limit(1000) : Promise.resolve([]),
      canWalletAll ? db.select().from(walletAccounts) : Promise.resolve([]),
      canWalletAll
        ? db.select().from(walletTransactions).orderBy(desc(walletTransactions.createdAt)).limit(500)
        : Promise.resolve([]),
      canWalletAll
        ? db.select().from(paymentTopups).orderBy(desc(paymentTopups.createdAt)).limit(300)
        : Promise.resolve([]),
      canRoutes
        ? Promise.resolve(allServiceAreas)
        : activeUser.role === 'delivery_rep'
          ? Promise.resolve(
              allServiceAreas.filter(
                (a) => Array.isArray(a.assignedRepIds) && a.assignedRepIds.includes(activeUser.uid)
              )
            )
          : Promise.resolve(
              allServiceAreas
                .filter((a) => a.active)
                .map((a) => ({ ...a, assignedRepIds: [] as string[] }))
            ),
      canRoutes ? db.select().from(deliveryRoutes).orderBy(desc(deliveryRoutes.createdAt)) : Promise.resolve([]),
      canUsers ? db.select().from(users) : Promise.resolve([]),
      canPricing ? db.select().from(pricingVersions).orderBy(desc(pricingVersions.createdAt)) : Promise.resolve([]),
      canComplaintsAll
        ? db.select().from(complaints).orderBy(desc(complaints.createdAt))
        : db.select().from(complaints).where(eq(complaints.customerId, activeUser.uid)).orderBy(desc(complaints.createdAt)),
      canAudit ? db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(300) : Promise.resolve([]),
    ]);

    const paymobCfg = getPaymobConfig();

    res.json({
      user: activeUser,
      bootstrapAvailable: (adminCountRes[0]?.count ?? 0) === 0,
      settings,
      catalog,
      notifications: notifRows,
      orders: orderRows.map(stripOrderSecrets),
      addresses: addrRows.sort((a, b) => Number(b.isDefault) - Number(a.isDefault)),
      wallet: ownWalletRows[0] ?? null,
      wallets: allWalletRows,
      walletTransactions: canWalletAll ? allWalletTxRows : ownWalletTxRows,
      paymentTopups: canWalletAll ? allPaymentTopups : ownPaymentTopups,
      paymentGateway: {
        configured: paymobCfg.configured,
        cardEnabled: paymobCfg.cardEnabled,
        walletEnabled: paymobCfg.walletEnabled,
        vodafoneCashEnabled: Boolean(settings.vodafoneCashNumber?.trim()),
        instapayEnabled: Boolean(settings.instapayHandle?.trim() || settings.instapayLink?.trim()),
        currency: settings.currency,
        tokenUnitValue: settings.tokenUnitValue ?? null,
      },
      flyerBatches: batchRows,
      flyers: flyerRows,
      areas: areaRows,
      routes: routeRows,
      allUsers: allUserRows.map(mapDbUserToAppUser),
      pricingVersions: pricingRows,
      tickets: ticketRows,
      auditLogs: auditRows,
    });
  } catch (err) {
    dbError(res, err, 'تعذر تحميل بيانات النظام.');
  }
});

// ==================== ADDRESSES ====================

app.post('/api/addresses', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const payload = req.body as Omit<CustomerAddress, 'id' | 'customerId' | 'createdAt'> & {
      existingId?: string;
    };
    const id = payload.existingId || makeId('adr');
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      if (payload.existingId) {
        const existing = await tx
          .select()
          .from(addresses)
          .where(and(eq(addresses.id, payload.existingId), eq(addresses.customerId, actor.uid)))
          .limit(1);
        if (!existing[0]) throw new Error('العنوان غير موجود.');
      }
      if (payload.isDefault) {
        await tx
          .update(addresses)
          .set({ isDefault: false })
          .where(eq(addresses.customerId, actor.uid));
      }
      await tx
        .insert(addresses)
        .values({
          id,
          customerId: actor.uid,
          label: String(payload.label || 'المنزل').trim(),
          governorate: String(payload.governorate || '').trim(),
          city: String(payload.city || '').trim(),
          district: String(payload.district || '').trim(),
          street: String(payload.street || '').trim(),
          building: String(payload.building || '').trim(),
          floor: String(payload.floor || '').trim(),
          apartment: String(payload.apartment || '').trim(),
          landmark: String(payload.landmark || '').trim(),
          phone: String(payload.phone || actor.phone).trim(),
          instructions: String(payload.instructions || '').trim(),
          lat: payload.lat ?? null,
          lng: payload.lng ?? null,
          isDefault: Boolean(payload.isDefault),
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: addresses.id,
          set: {
            label: String(payload.label || 'المنزل').trim(),
            governorate: String(payload.governorate || '').trim(),
            city: String(payload.city || '').trim(),
            district: String(payload.district || '').trim(),
            street: String(payload.street || '').trim(),
            building: String(payload.building || '').trim(),
            floor: String(payload.floor || '').trim(),
            apartment: String(payload.apartment || '').trim(),
            landmark: String(payload.landmark || '').trim(),
            phone: String(payload.phone || actor.phone).trim(),
            instructions: String(payload.instructions || '').trim(),
            isDefault: Boolean(payload.isDefault),
          },
        });
    });

    res.json({ id });
  } catch (err) {
    dbError(res, err, 'تعذر حفظ العنوان.');
  }
});

app.delete('/api/addresses/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const id = String(req.params['id']);
    await db
      .delete(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.customerId, actor.uid)));
    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر حذف العنوان.');
  }
});

// ==================== STAFF & RBAC ====================

app.post('/api/staff', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'staff:manage');
  if (!actor) return;
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const role = String(req.body?.role || 'delivery_rep') as UserRole;
    const department = String(req.body?.department || '').trim();
    const jobTitle = String(req.body?.jobTitle || '').trim();
    if (!email.includes('@') || fullName.length < 2) {
      res.status(400).json({ error: 'يرجى إدخال الاسم والبريد الإلكتروني بشكل صحيح.' });
      return;
    }

    const now = new Date().toISOString();
    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing[0]) {
      const [updated] = await db
        .update(users)
        .set({ role, department, jobTitle, phone: phone || existing[0].phone, status: 'active', updatedAt: now })
        .where(eq(users.id, existing[0].id))
        .returning();
      await recordAuditLog({
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'staff.role_updated',
        entityType: 'users',
        entityId: updated.uid,
        newValue: `${fullName} (${role})`,
      });
      res.json({ user: mapDbUserToAppUser(updated) });
      return;
    }

    const pendingUid = `pending_${makeId('stf')}`;
    const [created] = await db
      .insert(users)
      .values({
        uid: pendingUid,
        email,
        fullName,
        phone,
        role,
        department,
        jobTitle,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'staff.invited',
      entityType: 'users',
      entityId: created.uid,
      newValue: `${fullName} (${role}) - ${email}`,
    });

    res.json({ user: mapDbUserToAppUser(created) });
  } catch (err) {
    dbError(res, err, 'تعذر إضافة الموظف.');
  }
});

app.patch('/api/staff/:uid', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'staff:manage');
  if (!actor) return;
  try {
    const targetUid = String(req.params['uid']);
    if (targetUid === actor.uid) {
      res.status(400).json({ error: 'لا يمكنك تعديل صلاحياتك بنفسك.' });
      return;
    }
    const role = String(req.body?.role) as UserRole;
    const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
    const department = typeof req.body?.department === 'string' ? req.body.department : undefined;
    const jobTitle = typeof req.body?.jobTitle === 'string' ? req.body.jobTitle : undefined;

    const existing = await db.select().from(users).where(eq(users.uid, targetUid)).limit(1);
    if (!existing[0]) {
      res.status(404).json({ error: 'المستخدم غير موجود.' });
      return;
    }

    await db
      .update(users)
      .set({
        role,
        status,
        department: department ?? existing[0].department,
        jobTitle: jobTitle ?? existing[0].jobTitle,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(users.uid, targetUid));

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'staff.role_updated',
      entityType: 'users',
      entityId: targetUid,
      newValue: `${role} (${status})`,
    });

    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر تحديث المستخدم.');
  }
});

// ==================== FLYERS ====================

app.get('/api/flyers/validate/:code', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const code = normalizeFlyerCode(String(req.params['code'] || ''));
    if (!code || code.length < 4) {
      res.json({ valid: false, code, message: 'يرجى إدخال كود فلاير صحيح.' });
      return;
    }
    const rows = await db.select().from(flyers).where(eq(flyers.code, code)).limit(1);
    const flyer = rows[0];
    if (!flyer) {
      res.json({ valid: false, code, message: 'كود الفلاير غير مسجل في نظام دولابي.' });
      return;
    }
    const messages: Record<string, string> = {
      available: 'كود الفلاير صالح ومتاح للاستخدام.',
      reserved: 'هذا الفلاير محجوز بالفعل لطلب آخر.',
      consumed: 'تم استخدام هذا الفلاير مسبقاً ولا يمكن إعادة استخدامه.',
      damaged: 'هذا الفلاير مسجل كتالف وغير صالح.',
      cancelled: 'هذا الفلاير ملغي وغير صالح للطلبات.',
    };
    res.json({
      valid: flyer.status === 'available',
      code,
      message: messages[flyer.status] || 'هذا الفلاير غير صالح للطلبات.',
      flyer,
    });
  } catch (err) {
    dbError(res, err, 'تعذر التحقق من كود الفلاير.');
  }
});

app.post('/api/flyers/batches', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'flyers:manage');
  if (!actor) return;
  try {
    const name = String(req.body?.name || '').trim();
    const rawPrefix = String(req.body?.prefix || 'DLB');
    const safeCount = Math.min(200, Math.max(1, Math.floor(Number(req.body?.count) || 1)));
    const notes = String(req.body?.notes || '').trim();
    const custodian = String(req.body?.custodian || 'المخزن الرئيسي').trim();
    const cleanPrefix =
      normalizeFlyerCode(rawPrefix).replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'DLB';

    const now = new Date().toISOString();
    const batchId = makeId('bch');

    const created = await db.transaction(async (tx) => {
      const existingCodesRows = await tx.select({ code: flyers.code }).from(flyers);
      const existingCodes = new Set(existingCodesRows.map((r) => r.code));
      const newCodes = new Set<string>();
      while (newCodes.size < safeCount) {
        const candidate = `${cleanPrefix}-${randomChunk(4)}-${randomChunk(4)}`;
        if (!existingCodes.has(candidate)) newCodes.add(candidate);
      }

      const batchData = {
        id: batchId,
        name: name || `دفعة ${cleanPrefix}`,
        prefix: cleanPrefix,
        totalCount: safeCount,
        availableCount: safeCount,
        reservedCount: 0,
        consumedCount: 0,
        damagedCount: 0,
        cancelledCount: 0,
        notes,
        createdBy: actor.uid,
        createdByName: actor.fullName,
        createdAt: now,
      };
      await tx.insert(flyerBatches).values(batchData);

      const flyerValues = Array.from(newCodes).map((code) => ({
        id: code,
        code,
        qrPayload: `DOLABY:${code}`,
        batchId,
        batchName: batchData.name,
        status: 'available' as const,
        custodian,
        orderId: null,
        orderNumber: null,
        damagedReason: null,
        issuedAt: now,
        createdAt: now,
        updatedAt: now,
      }));
      await tx.insert(flyers).values(flyerValues);

      const movementValues = Array.from(newCodes).map((code) => ({
        id: makeId('mov'),
        flyerId: code,
        flyerCode: code,
        batchId,
        previousStatus: null,
        newStatus: 'available',
        action: 'stock_in',
        reason: `إضافة دفعة جديدة: ${batchData.name}`,
        orderId: null,
        userId: actor.uid,
        userName: actor.fullName,
        createdAt: now,
      }));
      await tx.insert(flyerMovements).values(movementValues);

      return { batch: batchData, flyers: flyerValues };
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'flyer.batch_created',
      entityType: 'flyerBatches',
      entityId: batchId,
      newValue: `${created.batch.name} (${safeCount})`,
    });

    res.json(created);
  } catch (err) {
    dbError(res, err, 'تعذر إنشاء دفعة الفلايرز.');
  }
});

app.patch('/api/flyers/:code/status', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'flyers:manage');
  if (!actor) return;
  try {
    const code = normalizeFlyerCode(String(req.params['code'] || ''));
    const newStatus = String(req.body?.newStatus) as Extract<
      FlyerStatus,
      'available' | 'damaged' | 'cancelled'
    >;
    const reason = String(req.body?.reason || '').trim();
    const custodian = typeof req.body?.custodian === 'string' ? req.body.custodian : undefined;
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      const [flyer] = await tx.select().from(flyers).where(eq(flyers.code, code)).limit(1);
      if (!flyer) throw new Error('الفلاير غير موجود.');
      if (flyer.status === 'consumed' && newStatus === 'available') {
        throw new Error('لا يمكن إعادة تفعيل فلاير تم استهلاكه مسبقاً.');
      }
      const prevStatus = flyer.status as FlyerStatus;
      await tx
        .update(flyers)
        .set({
          status: newStatus,
          custodian: custodian ?? flyer.custodian ?? 'المخزن الرئيسي',
          damagedReason: newStatus === 'damaged' ? reason : null,
          updatedAt: now,
        })
        .where(eq(flyers.code, code));

      const [batch] = await tx
        .select()
        .from(flyerBatches)
        .where(eq(flyerBatches.id, flyer.batchId))
        .limit(1);
      if (batch && prevStatus !== newStatus) {
        const counterMap: Record<
          FlyerStatus,
          keyof Pick<
            FlyerBatch,
            'availableCount' | 'reservedCount' | 'consumedCount' | 'damagedCount' | 'cancelledCount'
          >
        > = {
          available: 'availableCount',
          reserved: 'reservedCount',
          consumed: 'consumedCount',
          damaged: 'damagedCount',
          cancelled: 'cancelledCount',
        };
        const prevKey = counterMap[prevStatus];
        const nextKey = counterMap[newStatus];
        await tx
          .update(flyerBatches)
          .set({
            [prevKey]: Math.max(0, Number(batch[prevKey]) - 1),
            [nextKey]: Number(batch[nextKey]) + 1,
          })
          .where(eq(flyerBatches.id, flyer.batchId));
      }

      await tx.insert(flyerMovements).values({
        id: makeId('mov'),
        flyerId: code,
        flyerCode: code,
        batchId: flyer.batchId,
        previousStatus: prevStatus,
        newStatus,
        action:
          newStatus === 'damaged' ? 'damage' : newStatus === 'cancelled' ? 'cancel' : 'return',
        reason: reason || 'تحديث حالة الفلاير',
        orderId: null,
        userId: actor.uid,
        userName: actor.fullName,
        createdAt: now,
      });
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'flyer.status_updated',
      entityType: 'flyers',
      entityId: code,
      newValue: newStatus,
      reason,
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر تحديث حالة الفلاير.' });
  }
});

app.get('/api/flyers/movements', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'flyers:view');
  if (!actor) return;
  try {
    const rows = await db.select().from(flyerMovements).orderBy(desc(flyerMovements.createdAt)).limit(300);
    res.json({ movements: rows });
  } catch (err) {
    dbError(res, err, 'تعذر تحميل حركات الفلايرز.');
  }
});

// ==================== ORDERS (ATOMIC TRANSACTIONS) ====================

app.post('/api/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;

  try {
    const items = (Array.isArray(req.body?.items) ? req.body.items : []) as OrderItemLine[];
    const validItems = items
      .map((i) => ({
        itemId: String(i.itemId || '').trim(),
        nameAr: String(i.nameAr || '').trim(),
        quantity: Math.floor(Number(i.quantity)),
      }))
      .filter((i) => i.itemId && Number.isFinite(i.quantity) && i.quantity > 0);
    const totalQty = validItems.reduce((sum, i) => sum + i.quantity, 0);
    const cleanedCode = normalizeFlyerCode(String(req.body?.flyerCode || ''));
    const serviceType = req.body?.serviceType === 'express' ? 'express' : ('regular' as ServiceType);
    const areaId = String(req.body?.areaId || '').trim();
    const address = req.body?.address as CustomerAddress;
    const customerNotes = String(req.body?.customerNotes || '').trim();
    const idempotencyKey = String(req.body?.idempotencyKey || makeId('idem'));

    const settings = await getSettingsRow();
    const minOrderPieces = Math.max(3, Number(settings.minOrderPieces) || 3);

    if (totalQty < minOrderPieces) {
      res.status(400).json({ error: `الحد الأدنى للطلب هو ${minOrderPieces} قطع على الأقل.` });
      return;
    }
    if (!cleanedCode) {
      res.status(400).json({ error: 'إدخال أو مسح كود الفلاير إلزامي لإنشاء الطلب.' });
      return;
    }
    if (!areaId) {
      res.status(400).json({ error: 'يرجى اختيار منطقة الخدمة لإرسال الطلب لمندوب منطقتك.' });
      return;
    }
    if (!address?.street || !address?.city) {
      res.status(400).json({ error: 'يرجى اختيار عنوان استلام مكتمل.' });
      return;
    }

    const [areaRow] = await db
      .select()
      .from(serviceAreas)
      .where(and(eq(serviceAreas.id, areaId), eq(serviceAreas.active, true)))
      .limit(1);
    if (!areaRow) {
      res.status(400).json({ error: 'منطقة الخدمة المختارة غير متاحة حالياً.' });
      return;
    }

    // Load authoritative catalog prices from DB — never trust client unitPrice!
    const catalogRows = await db.select().from(clothingItems);
    const catalogMap = new Map(catalogRows.map((c) => [c.id, c]));

    let itemsSubtotal = 0;
    const pricedItems: OrderItemLine[] = [];
    for (const line of validItems) {
      const cat = catalogMap.get(line.itemId);
      if (!cat || !cat.active) {
        res.status(400).json({ error: `الصنف المحدد (${line.nameAr || line.itemId}) غير متاح حالياً.` });
        return;
      }
      if (cat.regularPrice === null || cat.regularPrice === undefined || !Number.isFinite(Number(cat.regularPrice))) {
        res.status(400).json({
          error: `سعر التوكن للصنف "${cat.nameAr}" غير محدد بعد من الإدارة. يرجى إبلاغ الإدارة لتحديث الأسعار.`,
        });
        return;
      }
      const unitTokens = Math.round(Number(cat.regularPrice) * 100) / 100;
      if (unitTokens < 0) {
        res.status(400).json({ error: `سعر التوكن للصنف "${cat.nameAr}" غير صالح.` });
        return;
      }
      itemsSubtotal = Math.round((itemsSubtotal + unitTokens * line.quantity) * 100) / 100;
      pricedItems.push({
        itemId: cat.id,
        nameAr: cat.nameAr,
        quantity: line.quantity,
        unitPrice: unitTokens,
      });
    }

    let expressFeeTokens = 0;
    if (serviceType === 'express') {
      if (settings.expressFee === null || settings.expressFee === undefined) {
        res.status(400).json({ error: 'رسوم خدمة الإكسبريس بالتوكن غير محددة بعد من الإدارة.' });
        return;
      }
      expressFeeTokens = Math.max(0, Math.round(Number(settings.expressFee) * 100) / 100);
    }

    const totalTokensRequired = Math.round((itemsSubtotal + expressFeeTokens) * 100) / 100;
    const now = new Date().toISOString();
    const orderId = makeId('ord');
    const orderNumber = generateOrderNumber();

    const priceSnapshot: PriceBreakdown = {
      itemsSubtotal,
      expressFee: expressFeeTokens,
      additionalCharges: 0,
      discount: 0,
      finalTotal: totalTokensRequired,
      pricingVersion: settings.activePricingVersion || 'v1',
      currency: 'توكن',
      calculatedAt: now,
      calculatedBy: actor.uid,
    };

    const addressSnapshot: CustomerAddress = {
      ...address,
      phone: address.phone || actor.phone,
      whatsappPhone: actor.whatsappPhone || address.whatsappPhone || '',
    };
    const displayAreaName = `${areaRow.city} - ${areaRow.areaName}`.trim();

    const { created, balanceAfter, wasDuplicate } = await db.transaction(async (tx) => {
      // Idempotency check
      const dup = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.customerId, actor.uid), eq(orders.idempotencyKey, idempotencyKey)))
        .limit(1);
      if (dup[0]) {
        const [w] = await tx
          .select()
          .from(walletAccounts)
          .where(eq(walletAccounts.customerId, actor.uid))
          .limit(1);
        return {
          created: dup[0],
          balanceAfter: Number(w?.balance ?? 0),
          wasDuplicate: true,
        };
      }

      // ATOMIC conditional flyer reservation (single-use)
      const reservedRows = await tx
        .update(flyers)
        .set({
          status: 'reserved',
          orderId,
          orderNumber,
          reservedAt: now,
          updatedAt: now,
        })
        .where(and(eq(flyers.code, cleanedCode), eq(flyers.status, 'available')))
        .returning();

      if (!reservedRows[0]) {
        const exists = await tx.select().from(flyers).where(eq(flyers.code, cleanedCode)).limit(1);
        if (!exists[0]) {
          throw new Error('كود الفلاير غير موجود في قاعدة البيانات.');
        }
        throw new Error(
          exists[0].status === 'reserved'
            ? 'هذا الفلاير محجوز بالفعل لطلب آخر.'
            : 'هذا الفلاير تم استخدامه أو إلغاؤه ولا يمكن استعماله مرة أخرى.'
        );
      }

      const flyer = reservedRows[0];

      // Ensure customer wallet row exists and lock it atomically
      await tx
        .insert(walletAccounts)
        .values({
          id: actor.uid,
          customerId: actor.uid,
          customerName: actor.fullName,
          customerEmail: actor.email,
          balance: 0,
          totalCredits: 0,
          totalDebits: 0,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();

      const lockedWalletRes = await tx.execute(
        sql`SELECT * FROM wallet_accounts WHERE customer_id = ${actor.uid} FOR UPDATE`
      );
      const walletRow = lockedWalletRes.rows[0] as {
        balance: number;
        total_debits: number;
        customer_name: string;
      };
      const balanceBefore = Math.round(Number(walletRow.balance ?? 0) * 100) / 100;

      if (balanceBefore < totalTokensRequired) {
        throw new Error(
          `رصيد التوكنز غير كافٍ لإرسال الطلب. المطلوب ${totalTokensRequired} توكن، ورصيدك الحالي ${balanceBefore} توكن. يرجى شحن المحفظة أولاً.`
        );
      }

      const nextBalance = Math.round((balanceBefore - totalTokensRequired) * 100) / 100;
      const nextDebits = Math.round((Number(walletRow.total_debits ?? 0) + totalTokensRequired) * 100) / 100;

      if (totalTokensRequired > 0) {
        await tx
          .update(walletAccounts)
          .set({
            balance: nextBalance,
            totalDebits: nextDebits,
            updatedAt: now,
          })
          .where(eq(walletAccounts.customerId, actor.uid));

        await tx.insert(walletTransactions).values({
          id: makeId('wtx'),
          customerId: actor.uid,
          customerName: walletRow.customer_name || actor.fullName,
          orderId,
          orderNumber,
          type: 'order_usage',
          amount: totalTokensRequired,
          balanceBefore,
          balanceAfter: nextBalance,
          description: `خصم فوري عند إرسال الطلب ${orderNumber}`,
          reason: `${totalQty} قطعة (${serviceType === 'express' ? 'إكسبريس' : 'عادية'}) · فلاير ${cleanedCode}`,
          referenceKey: `order-create-${orderId}`,
          createdBy: actor.uid,
          createdByName: actor.fullName,
          createdAt: now,
        });
      }

      await tx
        .update(flyerBatches)
        .set({
          availableCount: sql`GREATEST(0, ${flyerBatches.availableCount} - 1)`,
          reservedCount: sql`${flyerBatches.reservedCount} + 1`,
        })
        .where(eq(flyerBatches.id, flyer.batchId));

      const [newOrder] = await tx
        .insert(orders)
        .values({
          id: orderId,
          orderNumber,
          idempotencyKey,
          customerId: actor.uid,
          customerName: actor.fullName,
          customerPhone: addressSnapshot.phone,
          addressSnapshot,
          flyerId: cleanedCode,
          flyerCode: cleanedCode,
          serviceType,
          expectedItems: pricedItems,
          actualItems: [],
          expectedQuantity: totalQty,
          actualQuantity: 0,
          proposedPrice: priceSnapshot,
          approvedPrice: null,
          paymentCollectedAmount: totalTokensRequired,
          paymentStatus: 'collected',
          customerNotes,
          internalNotes: '',
          status: 'awaiting_pickup',
          areaId: areaRow.id,
          areaName: displayAreaName,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx.insert(orderStatusHistory).values({
        id: makeId('hst'),
        orderId,
        previousStatus: 'created',
        newStatus: 'awaiting_pickup',
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        reason: `تم إنشاء الطلب وحجز الفلاير وخصم ${totalTokensRequired} توكن فوراً`,
        createdAt: now,
      });

      await tx.insert(flyerMovements).values({
        id: makeId('mov'),
        flyerId: cleanedCode,
        flyerCode: cleanedCode,
        batchId: flyer.batchId,
        previousStatus: 'available',
        newStatus: 'reserved',
        action: 'reserve',
        reason: `حجز تلقائي للطلب ${orderNumber}`,
        orderId,
        userId: actor.uid,
        userName: actor.fullName,
        createdAt: now,
      });

      return { created: newOrder, balanceAfter: nextBalance, wasDuplicate: false };
    });

    if (!wasDuplicate) {
      await recordAuditLog({
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'order.created',
        entityType: 'orders',
        entityId: created.id,
        newValue: `${created.orderNumber} (${totalTokensRequired} توكن)`,
        metadata: {
          flyerCode: cleanedCode,
          expectedQuantity: totalQty,
          serviceType,
          areaId: areaRow.id,
          areaName: displayAreaName,
          tokensDeducted: totalTokensRequired,
        },
      });

      const fullAddressLine = [
        displayAreaName,
        addressSnapshot.district ? `حي ${addressSnapshot.district}` : '',
        addressSnapshot.street ? `شارع ${addressSnapshot.street}` : '',
        addressSnapshot.building ? `عمارة ${addressSnapshot.building}` : '',
        addressSnapshot.floor ? `دور ${addressSnapshot.floor}` : '',
        addressSnapshot.apartment ? `شقة ${addressSnapshot.apartment}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      const notifTasks: Promise<unknown>[] = [
        recordNotification({
          userId: actor.uid,
          title: `تم إرسال الطلب ${created.orderNumber}`,
          body: `تم خصم ${totalTokensRequired} توكن وحجز الفلاير ${cleanedCode}. رصيدك المتبقي: ${balanceAfter} توكن. تم إشعار الإدارة ومندوبي منطقة ${displayAreaName}.`,
          type: 'order',
          orderId: created.id,
        }),
      ];

      // Notify ALL active managers/admins
      const managers = await db
        .select({ uid: users.uid })
        .from(users)
        .where(
          and(
            eq(users.status, 'active'),
            inArray(users.role, ['super_admin', 'operations_manager', 'delivery_manager'])
          )
        );
      const notifiedIds = new Set<string>([actor.uid]);

      for (const mgr of managers) {
        if (notifiedIds.has(mgr.uid)) continue;
        notifiedIds.add(mgr.uid);
        notifTasks.push(
          recordNotification({
            userId: mgr.uid,
            title: `طلب جديد: ${created.orderNumber} (${displayAreaName})`,
            body: `العميل: ${actor.fullName} · ${addressSnapshot.phone} · ${totalQty} قطعة (${totalTokensRequired} توكن مخصومة) · فلاير ${cleanedCode} · العنوان: ${fullAddressLine}`,
            type: 'order',
            orderId: created.id,
          })
        );
      }

      // Notify ALL active couriers assigned to this service area with full customer details
      const assignedRepIds = Array.isArray(areaRow.assignedRepIds)
        ? areaRow.assignedRepIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [];
      if (assignedRepIds.length > 0) {
        const areaCouriers = await db
          .select({ uid: users.uid })
          .from(users)
          .where(
            and(
              eq(users.status, 'active'),
              eq(users.role, 'delivery_rep'),
              inArray(users.uid, assignedRepIds)
            )
          );
        const waLine = addressSnapshot.whatsappPhone ? ` · واتساب: ${addressSnapshot.whatsappPhone}` : '';
        const notesLine = customerNotes ? ` · ملاحظات: ${customerNotes}` : '';
        for (const rep of areaCouriers) {
          if (notifiedIds.has(rep.uid)) continue;
          notifiedIds.add(rep.uid);
          notifTasks.push(
            recordNotification({
              userId: rep.uid,
              title: `طلب استلام جديد في منطقتك (${displayAreaName})`,
              body: `طلب ${created.orderNumber} · العميل: ${actor.fullName} · هاتف: ${addressSnapshot.phone}${waLine} · ${fullAddressLine} · ${totalQty} قطعة · فلاير ${cleanedCode}${notesLine}`,
              type: 'order',
              orderId: created.id,
            })
          );
        }
      }

      await Promise.all(notifTasks);
    }

    res.json({ order: stripOrderSecrets(created), balanceAfter });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر إنشاء الطلب.' });
  }
});

app.post('/api/orders/:id/claim-pickup', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;

  const isManager = hasPermission(actor.role, 'orders:assign_courier', actor.customPermissions);
  if (actor.role !== 'delivery_rep' && !isManager) {
    res.status(403).json({ error: 'هذا الإجراء متاح لمناديب التوصيل أو إدارة التشغيل فقط.' });
    return;
  }

  try {
    const orderId = String(req.params['id'] || '').trim();
    const now = new Date().toISOString();

    const result = await db.transaction(async (tx) => {
      const locked = await tx.execute(sql`SELECT * FROM orders WHERE id = ${orderId} FOR UPDATE`);
      const row = locked.rows[0] as
        | {
            id: string;
            order_number: string;
            customer_id: string;
            area_id: string | null;
            area_name: string | null;
            status: string;
            pickup_rep_id: string | null;
            pickup_rep_name: string | null;
          }
        | undefined;

      if (!row) return { kind: 'not_found' as const };

      if (!isManager) {
        if (!row.area_id) {
          return { kind: 'forbidden' as const };
        }
        const [area] = await tx
          .select()
          .from(serviceAreas)
          .where(eq(serviceAreas.id, row.area_id))
          .limit(1);
        const assigned = Array.isArray(area?.assignedRepIds) ? area.assignedRepIds : [];
        if (!assigned.includes(actor.uid)) {
          return { kind: 'forbidden' as const };
        }
      }

      if (row.pickup_rep_id && row.pickup_rep_id !== actor.uid) {
        return { kind: 'already_claimed' as const, repName: row.pickup_rep_name || 'مندوب آخر' };
      }
      if (row.status !== 'awaiting_pickup' && row.status !== 'created') {
        return { kind: 'invalid_status' as const };
      }

      const [updated] = await tx
        .update(orders)
        .set({
          pickupRepId: actor.uid,
          pickupRepName: actor.fullName,
          status: 'assigned_for_pickup',
          updatedAt: now,
        })
        .where(eq(orders.id, orderId))
        .returning();

      await tx.insert(orderStatusHistory).values({
        id: makeId('hst'),
        orderId,
        previousStatus: row.status,
        newStatus: 'assigned_for_pickup',
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        reason: `قبل المندوب ${actor.fullName} تنفيذ طلب الاستلام`,
        createdAt: now,
      });

      return { kind: 'ok' as const, order: updated };
    });

    if (result.kind === 'not_found') {
      res.status(404).json({ error: 'الطلب غير موجود.' });
      return;
    }
    if (result.kind === 'forbidden') {
      res.status(403).json({ error: 'هذا الطلب غير تابع للمناطق المسندة إليك.' });
      return;
    }
    if (result.kind === 'already_claimed') {
      res.status(409).json({
        error: `تم قبول هذا الطلب بالفعل بواسطة المندوب ${result.repName}.`,
      });
      return;
    }
    if (result.kind === 'invalid_status') {
      res.status(400).json({ error: 'حالة الطلب الحالية لا تسمح بقبوله للاستلام.' });
      return;
    }

    const updatedOrder = result.order;
    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'order.pickup_claimed',
      entityType: 'orders',
      entityId: orderId,
      newValue: actor.fullName,
    });

    const notifs: Promise<unknown>[] = [
      recordNotification({
        userId: updatedOrder.customerId,
        title: `تم تعيين مندوب لطلبك ${updatedOrder.orderNumber}`,
        body: `قبل المندوب ${actor.fullName} طلبك وسيتواصل معك لاستلام الفلاير قريباً.`,
        type: 'order',
        orderId,
      }),
    ];

    // Inform sibling couriers in the same area so two couriers don't go to the same door
    if (updatedOrder.areaId) {
      const [area] = await db
        .select()
        .from(serviceAreas)
        .where(eq(serviceAreas.id, updatedOrder.areaId))
        .limit(1);
      const siblings = (Array.isArray(area?.assignedRepIds) ? area.assignedRepIds : []).filter(
        (id) => id !== actor.uid
      );
      for (const sibId of siblings) {
        notifs.push(
          recordNotification({
            userId: sibId,
            title: `تم قبول الطلب ${updatedOrder.orderNumber}`,
            body: `قام المندوب ${actor.fullName} بقبول استلام هذا الطلب في منطقة ${updatedOrder.areaName || ''}.`,
            type: 'order',
            orderId,
          })
        );
      }
    }

    await Promise.all(notifs);
    res.json({ order: stripOrderSecrets(updatedOrder) });
  } catch (err) {
    dbError(res, err, 'تعذر قبول الطلب.');
  }
});

app.post('/api/orders/:id/transition', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const orderId = String(req.params['id']);
    const newStatus = String(req.body?.newStatus) as OrderStatus;
    const reason = String(req.body?.reason || '').trim();
    const extra = (req.body?.extraUpdates ?? {}) as Partial<OrderRecord>;
    const now = new Date().toISOString();

    const allowedRole =
      hasPermission(actor.role, 'orders:transition', actor.customPermissions) ||
      hasPermission(actor.role, 'pickup:execute', actor.customPermissions) ||
      hasPermission(actor.role, 'delivery:execute', actor.customPermissions) ||
      hasPermission(actor.role, 'operations:inspect', actor.customPermissions) ||
      hasPermission(actor.role, 'ironing:execute', actor.customPermissions) ||
      hasPermission(actor.role, 'qc:execute', actor.customPermissions) ||
      hasPermission(actor.role, 'packaging:execute', actor.customPermissions) ||
      hasPermission(actor.role, 'orders:assign_courier', actor.customPermissions);

    if (!allowedRole) {
      res.status(403).json({ error: 'ليس لديك صلاحية تغيير حالة الطلب.' });
      return;
    }

    const { updated, refundedTokens, refundBalanceAfter, flyerReleased } = await db.transaction(
      async (tx) => {
        const lockedOrderRes = await tx.execute(
          sql`SELECT * FROM orders WHERE id = ${orderId} FOR UPDATE`
        );
        const lockedRow = lockedOrderRes.rows[0] as
          | {
              id: string;
              order_number: string;
              customer_id: string;
              customer_name: string;
              flyer_id: string;
              flyer_code: string;
              status: string;
              delivery_otp_consumed: boolean;
              approved_price: PriceBreakdown | null;
              payment_collected_amount: number | null;
            }
          | undefined;
        if (!lockedRow) throw new Error('الطلب غير موجود.');

        const prevStatus = lockedRow.status as OrderStatus;
        if (!canTransitionOrder(prevStatus, newStatus)) {
          throw new Error(
            `انتقال غير مسموح به من "${ORDER_STATUS_LABELS[prevStatus]}" إلى "${ORDER_STATUS_LABELS[newStatus]}".`
          );
        }
        if (newStatus === 'delivered' && !lockedRow.delivery_otp_consumed) {
          throw new Error('لا يمكن إتمام التسليم قبل التحقق من رمز OTP الخاص بالعميل.');
        }
        if (newStatus === 'ironing_in_progress' && !lockedRow.approved_price) {
          throw new Error('لا يمكن بدء الكي قبل فحص الملابس واعتماد التكلفة النهائية.');
        }

        // Whitelist allowed extraUpdates — never allow client to mutate approvedPrice, wallet, or OTP fields here!
        const safePatch: Record<string, unknown> = {
          status: newStatus,
          updatedAt: now,
        };
        const allowFields = [
          'collectedQuantity',
          'pickupDiscrepancyNote',
          'pickupConfirmedAt',
          'receivedAtCenterAt',
          'pickupRepId',
          'pickupRepName',
          'deliveryRepId',
          'deliveryRepName',
          'ironingAssignedTo',
          'ironingAssignedName',
          'ironingStartedAt',
          'ironingCompletedAt',
          'qcEmployeeId',
          'qcEmployeeName',
          'qcNotes',
          'qcPassedAt',
          'packagingEmployeeId',
          'packagingEmployeeName',
          'packedCount',
          'packagingNotes',
          'packagedAt',
          'internalNotes',
        ] as const;
        for (const k of allowFields) {
          if (k in extra) {
            safePatch[k] = extra[k];
          }
        }

        let refunded = 0;
        let nextBalance = 0;
        let releasedFlyer = false;

        if (newStatus === 'cancelled') {
          const collected = Math.round(Number(lockedRow.payment_collected_amount ?? 0) * 100) / 100;
          if (collected > 0) {
            const refundRef = `order-cancel-refund-${orderId}`;
            const existingRefund = await tx
              .select({ id: walletTransactions.id })
              .from(walletTransactions)
              .where(eq(walletTransactions.referenceKey, refundRef))
              .limit(1);

            if (existingRefund.length === 0) {
              await tx
                .insert(walletAccounts)
                .values({
                  id: lockedRow.customer_id,
                  customerId: lockedRow.customer_id,
                  customerName: lockedRow.customer_name,
                  customerEmail: '',
                  balance: 0,
                  totalCredits: 0,
                  totalDebits: 0,
                  status: 'active',
                  createdAt: now,
                  updatedAt: now,
                })
                .onConflictDoNothing();

              const lockedWallet = await tx.execute(
                sql`SELECT * FROM wallet_accounts WHERE customer_id = ${lockedRow.customer_id} FOR UPDATE`
              );
              const wRow = lockedWallet.rows[0] as {
                balance: number;
                total_credits: number;
                customer_name: string;
              };
              const balBefore = Math.round(Number(wRow.balance ?? 0) * 100) / 100;
              nextBalance = Math.round((balBefore + collected) * 100) / 100;

              await tx
                .update(walletAccounts)
                .set({
                  balance: nextBalance,
                  totalCredits: Math.round((Number(wRow.total_credits ?? 0) + collected) * 100) / 100,
                  updatedAt: now,
                })
                .where(eq(walletAccounts.customerId, lockedRow.customer_id));

              await tx.insert(walletTransactions).values({
                id: makeId('wtx'),
                customerId: lockedRow.customer_id,
                customerName: wRow.customer_name || lockedRow.customer_name,
                orderId,
                orderNumber: lockedRow.order_number,
                type: 'refund',
                amount: collected,
                balanceBefore: balBefore,
                balanceAfter: nextBalance,
                description: `استرجاع تلقائي لإلغاء الطلب ${lockedRow.order_number}`,
                reason: reason || 'إلغاء الطلب واسترجاع كامل التوكنز المخصومة',
                referenceKey: refundRef,
                createdBy: actor.uid,
                createdByName: actor.fullName,
                createdAt: now,
              });

              refunded = collected;
            }
            safePatch['paymentCollectedAmount'] = 0;
            safePatch['paymentStatus'] = 'unpaid';
          }

          // Release reserved flyer back to available atomically if still reserved
          const releasedRows = await tx
            .update(flyers)
            .set({
              status: 'available',
              orderId: null,
              orderNumber: null,
              reservedAt: null,
              updatedAt: now,
            })
            .where(and(eq(flyers.code, lockedRow.flyer_id), eq(flyers.status, 'reserved')))
            .returning();

          if (releasedRows[0]) {
            releasedFlyer = true;
            await tx
              .update(flyerBatches)
              .set({
                reservedCount: sql`GREATEST(0, ${flyerBatches.reservedCount} - 1)`,
                availableCount: sql`${flyerBatches.availableCount} + 1`,
              })
              .where(eq(flyerBatches.id, releasedRows[0].batchId));

            await tx.insert(flyerMovements).values({
              id: makeId('mov'),
              flyerId: releasedRows[0].code,
              flyerCode: releasedRows[0].code,
              batchId: releasedRows[0].batchId,
              previousStatus: 'reserved',
              newStatus: 'available',
              action: 'return',
              reason: `تحرير تلقائي بعد إلغاء الطلب ${lockedRow.order_number}`,
              orderId,
              userId: actor.uid,
              userName: actor.fullName,
              createdAt: now,
            });
          }
        }

        const [nextOrder] = await tx
          .update(orders)
          .set(safePatch)
          .where(eq(orders.id, orderId))
          .returning();

        await tx.insert(orderStatusHistory).values({
          id: makeId('hst'),
          orderId,
          previousStatus: prevStatus,
          newStatus,
          userId: actor.uid,
          userName: actor.fullName,
          userRole: actor.role,
          reason:
            newStatus === 'cancelled' && refunded > 0
              ? `${reason || 'تم إلغاء الطلب'} — تم استرجاع ${refunded} توكن${releasedFlyer ? ' وتحرير الفلاير' : ''}`
              : reason,
          createdAt: now,
        });

        return {
          updated: nextOrder,
          refundedTokens: refunded,
          refundBalanceAfter: nextBalance,
          flyerReleased: releasedFlyer,
        };
      }
    );

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: newStatus === 'cancelled' ? 'order.cancelled_and_refunded' : 'order.status_changed',
      entityType: 'orders',
      entityId: orderId,
      newValue: newStatus,
      reason,
      metadata:
        newStatus === 'cancelled'
          ? { refundedTokens, flyerReleased }
          : undefined,
    });

    await recordNotification({
      userId: updated.customerId,
      title:
        newStatus === 'cancelled' && refundedTokens > 0
          ? `تم إلغاء الطلب ${updated.orderNumber} واسترجاع ${refundedTokens} توكن`
          : `تحديث الطلب ${updated.orderNumber}`,
      body:
        newStatus === 'cancelled' && refundedTokens > 0
          ? `تم إلغاء طلبك وإرجاع ${refundedTokens} توكن إلى محفظتك تلقائياً. رصيدك الحالي: ${refundBalanceAfter} توكن.`
          : `حالة طلبك الآن: ${ORDER_STATUS_LABELS[newStatus]}.`,
      type: newStatus === 'cancelled' ? 'wallet' : 'order',
      orderId,
    });

    res.json({ ok: true, refundedTokens, flyerReleased });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر تحديث حالة الطلب.' });
  }
});

app.post('/api/orders/:id/inspection', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'operations:inspect');
  if (!actor) return;
  try {
    const orderId = String(req.params['id']);
    const actualItems = (Array.isArray(req.body?.actualItems) ? req.body.actualItems : []) as OrderItemLine[];
    const actualQuantity = actualItems.reduce((sum, i) => sum + Number(i.quantity), 0);
    if (actualQuantity <= 0) {
      res.status(400).json({ error: 'يرجى إدخال قطعة واحدة على الأقل في الفحص الفعلي.' });
      return;
    }
    const inspectionNotes = String(req.body?.inspectionNotes || '').trim();
    const specialHandling = String(req.body?.specialHandling || '').trim();
    const damagedFlag = Boolean(req.body?.damagedFlag);
    const photos = (Array.isArray(req.body?.photos) ? req.body.photos : []) as string[];
    const proposedPrice = req.body?.proposedPrice as PriceBreakdown;
    const now = new Date().toISOString();

    const normalizedProposed: PriceBreakdown = {
      ...proposedPrice,
      currency: 'توكن',
    };

    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) throw new Error('الطلب غير موجود.');

      await tx
        .update(orders)
        .set({
          actualItems,
          actualQuantity,
          inspectionNotes,
          specialHandling,
          damagedFlag,
          inspectionPhotos: photos,
          proposedPrice: normalizedProposed,
          status: 'awaiting_price_approval',
          updatedAt: now,
        })
        .where(eq(orders.id, orderId));

      await tx.insert(orderStatusHistory).values({
        id: makeId('hst'),
        orderId,
        previousStatus: order.status,
        newStatus: 'awaiting_price_approval',
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        reason: `تم الفحص الفعلي بعدد ${actualQuantity} قطع واقتراح السعر النهائي`,
        createdAt: now,
      });
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'order.inspection_submitted',
      entityType: 'orders',
      entityId: orderId,
      newValue: String(proposedPrice?.finalTotal ?? 0),
      metadata: { actualQuantity, damagedFlag },
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر تسجيل الفحص.' });
  }
});

app.post('/api/orders/:id/approve-price', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  const isAdjustment = Boolean(req.body?.isAdjustment);
  const perm = isAdjustment ? 'operations:adjust_price' : 'operations:approve_price';
  if (!hasPermission(actor.role, perm, actor.customPermissions)) {
    res.status(403).json({ error: 'ليس لديك صلاحية اعتماد أو تعديل السعر النهائي.' });
    return;
  }

  try {
    const orderId = String(req.params['id']);
    const priceBreakdown = req.body?.priceBreakdown as PriceBreakdown;
    const reason = String(req.body?.reason || '').trim();
    const now = new Date().toISOString();

    const approvedFinalTotal = Math.round(Number(priceBreakdown?.finalTotal ?? 0) * 100) / 100;
    if (!Number.isFinite(approvedFinalTotal) || approvedFinalTotal < 0) {
      res.status(400).json({ error: 'إجمالي التوكنز النهائي غير صالح.' });
      return;
    }

    const approved: PriceBreakdown = {
      ...priceBreakdown,
      finalTotal: approvedFinalTotal,
      currency: 'توكن',
      approvedAt: now,
      approvedBy: actor.uid,
      approvedByName: actor.fullName,
    };

    const { order, previousTotal, settlementDelta, balanceAfter } = await db.transaction(async (tx) => {
      const lockedOrder = await tx.execute(sql`SELECT * FROM orders WHERE id = ${orderId} FOR UPDATE`);
      const existing = lockedOrder.rows[0] as
        | {
            id: string;
            order_number: string;
            customer_id: string;
            customer_name: string;
            status: string;
            approved_price: PriceBreakdown | null;
            payment_collected_amount: number | null;
          }
        | undefined;
      if (!existing) throw new Error('الطلب غير موجود.');

      const prevTotal = existing.approved_price?.finalTotal ?? null;
      const prevStatus = existing.status as OrderStatus;
      const nextStatus: OrderStatus =
        prevStatus === 'awaiting_price_approval' ||
        prevStatus === 'inspection_in_progress' ||
        prevStatus === 'received_at_center'
          ? 'price_approved'
          : prevStatus;

      const alreadyCollected =
        Math.round(Number(existing.payment_collected_amount ?? 0) * 100) / 100;
      const delta = Math.round((approvedFinalTotal - alreadyCollected) * 100) / 100;
      let nextBalance = 0;

      if (delta !== 0) {
        await tx
          .insert(walletAccounts)
          .values({
            id: existing.customer_id,
            customerId: existing.customer_id,
            customerName: existing.customer_name,
            customerEmail: '',
            balance: 0,
            totalCredits: 0,
            totalDebits: 0,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();

        const lockedWallet = await tx.execute(
          sql`SELECT * FROM wallet_accounts WHERE customer_id = ${existing.customer_id} FOR UPDATE`
        );
        const wRow = lockedWallet.rows[0] as {
          balance: number;
          total_credits: number;
          total_debits: number;
          customer_name: string;
        };
        const balBefore = Math.round(Number(wRow.balance ?? 0) * 100) / 100;

        if (delta > 0) {
          if (balBefore < delta) {
            throw new Error(
              `رصيد العميل غير كافٍ لتغطية فرق الفحص. الفرق المطلوب ${delta} توكن، ورصيد العميل الحالي ${balBefore} توكن. يرجى إبلاغ العميل بشحن التوكنز أو تعديل المبلغ.`
            );
          }
          nextBalance = Math.round((balBefore - delta) * 100) / 100;
          await tx
            .update(walletAccounts)
            .set({
              balance: nextBalance,
              totalDebits: Math.round((Number(wRow.total_debits ?? 0) + delta) * 100) / 100,
              updatedAt: now,
            })
            .where(eq(walletAccounts.customerId, existing.customer_id));

          await tx.insert(walletTransactions).values({
            id: makeId('wtx'),
            customerId: existing.customer_id,
            customerName: wRow.customer_name || existing.customer_name,
            orderId,
            orderNumber: existing.order_number,
            type: 'order_usage',
            amount: delta,
            balanceBefore: balBefore,
            balanceAfter: nextBalance,
            description: `تسوية فرق فحص الطلب ${existing.order_number} (+${delta} توكن)`,
            reason: reason || `زيادة التكلفة الفعلية من ${alreadyCollected} إلى ${approvedFinalTotal} توكن`,
            referenceKey: `order-settle-${orderId}-${Date.now()}`,
            createdBy: actor.uid,
            createdByName: actor.fullName,
            createdAt: now,
          });
        } else {
          const refundAmt = Math.abs(delta);
          nextBalance = Math.round((balBefore + refundAmt) * 100) / 100;
          await tx
            .update(walletAccounts)
            .set({
              balance: nextBalance,
              totalCredits: Math.round((Number(wRow.total_credits ?? 0) + refundAmt) * 100) / 100,
              updatedAt: now,
            })
            .where(eq(walletAccounts.customerId, existing.customer_id));

          await tx.insert(walletTransactions).values({
            id: makeId('wtx'),
            customerId: existing.customer_id,
            customerName: wRow.customer_name || existing.customer_name,
            orderId,
            orderNumber: existing.order_number,
            type: 'refund',
            amount: refundAmt,
            balanceBefore: balBefore,
            balanceAfter: nextBalance,
            description: `استرجاع فرق فحص الطلب ${existing.order_number} (${refundAmt} توكن)`,
            reason: reason || `انخفاض التكلفة الفعلية من ${alreadyCollected} إلى ${approvedFinalTotal} توكن`,
            referenceKey: `order-settle-${orderId}-${Date.now()}`,
            createdBy: actor.uid,
            createdByName: actor.fullName,
            createdAt: now,
          });
        }
      }

      const [updated] = await tx
        .update(orders)
        .set({
          approvedPrice: approved,
          proposedPrice: approved,
          paymentCollectedAmount: approvedFinalTotal,
          paymentStatus: 'collected',
          status: nextStatus,
          updatedAt: now,
        })
        .where(eq(orders.id, orderId))
        .returning();

      const settleNote =
        delta > 0
          ? ` — تم خصم فرق ${delta} توكن`
          : delta < 0
            ? ` — تم استرجاع فرق ${Math.abs(delta)} توكن`
            : ' — مطابق للمخصوم مسبقاً';

      await tx.insert(orderStatusHistory).values({
        id: makeId('hst'),
        orderId,
        previousStatus: prevStatus,
        newStatus: nextStatus,
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        reason: `${reason || `اعتماد التكلفة النهائية: ${approvedFinalTotal} توكن`}${settleNote}`,
        createdAt: now,
      });

      return { order: updated, previousTotal: prevTotal, settlementDelta: delta, balanceAfter: nextBalance };
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: isAdjustment ? 'order.price_adjusted' : 'order.price_approved',
      entityType: 'orders',
      entityId: orderId,
      previousValue: previousTotal !== null ? String(previousTotal) : null,
      newValue: String(approved.finalTotal),
      reason: reason || 'اعتماد التكلفة النهائية وتسوية الفرق بعد الفحص',
      metadata: { settlementDelta },
    });

    const settleMessage =
      settlementDelta > 0
        ? ` وتم خصم فرق ${settlementDelta} توكن من محفظتك. رصيدك المتبقي: ${balanceAfter} توكن.`
        : settlementDelta < 0
          ? ` وتم استرجاع ${Math.abs(settlementDelta)} توكن إلى محفظتك تلقائياً. رصيدك الحالي: ${balanceAfter} توكن.`
          : ' (مطابق للمبلغ المخصوم عند الإرسال بدون أي فرق).';

    await recordNotification({
      userId: order.customerId,
      title: `تم اعتماد فحص الطلب ${order.orderNumber}`,
      body: `التكلفة النهائية المعتمدة هي ${approved.finalTotal} توكن${settleMessage}`,
      type: settlementDelta !== 0 ? 'wallet' : 'order',
      orderId,
    });

    res.json({ ok: true, settlementDelta, balanceAfter });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر اعتماد السعر.' });
  }
});

app.post('/api/orders/:id/otp/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  if (actor.role === 'customer') {
    res.status(403).json({ error: 'لا يمكن للعميل إصدار رمز التسليم بنفسه.' });
    return;
  }

  try {
    const orderId = String(req.params['id']);
    const settings = await getSettingsRow();
    const otpPlain = generateSecureOtp();
    const otpHash = sha256Hex(`${orderId}:${otpPlain}`);
    const expiresAt = new Date(
      Date.now() + (settings.otpValidityMinutes || 30) * 60 * 1000
    ).toISOString();
    const now = new Date().toISOString();

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'الطلب غير موجود.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(orders)
        .set({
          deliveryOtpHash: otpHash,
          deliveryOtpExpiresAt: expiresAt,
          deliveryOtpAttempts: 0,
          deliveryOtpConsumed: false,
          updatedAt: now,
        })
        .where(eq(orders.id, orderId));

      await tx
        .insert(orderDeliveryOtps)
        .values({
          orderId,
          orderNumber: order.orderNumber,
          customerId: order.customerId,
          code: otpPlain,
          expiresAt,
          consumed: false,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: orderDeliveryOtps.orderId,
          set: {
            code: otpPlain,
            expiresAt,
            consumed: false,
            createdAt: now,
          },
        });
    });

    await recordNotification({
      userId: order.customerId,
      title: `رمز استلام الطلب ${order.orderNumber}`,
      body: 'طلبك جاهز للتوصيل. ستجد رمز التحقق OTP داخل تفاصيل الطلب لتسليمه للمندوب عند الاستلام.',
      type: 'order',
      orderId,
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'order.otp_generated',
      entityType: 'orders',
      entityId: orderId,
      newValue: expiresAt,
    });

    res.json({ expiresAt });
  } catch (err) {
    dbError(res, err, 'تعذر إصدار رمز التحقق.');
  }
});

// STRICTLY customer-only! Never returned to couriers or staff.
app.get('/api/orders/:id/otp', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const orderId = String(req.params['id']);
    const [rec] = await db
      .select()
      .from(orderDeliveryOtps)
      .where(and(eq(orderDeliveryOtps.orderId, orderId), eq(orderDeliveryOtps.customerId, actor.uid)))
      .limit(1);
    if (!rec || rec.consumed) {
      res.json({ code: null });
      return;
    }
    res.json({ code: rec.code, expiresAt: rec.expiresAt });
  } catch (err) {
    dbError(res, err, 'تعذر قراءة رمز الاستلام.');
  }
});

app.post('/api/orders/:id/otp/verify', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  if (actor.role === 'customer') {
    res.status(403).json({ error: 'تأكيد التسليم يتم فقط عبر المندوب أو الإدارة.' });
    return;
  }

  try {
    const orderId = String(req.params['id']);
    const trimmed = String(req.body?.otpInput || '').trim();
    if (!/^\d{6}$/.test(trimmed)) {
      res.status(400).json({ error: 'يرجى إدخال رمز التحقق المكون من 6 أرقام.' });
      return;
    }

    const settings = await getSettingsRow();
    const maxAttempts = Math.max(1, Number(settings.otpMaxAttempts) || 5);
    const candidateHash = sha256Hex(`${orderId}:${trimmed}`);
    const now = new Date().toISOString();

    let failedError: string | null = null;

    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) {
        failedError = 'الطلب غير موجود.';
        return;
      }
      if (order.deliveryOtpConsumed) {
        failedError = 'تم استخدام رمز OTP هذا مسبقاً لإتمام التسليم.';
        return;
      }
      if (!order.deliveryOtpHash || !order.deliveryOtpExpiresAt) {
        failedError = 'لم يتم إصدار رمز OTP لهذا الطلب بعد.';
        return;
      }
      if (new Date(order.deliveryOtpExpiresAt).getTime() < Date.now()) {
        failedError = 'انتهت صلاحية رمز OTP. اطلب من الإدارة إعادة إصدار رمز جديد.';
        return;
      }
      const attempts = order.deliveryOtpAttempts ?? 0;
      if (attempts >= maxAttempts) {
        failedError = 'تم تجاوز الحد الأقصى للمحاولات المسموحة لرمز OTP.';
        return;
      }
      if (candidateHash !== order.deliveryOtpHash) {
        await tx
          .update(orders)
          .set({ deliveryOtpAttempts: attempts + 1, updatedAt: now })
          .where(eq(orders.id, orderId));
        failedError = `رمز التحقق غير صحيح. المحاولات المتبقية: ${maxAttempts - (attempts + 1)}`;
        return;
      }

      await tx
        .update(orders)
        .set({
          deliveryOtpConsumed: true,
          deliveredAt: now,
          status: 'delivered',
          updatedAt: now,
        })
        .where(eq(orders.id, orderId));

      await tx
        .update(orderDeliveryOtps)
        .set({ consumed: true })
        .where(eq(orderDeliveryOtps.orderId, orderId));

      const [flyer] = await tx.select().from(flyers).where(eq(flyers.code, order.flyerId)).limit(1);
      if (flyer) {
        await tx
          .update(flyers)
          .set({ status: 'consumed', consumedAt: now, updatedAt: now })
          .where(eq(flyers.code, order.flyerId));

        await tx
          .update(flyerBatches)
          .set({
            reservedCount: sql`GREATEST(0, ${flyerBatches.reservedCount} - 1)`,
            consumedCount: sql`${flyerBatches.consumedCount} + 1`,
          })
          .where(eq(flyerBatches.id, flyer.batchId));

        await tx.insert(flyerMovements).values({
          id: makeId('mov'),
          flyerId: order.flyerId,
          flyerCode: order.flyerCode,
          batchId: flyer.batchId,
          previousStatus: flyer.status,
          newStatus: 'consumed',
          action: 'consume',
          reason: `استهلاك نهائي عند تسليم الطلب ${order.orderNumber}`,
          orderId,
          userId: actor.uid,
          userName: actor.fullName,
          createdAt: now,
        });
      }

      await tx.insert(orderStatusHistory).values({
        id: makeId('hst'),
        orderId,
        previousStatus: order.status,
        newStatus: 'delivered',
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        reason: 'تم التحقق من OTP وتسليم الطلب بنجاح',
        createdAt: now,
      });
    });

    if (failedError) {
      res.status(400).json({ error: failedError });
      return;
    }

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'order.otp_verified_delivered',
      entityType: 'orders',
      entityId: orderId,
      newValue: 'delivered',
    });

    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر التحقق من رمز الاستلام.');
  }
});

app.get('/api/orders/:id/history', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const orderId = String(req.params['id']);
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'الطلب غير موجود.' });
      return;
    }
    const canSee =
      hasPermission(actor.role, 'orders:view_all', actor.customPermissions) ||
      order.customerId === actor.uid ||
      order.pickupRepId === actor.uid ||
      order.deliveryRepId === actor.uid;
    if (!canSee) {
      res.status(403).json({ error: 'غير مصرح.' });
      return;
    }
    const rows = await db
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, orderId))
      .orderBy(desc(orderStatusHistory.createdAt));
    res.json({ history: rows });
  } catch (err) {
    dbError(res, err, 'تعذر تحميل سجل الطلب.');
  }
});

// ==================== WALLET LEDGER (IMMUTABLE) ====================

app.post('/api/wallet/entries', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'wallet:adjust');
  if (!actor) return;
  try {
    const customerId = String(req.body?.customerId || '').trim();
    const customerName = String(req.body?.customerName || '').trim();
    const customerEmail = String(req.body?.customerEmail || '').trim();
    const type = String(req.body?.type) as WalletTransactionType;
    const cleanAmount = Math.round(Number(req.body?.amount) * 100) / 100;
    const description = String(req.body?.description || '').trim();
    const reason = String(req.body?.reason || '').trim();
    const orderId = req.body?.orderId ? String(req.body.orderId) : null;
    const orderNumber = req.body?.orderNumber ? String(req.body.orderNumber) : null;
    const referenceKey = req.body?.referenceKey ? String(req.body.referenceKey).trim() : null;
    const referenceTransactionId = req.body?.referenceTransactionId
      ? String(req.body.referenceTransactionId).trim()
      : null;

    if (!customerId) {
      res.status(400).json({ error: 'معرف العميل مطلوب.' });
      return;
    }
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      res.status(400).json({ error: 'المبلغ يجب أن يكون رقماً موجباً أكبر من صفر.' });
      return;
    }
    if (!reason) {
      res.status(400).json({ error: 'سبب القيد المحاسبي إلزامي.' });
      return;
    }

    const isCredit = type === 'credit' || type === 'refund';
    const now = new Date().toISOString();

    const createdTx = await db.transaction(async (tx) => {
      if (referenceKey) {
        const dup = await tx
          .select({ id: walletTransactions.id })
          .from(walletTransactions)
          .where(eq(walletTransactions.referenceKey, referenceKey))
          .limit(1);
        if (dup.length > 0) {
          throw new Error('تم تسجيل هذه العملية المالية مسبقاً (منع التكرار).');
        }
      }

      // Ensure account exists
      await tx
        .insert(walletAccounts)
        .values({
          id: customerId,
          customerId,
          customerName,
          customerEmail,
          balance: 0,
          totalCredits: 0,
          totalDebits: 0,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();

      // Row-level lock inside transaction for absolute ledger safety
      const locked = await tx.execute(
        sql`SELECT * FROM wallet_accounts WHERE customer_id = ${customerId} FOR UPDATE`
      );
      const current = locked.rows[0] as {
        customer_name: string;
        balance: number;
        total_credits: number;
        total_debits: number;
      };
      const balanceBefore = Math.round(Number(current.balance) * 100) / 100;
      const balanceAfter =
        Math.round((balanceBefore + (isCredit ? cleanAmount : -cleanAmount)) * 100) / 100;

      if (balanceAfter < 0) {
        throw new Error(
          `الرصيد غير كافٍ. الرصيد الحالي ${balanceBefore.toFixed(2)} والمبلغ المطلوب خصمه ${cleanAmount.toFixed(2)}.`
        );
      }

      await tx
        .update(walletAccounts)
        .set({
          balance: balanceAfter,
          totalCredits: isCredit
            ? Math.round((Number(current.total_credits) + cleanAmount) * 100) / 100
            : Number(current.total_credits),
          totalDebits: !isCredit
            ? Math.round((Number(current.total_debits) + cleanAmount) * 100) / 100
            : Number(current.total_debits),
          updatedAt: now,
        })
        .where(eq(walletAccounts.customerId, customerId));

      const [entry] = await tx
        .insert(walletTransactions)
        .values({
          id: makeId('wtx'),
          customerId,
          customerName: current.customer_name || customerName,
          orderId,
          orderNumber,
          type,
          amount: cleanAmount,
          balanceBefore,
          balanceAfter,
          description: description || WALLET_TX_LABELS[type] || type,
          reason,
          referenceKey,
          referenceTransactionId,
          createdBy: actor.uid,
          createdByName: actor.fullName,
          createdAt: now,
        })
        .returning();

      return entry;
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: `wallet.${type}`,
      entityType: 'walletTransactions',
      entityId: createdTx.id,
      previousValue: String(createdTx.balanceBefore),
      newValue: String(createdTx.balanceAfter),
      reason,
      metadata: { customerId, amount: cleanAmount },
    });

    await recordNotification({
      userId: customerId,
      title: `حركة محفظة: ${WALLET_TX_LABELS[type] || type}`,
      body: `${isCredit ? '+' : '-'}${cleanAmount.toFixed(2)} — الرصيد الحالي: ${createdTx.balanceAfter.toFixed(2)}`,
      type: 'wallet',
      orderId,
    });

    res.json({ transaction: createdTx });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر تسجيل القيد المالي.' });
  }
});

// ==================== AUTOMATIC PAYMENTS (PAYMOB) ====================

app.get('/api/payments/config', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const settings = await getSettingsRow();
    const cfg = getPaymobConfig();
    res.json({
      configured: cfg.configured,
      cardEnabled: cfg.cardEnabled,
      walletEnabled: cfg.walletEnabled,
      vodafoneCashEnabled: Boolean(settings.vodafoneCashNumber?.trim()),
      instapayEnabled: Boolean(settings.instapayHandle?.trim() || settings.instapayLink?.trim()),
      currency: settings.currency,
      tokenUnitValue: settings.tokenUnitValue ?? null,
    });
  } catch (err) {
    dbError(res, err, 'تعذر تحميل إعدادات الدفع.');
  }
});

// ==================== VODAFONE CASH & INSTAPAY TRANSFERS ====================

const SAFE_RECEIPT_DATA_URL = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

app.post('/api/payments/manual-transfer/submit', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;

  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const method = body['method'];
    if (method !== 'vodafone_cash' && method !== 'instapay') {
      res.status(400).json({ error: 'يرجى اختيار طريقة التحويل (فودافون كاش أو إنستا باي).' });
      return;
    }

    const rawAmount = Number(body['amount']);
    if (!Number.isFinite(rawAmount) || rawAmount < 10 || rawAmount > 50000) {
      res.status(400).json({ error: 'يرجى إدخال مبلغ صحيح بين 10 و 50,000 جنيه.' });
      return;
    }

    const senderIdentifier = String(body['senderIdentifier'] ?? '').trim().slice(0, 120);
    if (senderIdentifier.length < 3) {
      res.status(400).json({
        error:
          method === 'vodafone_cash'
            ? 'يرجى إدخال رقم فودافون كاش الذي تم التحويل منه.'
            : 'يرجى إدخال حساب أو رقم الهاتف المحوّل منه على إنستا باي.',
      });
      return;
    }

    const transferReference = String(body['transferReference'] ?? '').trim().slice(0, 100) || null;
    const rawReceipt = typeof body['receiptImage'] === 'string' ? body['receiptImage'].trim() : '';
    let receiptImage: string | null = null;
    if (rawReceipt) {
      if (rawReceipt.length > 2_800_000 || !SAFE_RECEIPT_DATA_URL.test(rawReceipt)) {
        res.status(400).json({
          error: 'صيغة صورة الإيصال غير مدعومة أو حجمها كبير جداً. يرجى رفع صورة JPG أو PNG أو WebP.',
        });
        return;
      }
      receiptImage = rawReceipt;
    }

    const settings = await getSettingsRow();
    if (method === 'vodafone_cash' && !settings.vodafoneCashNumber?.trim()) {
      res.status(400).json({ error: 'رقم فودافون كاش غير مضاف بعد من إعدادات النظام.' });
      return;
    }
    if (
      method === 'instapay' &&
      !settings.instapayHandle?.trim() &&
      !settings.instapayLink?.trim()
    ) {
      res.status(400).json({ error: 'بيانات إنستا باي غير مضافة بعد من إعدادات النظام.' });
      return;
    }

    if (transferReference) {
      const existing = await db
        .select({ id: paymentTopups.id, status: paymentTopups.status })
        .from(paymentTopups)
        .where(
          and(
            eq(paymentTopups.transferReference, transferReference),
            inArray(paymentTopups.status, ['pending', 'paid'])
          )
        )
        .limit(1);
      if (existing.length > 0) {
        res.status(409).json({
          error: 'رقم العملية هذا مسجل بالفعل في طلب شحن سابق. يرجى التأكد من رقم العملية.',
        });
        return;
      }
    }

    const cleanAmount = Math.round(rawAmount * 100) / 100;
    const amountCents = Math.round(cleanAmount * 100);
    const currency = (settings.currency || 'EGP').toUpperCase();
    const tokenUnitValue =
      settings.tokenUnitValue && settings.tokenUnitValue > 0 ? settings.tokenUnitValue : null;
    if (!tokenUnitValue) {
      res.status(400).json({
        error: 'سعر التوكن الواحد غير محدد بعد من إعدادات النظام. يرجى من الإدارة تحديد قيمة التوكن أولاً.',
      });
      return;
    }
    const tokensAmount = Math.round((cleanAmount / tokenUnitValue) * 100) / 100;

    const now = new Date().toISOString();
    const topupId = makeId('pay');
    const prefix = method === 'vodafone_cash' ? 'VFC' : 'IPA';
    const merchantOrderId = `DLB-${prefix}-${topupId.slice(-6).toUpperCase()}`;

    const [created] = await db
      .insert(paymentTopups)
      .values({
        id: topupId,
        merchantOrderId,
        customerId: actor.uid,
        customerName: actor.fullName,
        customerEmail: actor.email,
        method,
        amountEgp: cleanAmount,
        amountCents,
        currency,
        tokensAmount,
        tokenUnitValueSnapshot: tokenUnitValue,
        status: 'pending',
        provider: 'manual_transfer',
        transferReference,
        senderIdentifier,
        receiptImage,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const methodLabel = method === 'vodafone_cash' ? 'فودافون كاش' : 'إنستا باي';

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'payment.manual_transfer_submitted',
      entityType: 'paymentTopups',
      entityId: topupId,
      newValue: `${cleanAmount} ${currency} عبر ${methodLabel} من ${senderIdentifier}`,
      metadata: { method, amount: cleanAmount, transferReference },
    });

    const reviewers = await db
      .select({ uid: users.uid })
      .from(users)
      .where(
        and(
          eq(users.status, 'active'),
          inArray(users.role, ['super_admin', 'accountant', 'operations_manager'])
        )
      );

    await Promise.all(
      reviewers.map((rev) =>
        recordNotification({
          userId: rev.uid,
          title: `طلب شحن جديد (${methodLabel})`,
          body: `${actor.fullName} أرسل تحويل بمبلغ ${cleanAmount.toFixed(2)} ${currency}${
            tokensAmount ? ` (${tokensAmount} توكن)` : ''
          } — بانتظار المراجعة والاعتماد.`,
          type: 'wallet',
        })
      )
    );

    res.status(201).json({ topup: created });
  } catch (err) {
    dbError(res, err, 'تعذر إرسال طلب الشحن.');
  }
});

app.post('/api/payments/manual-transfer/:id/review', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'wallet:adjust');
  if (!actor) return;

  try {
    const id = String(req.params.id || '').trim();
    const decision = req.body?.decision;
    const note = String(req.body?.note ?? '').trim().slice(0, 240);

    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'القرار غير صالح.' });
      return;
    }

    const now = new Date().toISOString();

    const result = await db.transaction(async (tx) => {
      const lockedRows = await tx.execute(
        sql`SELECT * FROM payment_topups WHERE id = ${id} FOR UPDATE`
      );
      const row = lockedRows.rows[0] as
        | {
            id: string;
            merchant_order_id: string;
            customer_id: string;
            customer_name: string;
            customer_email: string;
            method: string;
            amount_egp: number;
            currency: string;
            tokens_amount: number | null;
            status: string;
          }
        | undefined;

      if (!row) return { kind: 'not_found' as const };
      if (row.status !== 'pending') return { kind: 'already_reviewed' as const };

      if (decision === 'reject') {
        const reasonText = note || 'لم يتم العثور على التحويل أو البيانات غير مطابقة.';
        const [updated] = await tx
          .update(paymentTopups)
          .set({
            status: 'rejected',
            failureReason: reasonText,
            reviewedBy: actor.uid,
            reviewedByName: actor.fullName,
            reviewedAt: now,
            updatedAt: now,
          })
          .where(eq(paymentTopups.id, row.id))
          .returning();
        return {
          kind: 'rejected' as const,
          topup: updated,
          customerId: row.customer_id,
          amount: Number(row.amount_egp),
          currency: row.currency,
          method: row.method,
          reason: reasonText,
        };
      }

      const cleanAmount = Math.round(Number(row.amount_egp) * 100) / 100;
      const currentSettings = await getSettingsRow();
      const computedTokens =
        row.tokens_amount && Number(row.tokens_amount) > 0
          ? Math.round(Number(row.tokens_amount) * 100) / 100
          : currentSettings.tokenUnitValue && currentSettings.tokenUnitValue > 0
            ? Math.round((cleanAmount / currentSettings.tokenUnitValue) * 100) / 100
            : null;
      if (!computedTokens || computedTokens <= 0) {
        return { kind: 'missing_token_rate' as const };
      }

      await tx
        .insert(walletAccounts)
        .values({
          id: row.customer_id,
          customerId: row.customer_id,
          customerName: row.customer_name,
          customerEmail: row.customer_email,
          balance: 0,
          totalCredits: 0,
          totalDebits: 0,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();

      const lockedWallet = await tx.execute(
        sql`SELECT * FROM wallet_accounts WHERE customer_id = ${row.customer_id} FOR UPDATE`
      );
      const walletRow = lockedWallet.rows[0] as {
        balance: number;
        total_credits: number;
        customer_name: string;
      };

      const balanceBefore = Math.round(Number(walletRow.balance) * 100) / 100;
      const balanceAfter = Math.round((balanceBefore + computedTokens) * 100) / 100;
      const walletTxId = makeId('wtx');
      const methodLabel = row.method === 'vodafone_cash' ? 'فودافون كاش' : 'إنستا باي';

      await tx
        .update(walletAccounts)
        .set({
          balance: balanceAfter,
          totalCredits: Math.round((Number(walletRow.total_credits) + computedTokens) * 100) / 100,
          updatedAt: now,
        })
        .where(eq(walletAccounts.customerId, row.customer_id));

      await tx
        .insert(walletTransactions)
        .values({
          id: walletTxId,
          customerId: row.customer_id,
          customerName: walletRow.customer_name || row.customer_name,
          orderId: null,
          orderNumber: null,
          type: 'credit',
          amount: computedTokens,
          balanceBefore,
          balanceAfter,
          description: `شحن ${computedTokens} توكن عبر ${methodLabel} (تحويل ${cleanAmount.toFixed(2)} ${row.currency})`,
          reason: note || `اعتماد تحويل مرجع ${row.merchant_order_id}`,
          referenceKey: `transfer-${row.id}`,
          referenceTransactionId: row.merchant_order_id,
          createdBy: actor.uid,
          createdByName: actor.fullName,
          createdAt: now,
        })
        .onConflictDoNothing();

      const [updated] = await tx
        .update(paymentTopups)
        .set({
          status: 'paid',
          tokensAmount: computedTokens,
          walletTransactionId: walletTxId,
          paidAt: now,
          reviewedBy: actor.uid,
          reviewedByName: actor.fullName,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(paymentTopups.id, row.id))
        .returning();

      return {
        kind: 'approved' as const,
        topup: updated,
        customerId: row.customer_id,
        amount: cleanAmount,
        currency: row.currency,
        methodLabel,
        tokensAmount: computedTokens,
        balanceBefore,
        balanceAfter,
      };
    });

    if (result.kind === 'not_found') {
      res.status(404).json({ error: 'طلب الشحن غير موجود.' });
      return;
    }
    if (result.kind === 'already_reviewed') {
      res.status(409).json({ error: 'تمت مراجعة هذا الطلب مسبقاً ولا يمكن تكرار الإجراء.' });
      return;
    }
    if (result.kind === 'missing_token_rate') {
      res.status(400).json({
        error: 'يرجى تحديد "قيمة التوكن الواحد" من إعدادات النظام أولاً قبل اعتماد التحويل وإضافة التوكنز.',
      });
      return;
    }

    if (result.kind === 'approved') {
      await recordAuditLog({
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'payment.manual_transfer_approved',
        entityType: 'paymentTopups',
        entityId: id,
        previousValue: String(result.balanceBefore),
        newValue: String(result.balanceAfter),
        reason: note || `اعتماد تحويل ${result.methodLabel} (${result.amount} ${result.currency} ← ${result.tokensAmount} توكن)`,
        metadata: {
          customerId: result.customerId,
          amountEgp: result.amount,
          tokensCredited: result.tokensAmount,
        },
      });
      await recordNotification({
        userId: result.customerId,
        title: `تم شحن ${result.tokensAmount} توكن بنجاح`,
        body: `تمت إضافة ${result.tokensAmount} توكن إلى محفظتك بعد مراجعة تحويل ${result.methodLabel} بمبلغ ${result.amount.toFixed(2)} ${result.currency}. رصيدك الحالي: ${result.balanceAfter} توكن.`,
        type: 'wallet',
      });
      res.json({ topup: result.topup });
      return;
    }

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'payment.manual_transfer_rejected',
      entityType: 'paymentTopups',
      entityId: id,
      reason: result.reason,
      metadata: { customerId: result.customerId, amount: result.amount },
    });
    await recordNotification({
      userId: result.customerId,
      title: 'تم رفض طلب الشحن',
      body: `تعذر اعتماد طلب شحن ${result.amount.toFixed(2)} ${result.currency}. السبب: ${result.reason}`,
      type: 'wallet',
    });
    res.json({ topup: result.topup });
  } catch (err) {
    dbError(res, err, 'تعذر مراجعة طلب الشحن.');
  }
});

app.post('/api/payments/topup/initiate', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;

  try {
    const rawAmount = Number(req.body?.amount);
    if (!Number.isFinite(rawAmount) || rawAmount < 10 || rawAmount > 50000) {
      res.status(400).json({ error: 'يرجى إدخال مبلغ صحيح بين 10 و 50,000 جنيه.' });
      return;
    }

    const method: PaymentMethodType = req.body?.method === 'wallet' ? 'wallet' : 'card';
    const cleanAmount = Math.round(rawAmount * 100) / 100;
    const amountCents = Math.round(cleanAmount * 100);

    const config = getPaymobConfig();
    if (!config.configured) {
      res.status(503).json({
        error: 'بوابة الدفع الإلكتروني قيد التفعيل حالياً. يرجى المحاولة لاحقاً أو التواصل مع إدارة دولابي.',
      });
      return;
    }
    if (method === 'card' && !config.cardEnabled) {
      res.status(503).json({ error: 'الدفع بالبطاقات البنكية غير مفعل حالياً.' });
      return;
    }
    if (method === 'wallet' && !config.walletEnabled) {
      res.status(503).json({ error: 'الدفع بالمحافظ الإلكترونية (فودافون كاش وغيرها) غير مفعل حالياً.' });
      return;
    }

    const settings = await getSettingsRow();
    const currency = (settings.currency || 'EGP').toUpperCase();
    const tokenUnitValue =
      settings.tokenUnitValue && settings.tokenUnitValue > 0 ? settings.tokenUnitValue : null;
    const tokensAmount = tokenUnitValue
      ? Math.round((cleanAmount / tokenUnitValue) * 100) / 100
      : null;

    const now = new Date().toISOString();
    const topupId = makeId('pay');
    const merchantOrderId = `DLB-TOP-${topupId.toUpperCase()}`;

    const [created] = await db
      .insert(paymentTopups)
      .values({
        id: topupId,
        merchantOrderId,
        customerId: actor.uid,
        customerName: actor.fullName,
        customerEmail: actor.email,
        method,
        amountEgp: cleanAmount,
        amountCents,
        currency,
        tokensAmount,
        tokenUnitValueSnapshot: tokenUnitValue,
        status: 'pending',
        provider: 'paymob',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    try {
      const appBaseUrl = resolveAppBaseUrl(req);
      const { intentionId, checkoutUrl } = await createPaymobIntention({
        config,
        topupId,
        merchantOrderId,
        amountCents,
        currency,
        method,
        customer: actor,
        appBaseUrl,
      });

      const [updated] = await db
        .update(paymentTopups)
        .set({ providerIntentionId: intentionId, updatedAt: new Date().toISOString() })
        .where(eq(paymentTopups.id, topupId))
        .returning();

      await recordAuditLog({
        userId: actor.uid,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'payment.topup_initiated',
        entityType: 'paymentTopups',
        entityId: topupId,
        newValue: `${cleanAmount} ${currency} (${method})`,
      });

      res.status(201).json({ topup: updated ?? created, checkoutUrl });
    } catch (gatewayErr) {
      const message =
        gatewayErr instanceof Error ? gatewayErr.message : 'تعذر بدء عملية الدفع الإلكتروني.';
      await db
        .update(paymentTopups)
        .set({
          status: 'failed',
          failureReason: message.slice(0, 240),
          updatedAt: new Date().toISOString(),
        })
        .where(eq(paymentTopups.id, topupId));
      res.status(502).json({ error: message });
    }
  } catch (err) {
    dbError(res, err, 'تعذر بدء عملية شحن المحفظة.');
  }
});

app.get('/api/payments/topups/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const id = String(req.params.id || '').trim();
    const rows = await db
      .select()
      .from(paymentTopups)
      .where(eq(paymentTopups.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) {
      res.status(404).json({ error: 'عملية الشحن غير موجودة.' });
      return;
    }
    const canViewAll = hasPermission(actor.role, 'wallet:view_all', actor.customPermissions);
    if (row.customerId !== actor.uid && !canViewAll) {
      res.status(403).json({ error: 'ليس لديك صلاحية لعرض هذه العملية.' });
      return;
    }
    res.json({ topup: row });
  } catch (err) {
    dbError(res, err, 'تعذر جلب حالة عملية الدفع.');
  }
});

app.post('/api/payments/paymob/webhook', async (req: Request, res: Response) => {
  try {
    const config = getPaymobConfig();
    if (!config.hmacSecret) {
      res.status(503).json({ error: 'Payment webhook secret not configured.' });
      return;
    }

    const body = (req.body ?? {}) as { obj?: Record<string, unknown> };
    const obj = body.obj;
    const providedHmac = String(req.query['hmac'] ?? '');

    if (!verifyPaymobHmac(obj, providedHmac, config.hmacSecret)) {
      res.status(401).json({ error: 'Invalid HMAC signature.' });
      return;
    }

    const orderObj = (obj?.['order'] ?? {}) as Record<string, unknown>;
    const merchantOrderId = String(
      orderObj['merchant_order_id'] ?? obj?.['special_reference'] ?? ''
    ).trim();

    if (!merchantOrderId) {
      res.status(400).json({ error: 'Missing merchant_order_id.' });
      return;
    }

    const paidAmountCents = Number(obj?.['amount_cents']);
    const paidCurrency = String(obj?.['currency'] ?? '').trim().toUpperCase();
    const providerTxId = String(obj?.['id'] ?? '').trim() || null;
    const isSuccess =
      obj?.['success'] === true &&
      obj?.['pending'] === false &&
      obj?.['is_voided'] !== true &&
      obj?.['is_refunded'] !== true;
    const isPending = obj?.['pending'] === true;
    const dataObj = (obj?.['data'] ?? {}) as Record<string, unknown>;
    const rawReason = String(dataObj['message'] ?? obj?.['error_occured'] ?? '').slice(0, 200);

    const outcome = await db.transaction(async (tx) => {
      const lockedRows = await tx.execute(
        sql`SELECT * FROM payment_topups WHERE merchant_order_id = ${merchantOrderId} FOR UPDATE`
      );
      const row = lockedRows.rows[0] as
        | {
            id: string;
            merchant_order_id: string;
            customer_id: string;
            customer_name: string;
            customer_email: string;
            amount_egp: number;
            amount_cents: number;
            currency: string;
            tokens_amount: number | null;
            status: string;
          }
        | undefined;

      if (!row) {
        return { kind: 'not_found' as const };
      }

      if (paidAmountCents !== Number(row.amount_cents) || paidCurrency !== row.currency.toUpperCase()) {
        return {
          kind: 'mismatch' as const,
          topupId: row.id,
          expected: `${row.amount_cents} ${row.currency}`,
          received: `${paidAmountCents} ${paidCurrency}`,
        };
      }

      if (row.status === 'paid') {
        return { kind: 'already_paid' as const, topupId: row.id };
      }

      const now = new Date().toISOString();
      if (isSuccess) {
        const cleanAmount = Math.round(Number(row.amount_egp) * 100) / 100;
        await tx
          .insert(walletAccounts)
          .values({
            id: row.customer_id,
            customerId: row.customer_id,
            customerName: row.customer_name,
            customerEmail: row.customer_email,
            balance: 0,
            totalCredits: 0,
            totalDebits: 0,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();

        const lockedWallet = await tx.execute(
          sql`SELECT * FROM wallet_accounts WHERE customer_id = ${row.customer_id} FOR UPDATE`
        );
        const walletRow = lockedWallet.rows[0] as {
          balance: number;
          total_credits: number;
          customer_name: string;
        };

        const balanceBefore = Math.round(Number(walletRow.balance) * 100) / 100;
        const balanceAfter = Math.round((balanceBefore + cleanAmount) * 100) / 100;
        const walletTxId = makeId('wtx');
        const tokenLabel =
          row.tokens_amount && row.tokens_amount > 0
            ? ` (${row.tokens_amount} توكن)`
            : '';

        await tx
          .update(walletAccounts)
          .set({
            balance: balanceAfter,
            totalCredits: Math.round((Number(walletRow.total_credits) + cleanAmount) * 100) / 100,
            updatedAt: now,
          })
          .where(eq(walletAccounts.customerId, row.customer_id));

        await tx
          .insert(walletTransactions)
          .values({
            id: walletTxId,
            customerId: row.customer_id,
            customerName: walletRow.customer_name || row.customer_name,
            orderId: null,
            orderNumber: null,
            type: 'credit',
            amount: cleanAmount,
            balanceBefore,
            balanceAfter,
            description: `شحن تلقائي عبر بوابة الدفع الإلكتروني${tokenLabel}`,
            reason: `عملية دفع مؤكدة مرجع ${row.merchant_order_id}`,
            referenceKey: `paymob-${row.id}`,
            referenceTransactionId: providerTxId,
            createdBy: 'paymob_gateway',
            createdByName: 'بوابة الدفع الإلكتروني',
            createdAt: now,
          })
          .onConflictDoNothing();

        await tx
          .update(paymentTopups)
          .set({
            status: 'paid',
            providerTransactionId: providerTxId,
            walletTransactionId: walletTxId,
            paidAt: now,
            updatedAt: now,
          })
          .where(eq(paymentTopups.id, row.id));

        return {
          kind: 'credited' as const,
          topupId: row.id,
          customerId: row.customer_id,
          customerName: row.customer_name,
          amount: cleanAmount,
          currency: row.currency,
          tokensAmount: row.tokens_amount,
          balanceBefore,
          balanceAfter,
          merchantOrderId: row.merchant_order_id,
          providerTxId,
        };
      }

      if (!isPending) {
        await tx
          .update(paymentTopups)
          .set({
            status: 'failed',
            providerTransactionId: providerTxId,
            failureReason: rawReason || 'تم رفض أو إلغاء عملية الدفع من مزود الخدمة.',
            updatedAt: now,
          })
          .where(eq(paymentTopups.id, row.id));
        return { kind: 'failed' as const, topupId: row.id };
      }

      return { kind: 'pending' as const, topupId: row.id };
    });

    if (outcome.kind === 'not_found') {
      res.status(404).json({ error: 'Top-up record not found.' });
      return;
    }

    if (outcome.kind === 'mismatch') {
      await recordAuditLog({
        userId: 'paymob_gateway',
        userName: 'بوابة الدفع الإلكتروني',
        userRole: 'super_admin',
        action: 'payment.amount_mismatch',
        entityType: 'paymentTopups',
        entityId: outcome.topupId,
        previousValue: outcome.expected,
        newValue: outcome.received,
      });
      res.status(400).json({ error: 'Amount or currency mismatch.' });
      return;
    }

    if (outcome.kind === 'credited') {
      const tokenNote =
        outcome.tokensAmount && outcome.tokensAmount > 0
          ? ` (${outcome.tokensAmount} توكن)`
          : '';
      await recordAuditLog({
        userId: 'paymob_gateway',
        userName: 'بوابة الدفع الإلكتروني',
        userRole: 'super_admin',
        action: 'wallet.auto_topup_paid',
        entityType: 'paymentTopups',
        entityId: outcome.topupId,
        previousValue: String(outcome.balanceBefore),
        newValue: String(outcome.balanceAfter),
        reason: `شحن تلقائي مؤكد مرجع ${outcome.merchantOrderId}`,
        metadata: {
          customerId: outcome.customerId,
          amount: outcome.amount,
          providerTxId: outcome.providerTxId,
        },
      });
      await recordNotification({
        userId: outcome.customerId,
        title: 'تم شحن محفظتك بنجاح',
        body: `تمت إضافة ${outcome.amount.toFixed(2)} ${outcome.currency}${tokenNote} تلقائياً إلى محفظتك. رصيدك الحالي: ${outcome.balanceAfter.toFixed(2)} ${outcome.currency}.`,
        type: 'wallet',
      });
    }

    res.json({ ok: true, status: outcome.kind });
  } catch (err) {
    console.error('Paymob webhook error:', err);
    res.status(500).json({ error: 'Webhook processing failed.' });
  }
});

// ==================== SETTINGS & CATALOG ====================

app.post('/api/settings/initialize', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'settings:manage');
  if (!actor) return;
  try {
    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
      await tx
        .insert(systemSettings)
        .values({
          id: 'global',
          ...DEFAULT_SERVER_SETTINGS,
          updatedAt: now,
          updatedBy: actor.uid,
        })
        .onConflictDoNothing();

      for (const item of SUGGESTED_ITEMS) {
        const id = item.nameEn.toLowerCase().replace(/[^a-z0-9]/g, '_');
        await tx
          .insert(clothingItems)
          .values({
            id,
            nameAr: item.nameAr,
            nameEn: item.nameEn,
            category: item.category,
            description: '',
            imageUrl: '',
            regularPrice: null,
            expressSurchargeItem: null,
            active: true,
            displayOrder: item.displayOrder,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'system.catalog_initialized',
      entityType: 'systemSettings',
      entityId: 'global',
      reason: 'تهيئة الإعدادات الأساسية والكتالوج بدون أسعار مفترضة',
    });

    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر تهيئة الإعدادات.');
  }
});

app.patch('/api/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'settings:manage');
  if (!actor) return;
  try {
    const now = new Date().toISOString();
    const current = await getSettingsRow();
    const incoming = req.body as Partial<SystemSettings>;
    const rawInstapayLink =
      incoming.instapayLink !== undefined
        ? String(incoming.instapayLink).trim()
        : String(current.instapayLink ?? '').trim();
    if (rawInstapayLink && !rawInstapayLink.startsWith('https://')) {
      res.status(400).json({ error: 'رابط إنستا باي يجب أن يبدأ بـ https://' });
      return;
    }

    const merged: SystemSettings = {
      ...current,
      ...incoming,
      vodafoneCashNumber:
        incoming.vodafoneCashNumber !== undefined
          ? String(incoming.vodafoneCashNumber).trim().slice(0, 32)
          : String(current.vodafoneCashNumber ?? ''),
      instapayHandle:
        incoming.instapayHandle !== undefined
          ? String(incoming.instapayHandle).trim().slice(0, 120)
          : String(current.instapayHandle ?? ''),
      instapayLink: rawInstapayLink.slice(0, 300),
      transferInstructions:
        incoming.transferInstructions !== undefined
          ? String(incoming.transferInstructions).trim().slice(0, 500)
          : String(current.transferInstructions ?? ''),
      minOrderPieces: Math.max(3, Number(incoming.minOrderPieces ?? current.minOrderPieces) || 3),
      otpValidityMinutes: Math.max(5, Number(incoming.otpValidityMinutes ?? current.otpValidityMinutes) || 30),
      otpMaxAttempts: Math.max(1, Number(incoming.otpMaxAttempts ?? current.otpMaxAttempts) || 5),
      updatedAt: now,
      updatedBy: actor.uid,
    };

    await db
      .insert(systemSettings)
      .values({ id: 'global', ...merged })
      .onConflictDoUpdate({
        target: systemSettings.id,
        set: merged,
      });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'settings.updated',
      entityType: 'systemSettings',
      entityId: 'global',
      newValue: JSON.stringify(incoming).slice(0, 260),
    });

    res.json({ settings: merged });
  } catch (err) {
    dbError(res, err, 'تعذر حفظ الإعدادات.');
  }
});

app.post('/api/catalog', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'catalog:manage');
  if (!actor) return;
  try {
    const existingId = typeof req.body?.existingId === 'string' ? req.body.existingId : undefined;
    const item = req.body?.item;
    const id = existingId || makeId('itm');
    const now = new Date().toISOString();

    await db
      .insert(clothingItems)
      .values({
        id,
        nameAr: String(item.nameAr || '').trim(),
        nameEn: String(item.nameEn || '').trim(),
        category: String(item.category || '').trim(),
        description: String(item.description || '').trim(),
        imageUrl: String(item.imageUrl || ''),
        regularPrice: item.regularPrice === '' || item.regularPrice === null ? null : Number(item.regularPrice),
        expressSurchargeItem:
          item.expressSurchargeItem === '' || item.expressSurchargeItem === null || item.expressSurchargeItem === undefined
            ? null
            : Number(item.expressSurchargeItem),
        active: Boolean(item.active),
        displayOrder: Number(item.displayOrder) || 0,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: clothingItems.id,
        set: {
          nameAr: String(item.nameAr || '').trim(),
          nameEn: String(item.nameEn || '').trim(),
          category: String(item.category || '').trim(),
          description: String(item.description || '').trim(),
          imageUrl: String(item.imageUrl || ''),
          regularPrice: item.regularPrice === '' || item.regularPrice === null ? null : Number(item.regularPrice),
          expressSurchargeItem:
            item.expressSurchargeItem === '' || item.expressSurchargeItem === null || item.expressSurchargeItem === undefined
              ? null
              : Number(item.expressSurchargeItem),
          active: Boolean(item.active),
          displayOrder: Number(item.displayOrder) || 0,
          updatedAt: now,
        },
      });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: existingId ? 'catalog.item_updated' : 'catalog.item_created',
      entityType: 'clothingItems',
      entityId: id,
      newValue: `${item.nameAr} (${item.regularPrice ?? 'غير محدد'})`,
    });

    res.json({ id });
  } catch (err) {
    dbError(res, err, 'تعذر حفظ الصنف.');
  }
});

app.post('/api/pricing-versions', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'pricing:manage');
  if (!actor) return;
  try {
    const versionCode = String(req.body?.versionCode || '').trim();
    const expressFee =
      req.body?.expressFee === null || req.body?.expressFee === '' || req.body?.expressFee === undefined
        ? null
        : Number(req.body.expressFee);
    const notes = String(req.body?.notes || '').trim();
    const effectiveFrom = String(req.body?.effectiveFrom || new Date().toISOString().slice(0, 10));
    const now = new Date().toISOString();
    const id = makeId('prv');

    await db.transaction(async (tx) => {
      await tx.insert(pricingVersions).values({
        id,
        versionCode,
        expressFee,
        notes,
        effectiveFrom,
        createdBy: actor.uid,
        createdByName: actor.fullName,
        createdAt: now,
      });

      const current = await getSettingsRow();
      await tx
        .insert(systemSettings)
        .values({
          id: 'global',
          ...current,
          activePricingVersion: versionCode,
          expressFee,
          updatedAt: now,
          updatedBy: actor.uid,
        })
        .onConflictDoUpdate({
          target: systemSettings.id,
          set: {
            activePricingVersion: versionCode,
            expressFee,
            updatedAt: now,
            updatedBy: actor.uid,
          },
        });
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'pricing.version_created',
      entityType: 'pricingVersions',
      entityId: id,
      newValue: `${versionCode} | expressFee=${expressFee ?? 'null'}`,
      reason: notes,
    });

    res.json({ id });
  } catch (err) {
    dbError(res, err, 'تعذر حفظ إصدار التسعير.');
  }
});

// ==================== AREAS & ROUTES ====================

app.post('/api/areas', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  if (
    !hasPermission(actor.role, 'routes:manage', actor.customPermissions) &&
    !hasPermission(actor.role, 'areas:manage', actor.customPermissions)
  ) {
    res.status(403).json({ error: 'ليس لديك صلاحية إدارة المناطق.' });
    return;
  }
  try {
    const existingId = typeof req.body?.existingId === 'string' ? req.body.existingId : undefined;
    const area = req.body?.area;
    const id = existingId || makeId('ara');
    const now = new Date().toISOString();

    const sanitizedRepIds: string[] = Array.isArray(area.assignedRepIds)
      ? Array.from(
          new Set<string>(
            area.assignedRepIds
              .map((v: unknown) => (typeof v === 'string' ? v.trim() : ''))
              .filter((v: string): v is string => v.length > 0)
          )
        )
      : [];

    await db
      .insert(serviceAreas)
      .values({
        id,
        governorate: String(area.governorate || '').trim(),
        city: String(area.city || '').trim(),
        district: String(area.district || '').trim(),
        areaName: String(area.areaName || '').trim(),
        active: Boolean(area.active),
        areaFee: area.areaFee === null || area.areaFee === '' || area.areaFee === undefined ? null : Number(area.areaFee),
        assignedRepIds: sanitizedRepIds,
        notes: String(area.notes || '').trim(),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: serviceAreas.id,
        set: {
          governorate: String(area.governorate || '').trim(),
          city: String(area.city || '').trim(),
          district: String(area.district || '').trim(),
          areaName: String(area.areaName || '').trim(),
          active: Boolean(area.active),
          areaFee: area.areaFee === null || area.areaFee === '' || area.areaFee === undefined ? null : Number(area.areaFee),
          assignedRepIds: sanitizedRepIds,
          notes: String(area.notes || '').trim(),
          updatedAt: now,
        },
      });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'area.saved',
      entityType: 'serviceAreas',
      entityId: id,
      newValue: `${area.governorate} - ${area.city} - ${area.areaName}`,
    });

    res.json({ id });
  } catch (err) {
    dbError(res, err, 'تعذر حفظ المنطقة.');
  }
});

app.post('/api/routes', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'routes:manage');
  if (!actor) return;
  try {
    const existingId = typeof req.body?.existingId === 'string' ? req.body.existingId : undefined;
    const route = req.body?.route;
    const id = existingId || makeId('rte');
    const now = new Date().toISOString();

    await db
      .insert(deliveryRoutes)
      .values({
        id,
        name: String(route.name || '').trim(),
        routeType: route.routeType === 'delivery' ? 'delivery' : 'pickup',
        areaId: String(route.areaId || ''),
        areaName: String(route.areaName || ''),
        repId: String(route.repId || ''),
        repName: String(route.repName || ''),
        orderIds: Array.isArray(route.orderIds) ? route.orderIds : [],
        completedOrderIds: Array.isArray(route.completedOrderIds) ? route.completedOrderIds : [],
        status: String(route.status || 'planned'),
        notes: String(route.notes || '').trim(),
        createdBy: actor.uid,
        createdAt: now,
        updatedAt: now,
        closedAt: route.closedAt ?? null,
      })
      .onConflictDoUpdate({
        target: deliveryRoutes.id,
        set: {
          name: String(route.name || '').trim(),
          routeType: route.routeType === 'delivery' ? 'delivery' : 'pickup',
          areaId: String(route.areaId || ''),
          areaName: String(route.areaName || ''),
          repId: String(route.repId || ''),
          repName: String(route.repName || ''),
          orderIds: Array.isArray(route.orderIds) ? route.orderIds : [],
          completedOrderIds: Array.isArray(route.completedOrderIds) ? route.completedOrderIds : [],
          status: String(route.status || 'planned'),
          notes: String(route.notes || '').trim(),
          updatedAt: now,
          closedAt: route.closedAt ?? null,
        },
      });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'route.saved',
      entityType: 'deliveryRoutes',
      entityId: id,
      newValue: String(route.name || ''),
    });

    res.json({ id });
  } catch (err) {
    dbError(res, err, 'تعذر حفظ خط السير.');
  }
});

// ==================== COMPLAINTS ====================

app.post('/api/complaints', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const now = new Date().toISOString();
    const id = makeId('tkt');
    const ticketNumber = `TKT-${Date.now().toString().slice(-6)}`;
    await db.insert(complaints).values({
      id,
      ticketNumber,
      customerId: actor.uid,
      customerName: actor.fullName,
      customerPhone: actor.phone,
      orderId: req.body?.orderId ? String(req.body.orderId) : null,
      orderNumber: req.body?.orderNumber ? String(req.body.orderNumber) : null,
      category: String(req.body?.category || 'other') as TicketCategory,
      subject: String(req.body?.subject || '').trim(),
      description: String(req.body?.description || '').trim(),
      attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : [],
      priority: String(req.body?.priority || 'medium') as TicketPriority,
      status: 'new',
      assignedTo: null,
      assignedName: null,
      escalated: false,
      createdAt: now,
      updatedAt: now,
    });

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'complaint.created',
      entityType: 'complaints',
      entityId: id,
      newValue: ticketNumber,
    });

    res.json({ id });
  } catch (err) {
    dbError(res, err, 'تعذر إنشاء التذكرة.');
  }
});

app.patch('/api/complaints/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'complaints:manage');
  if (!actor) return;
  try {
    const ticketId = String(req.params['id']);
    const updates = req.body as Partial<{
      status: TicketStatus;
      priority: TicketPriority;
      assignedTo: string | null;
      assignedName: string | null;
      escalated: boolean;
      resolvedAt: string | null;
    }>;

    await db
      .update(complaints)
      .set({
        ...(updates.status ? { status: updates.status } : {}),
        ...(updates.priority ? { priority: updates.priority } : {}),
        ...(updates.assignedTo !== undefined ? { assignedTo: updates.assignedTo } : {}),
        ...(updates.assignedName !== undefined ? { assignedName: updates.assignedName } : {}),
        ...(updates.escalated !== undefined ? { escalated: updates.escalated } : {}),
        ...(updates.resolvedAt !== undefined ? { resolvedAt: updates.resolvedAt } : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(complaints.id, ticketId));

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'complaint.updated',
      entityType: 'complaints',
      entityId: ticketId,
      newValue: updates.status ?? updates.priority ?? 'updated',
    });

    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر تحديث التذكرة.');
  }
});

app.get('/api/complaints/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const ticketId = String(req.params['id']);
    const canManage = hasPermission(actor.role, 'complaints:manage', actor.customPermissions);
    const [ticket] = await db.select().from(complaints).where(eq(complaints.id, ticketId)).limit(1);
    if (!ticket) {
      res.status(404).json({ error: 'التذكرة غير موجودة.' });
      return;
    }
    if (!canManage && ticket.customerId !== actor.uid) {
      res.status(403).json({ error: 'غير مصرح.' });
      return;
    }
    const rows = await db
      .select()
      .from(complaintMessages)
      .where(eq(complaintMessages.ticketId, ticketId));
    const filtered = rows
      .filter((m) => canManage || !m.isInternal)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    res.json({ messages: filtered });
  } catch (err) {
    dbError(res, err, 'تعذر تحميل رسائل التذكرة.');
  }
});

app.post('/api/complaints/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const ticketId = String(req.params['id']);
    const canManage = hasPermission(actor.role, 'complaints:manage', actor.customPermissions);
    const [ticket] = await db.select().from(complaints).where(eq(complaints.id, ticketId)).limit(1);
    if (!ticket) {
      res.status(404).json({ error: 'التذكرة غير موجودة.' });
      return;
    }
    if (!canManage && ticket.customerId !== actor.uid) {
      res.status(403).json({ error: 'غير مصرح.' });
      return;
    }
    const now = new Date().toISOString();
    await db.insert(complaintMessages).values({
      id: makeId('msg'),
      ticketId,
      senderId: actor.uid,
      senderName: actor.fullName,
      senderRole: actor.role,
      body: String(req.body?.body || '').trim(),
      isInternal: canManage ? Boolean(req.body?.isInternal) : false,
      createdAt: now,
    });
    await db.update(complaints).set({ updatedAt: now }).where(eq(complaints.id, ticketId));
    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر إرسال الرد.');
  }
});

// ==================== NOTIFICATIONS & LIVE PULSE ====================

app.get('/api/notifications/pulse', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const [latestNotif] = await db
      .select({
        id: notifications.id,
        title: notifications.title,
        body: notifications.body,
        type: notifications.type,
        orderId: notifications.orderId,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(eq(notifications.userId, actor.uid))
      .orderBy(desc(notifications.createdAt))
      .limit(1);

    const unreadRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, actor.uid), eq(notifications.read, false)));

    let pendingTopupsCount = 0;
    if (hasPermission(actor.role, 'wallet:view_all', actor.customPermissions)) {
      const topRes = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(paymentTopups)
        .where(eq(paymentTopups.status, 'pending'));
      pendingTopupsCount = topRes[0]?.count ?? 0;
    }

    res.json({
      unreadCount: unreadRes[0]?.count ?? 0,
      latest: latestNotif ?? null,
      pendingTopupsCount,
    });
  } catch (err) {
    dbError(res, err, 'تعذر التحقق من الإشعارات.');
  }
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    await db
      .update(notifications)
      .set({ read: true })
      .where(and(eq(notifications.userId, actor.uid), eq(notifications.read, false)));
    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر تحديث الإشعارات.');
  }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const id = String(req.params['id']);
    await db
      .update(notifications)
      .set({ read: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, actor.uid)));
    res.json({ ok: true });
  } catch (err) {
    dbError(res, err, 'تعذر تحديث الإشعار.');
  }
});

// ==================== BACKGROUND WEB PUSH (VAPID) ====================

app.get('/api/push/vapid-public-key', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const publicKey = await getPublicVapidKey();
    res.json({ configured: true, publicKey });
  } catch (err) {
    dbError(res, err, 'تعذر تحميل مفتاح إشعارات الخلفية.');
  }
});

app.get('/api/push/status', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const configured = await isPushConfigured();
    const webDeviceCount = await countPushSubscriptionsForUser(actor.uid);
    const fcmDeviceCount = await countFcmTokensForUser(actor.uid);
    const deviceCount = webDeviceCount + fcmDeviceCount;
    res.json({
      configured,
      deviceCount,
      webDeviceCount,
      fcmDeviceCount,
      active: deviceCount > 0,
    });
  } catch (err) {
    dbError(res, err, 'تعذر التحقق من حالة إشعارات الخلفية.');
  }
});

app.post('/api/push/subscribe', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const rawSub = req.body?.subscription as
      | { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
      | undefined;
    const endpoint = validatePushEndpoint(String(rawSub?.endpoint ?? ''));
    const p256dh = typeof rawSub?.keys?.p256dh === 'string' ? rawSub.keys.p256dh.trim() : '';
    const authKey = typeof rawSub?.keys?.auth === 'string' ? rawSub.keys.auth.trim() : '';

    if (!endpoint) {
      res.status(400).json({ error: 'رابط إشعارات المتصفح غير صالح أو غير مدعوم.' });
      return;
    }
    if (!p256dh || p256dh.length < 20 || p256dh.length > 300 || !authKey || authKey.length < 10 || authKey.length > 200) {
      res.status(400).json({ error: 'مفاتيح اشتراك الإشعارات غير مكتملة.' });
      return;
    }

    await ensureVapidConfigured();
    const id = subscriptionIdFromEndpoint(endpoint);
    const now = new Date().toISOString();
    const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 300);

    // Rebind endpoint exclusively to current authenticated user (handles account switches safely)
    await db
      .insert(pushSubscriptions)
      .values({
        id,
        userId: actor.uid,
        endpoint,
        p256dh,
        auth: authKey,
        userAgent,
        createdAt: now,
        updatedAt: now,
        lastSuccessAt: null,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.id,
        set: {
          userId: actor.uid,
          endpoint,
          p256dh,
          auth: authKey,
          userAgent,
          updatedAt: now,
        },
      });

    const deviceCount = await countPushSubscriptionsForUser(actor.uid);
    res.json({ ok: true, deviceCount });
  } catch (err) {
    dbError(res, err, 'تعذر تفعيل إشعارات الخلفية لهذا الجهاز.');
  }
});

app.post('/api/push/unsubscribe', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const rawEndpoint = String(req.body?.endpoint ?? '').trim();
    if (!rawEndpoint) {
      res.status(400).json({ error: 'رابط الاشتراك مطلوب لإلغاء التفعيل.' });
      return;
    }
    const id = subscriptionIdFromEndpoint(rawEndpoint);
    await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, actor.uid)));
    const deviceCount = await countPushSubscriptionsForUser(actor.uid);
    res.json({ ok: true, deviceCount });
  } catch (err) {
    dbError(res, err, 'تعذر إيقاف إشعارات الخلفية لهذا الجهاز.');
  }
});

app.post('/api/push/fcm-register', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const token = normalizeFcmToken(req.body?.token);
    if (!token) {
      res.status(400).json({ error: 'رمز جهاز FCM غير صالح.' });
      return;
    }
    const rawPlatform = String(req.body?.platform ?? 'android').trim().toLowerCase();
    const platform = rawPlatform === 'ios' ? 'ios' : 'android';
    const id = fcmTokenId(token);
    const now = new Date().toISOString();

    await db
      .insert(fcmTokens)
      .values({
        id,
        userId: actor.uid,
        token,
        platform,
        createdAt: now,
        updatedAt: now,
        lastSuccessAt: null,
      })
      .onConflictDoUpdate({
        target: fcmTokens.id,
        set: {
          userId: actor.uid,
          token,
          platform,
          updatedAt: now,
        },
      });

    const fcmDeviceCount = await countFcmTokensForUser(actor.uid);
    res.json({ ok: true, fcmDeviceCount });
  } catch (err) {
    dbError(res, err, 'تعذر تسجيل جهاز الأندرويد للإشعارات.');
  }
});

app.post('/api/push/fcm-unregister', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const token = normalizeFcmToken(req.body?.token);
    if (!token) {
      res.status(400).json({ error: 'رمز جهاز FCM غير صالح.' });
      return;
    }
    const id = fcmTokenId(token);
    await db
      .delete(fcmTokens)
      .where(and(eq(fcmTokens.id, id), eq(fcmTokens.userId, actor.uid)));
    const fcmDeviceCount = await countFcmTokensForUser(actor.uid);
    res.json({ ok: true, fcmDeviceCount });
  } catch (err) {
    dbError(res, err, 'تعذر إلغاء تسجيل جهاز الأندرويد من الإشعارات.');
  }
});

app.post('/api/push/test', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  try {
    const rlKey = `push-test:${actor.uid}`;
    if (!checkRateLimit(rlKey, 5, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'تم إرسال عدة تجارب مؤخراً. انتظر دقيقة وجرّب مرة أخرى.' });
      return;
    }
    const testPayload = {
      title: 'تجربة إشعارات الخلفية — دولابي',
      body: 'إشعارات الخلفية شغالة بنجاح! ستصلك الطلبات والتحويلات الجديدة حتى لو التطبيق مقفول.',
      type: 'system',
    };
    const [webResult, fcmResult] = await Promise.all([
      sendPushToUser(actor.uid, {
        ...testPayload,
        url: '/',
        tag: `dolaby-test-${Date.now()}`,
      }),
      sendFcmToUser(actor.uid, testPayload),
    ]);
    const sent = webResult.sent + fcmResult.sent;
    const failed = webResult.failed + fcmResult.failed;
    const removed = webResult.removed + fcmResult.removed;
    if (sent === 0) {
      res.status(400).json({
        error:
          'لا يوجد جهاز مفعّل لاستقبال إشعارات الخلفية حالياً. اضغط «تفعيل الإشعارات والصوت» أولاً.',
        sent,
        failed,
        removed,
      });
      return;
    }
    res.json({ ok: true, sent, failed, removed });
  } catch (err) {
    dbError(res, err, 'تعذر إرسال الإشعار التجريبي.');
  }
});

// ==================== PROMO VIDEO STUDIO (ARABIC TTS & MP4) ====================

app.post('/api/promo/voiceover', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'settings:manage');
  if (!actor) return;
  try {
    const rlKey = `promo-tts:${actor.uid}`;
    if (!checkRateLimit(rlKey, 30, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'تم توليد عدة مقاطع صوتية مؤخراً. انتظر دقيقة وأعد المحاولة.' });
      return;
    }

    const text = String(req.body?.text ?? '').trim();
    if (!text || text.length < 2) {
      res.status(400).json({ error: 'يرجى كتابة نص التعليق الصوتي للمشهد.' });
      return;
    }
    if (text.length > 700) {
      res.status(400).json({ error: 'نص المشهد طويل جداً (الحد الأقصى 700 حرف لكل مشهد).' });
      return;
    }

    const requestedVoice = String(req.body?.voice ?? 'Charon').trim();
    const voice: PromoVoiceName = (ALLOWED_TTS_VOICES as readonly string[]).includes(requestedVoice)
      ? (requestedVoice as PromoVoiceName)
      : 'Charon';

    const styleKey =
      String(req.body?.styleKey ?? 'egyptian_marketing').trim() === 'modern_standard'
        ? 'modern_standard'
        : 'egyptian_marketing';

    const result = await generatePromoVoiceover({ text, voice, styleKey });
    res.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذر توليد الصوت العربي حالياً.';
    console.error('Promo voiceover error:', msg);
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({ error: 'تم الوصول للحد المؤقت لخدمة الصوت. انتظر قليلاً وأعد المحاولة.' });
      return;
    }
    if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
      res.status(502).json({ error: 'يرجى مراجعة مفتاح خدمة Gemini في الإعدادات (Settings > Secrets).' });
      return;
    }
    res.status(502).json({ error: msg });
  }
});

app.post(
  '/api/promo/convert-mp4',
  requireAuth,
  express.raw({
    type: (req) => {
      const ct = String(req.headers['content-type'] ?? '').toLowerCase();
      return ct.startsWith('video/webm') || ct.startsWith('application/octet-stream');
    },
    limit: '60mb',
  }),
  async (req: AuthRequest, res: Response) => {
    const actor = requirePermission(req, res, 'settings:manage');
    if (!actor) return;
    try {
      const rlKey = `promo-mp4:${actor.uid}`;
      if (!checkRateLimit(rlKey, 10, 10 * 60 * 1000)) {
        res.status(429).json({ error: 'تم تصدير عدة فيديوهات مؤخراً. انتظر قليلاً.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length < 100) {
        res.status(400).json({ error: 'بيانات الفيديو غير مكتملة.' });
        return;
      }
      const mp4Buffer = await convertWebmToMp4(req.body);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', 'attachment; filename="dolaby-promo.mp4"');
      res.setHeader('Content-Length', String(mp4Buffer.length));
      res.send(mp4Buffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحويل الفيديو إلى MP4.';
      res.status(500).json({ error: msg });
    }
  }
);

// ==================== ARCHIVE SEARCH, HEALTH CHECK & BACKUP ====================

app.get('/api/orders/search', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'orders:view_all');
  if (!actor) return;
  try {
    const q = String(req.query['q'] ?? '').trim();
    const limit = Math.min(200, Math.max(10, Number(req.query['limit'] ?? 100)));
    if (!q) {
      const rows = await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(limit);
      res.json({ orders: rows.map(stripOrderSecrets) });
      return;
    }
    const pattern = `%${q}%`;
    const rows = await db
      .select()
      .from(orders)
      .where(
        or(
          ilike(orders.orderNumber, pattern),
          ilike(orders.customerName, pattern),
          ilike(orders.customerPhone, pattern),
          ilike(orders.flyerCode, pattern),
          ilike(orders.areaName, pattern)
        )
      )
      .orderBy(desc(orders.createdAt))
      .limit(limit);
    res.json({ orders: rows.map(stripOrderSecrets) });
  } catch (err) {
    dbError(res, err, 'تعذر البحث في أرشيف الطلبات.');
  }
});

app.get('/api/admin/health-check', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requirePermission(req, res, 'settings:manage');
  if (!actor) return;
  try {
    const [
      settings,
      usersCount,
      customersCount,
      couriersCount,
      ordersCount,
      flyersAvailCount,
      pendingTopups,
      negWallets,
      activeAreas,
      unpricedItems,
      orphanedReserved,
    ] = await Promise.all([
      getSettingsRow(),
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db.select({ count: sql<number>`count(*)::int` }).from(users).where(eq(users.role, 'customer')),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(and(eq(users.role, 'delivery_rep'), eq(users.status, 'active'))),
      db.select({ count: sql<number>`count(*)::int` }).from(orders),
      db.select({ count: sql<number>`count(*)::int` }).from(flyers).where(eq(flyers.status, 'available')),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(paymentTopups)
        .where(eq(paymentTopups.status, 'pending')),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(walletAccounts)
        .where(sql`${walletAccounts.balance} < 0`),
      db.select().from(serviceAreas).where(eq(serviceAreas.active, true)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(clothingItems)
        .where(and(eq(clothingItems.active, true), sql`${clothingItems.regularPrice} IS NULL`)),
      db.execute(
        sql`SELECT count(*)::int AS cnt FROM flyers f WHERE f.status = 'reserved' AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = f.order_id AND o.status NOT IN ('cancelled', 'delivered'))`
      ),
    ]);

    const areasWithoutCouriers = activeAreas.filter(
      (a) => !Array.isArray(a.assignedRepIds) || a.assignedRepIds.length === 0
    ).length;

    const orphanedReservedCount = Number((orphanedReserved.rows[0] as { cnt?: number })?.cnt ?? 0);
    const webPushDevicesCount = await countAllPushSubscriptions();
    const fcmDevicesCount = await countAllFcmTokens();
    const pushDevicesCount = webPushDevicesCount + fcmDevicesCount;

    const warnings: string[] = [];
    if (!settings.tokenUnitValue || settings.tokenUnitValue <= 0) {
      warnings.push('قيمة التوكن الواحد غير محددة بعد في الإعدادات.');
    }
    if ((unpricedItems[0]?.count ?? 0) > 0) {
      warnings.push(`يوجد ${unpricedItems[0]?.count} صنف نشط في الكتالوج بدون سعر توكن.`);
    }
    if (!settings.vodafoneCashNumber?.trim() && !settings.instapayHandle?.trim()) {
      warnings.push('لم تتم إضافة رقم فودافون كاش أو حساب إنستا باي لاستلام الشحن.');
    }
    if (activeAreas.length === 0) {
      warnings.push('لم تتم إضافة أي مناطق خدمة نشطة بعد.');
    } else if (areasWithoutCouriers > 0) {
      warnings.push(`يوجد ${areasWithoutCouriers} منطقة نشطة بدون مناديب معينين.`);
    }
    if ((couriersCount[0]?.count ?? 0) === 0) {
      warnings.push('لا يوجد مناديب توصيل نشطون في النظام.');
    }
    if ((negWallets[0]?.count ?? 0) > 0) {
      warnings.push(`تحذير مالي: يوجد ${negWallets[0]?.count} محفظة برصيد سالب!`);
    }
    if (orphanedReservedCount > 0) {
      warnings.push(`يوجد ${orphanedReservedCount} فلاير محجوز لطلب منتهي أو ملغى.`);
    }

    res.json({
      ok: warnings.length === 0,
      warnings,
      stats: {
        usersTotal: usersCount[0]?.count ?? 0,
        customersCount: customersCount[0]?.count ?? 0,
        couriersCount: couriersCount[0]?.count ?? 0,
        ordersTotal: ordersCount[0]?.count ?? 0,
        availableFlyers: flyersAvailCount[0]?.count ?? 0,
        pendingTopups: pendingTopups[0]?.count ?? 0,
        activeAreas: activeAreas.length,
        negativeWallets: negWallets[0]?.count ?? 0,
        orphanedReservedFlyers: orphanedReservedCount,
        pushDevicesCount,
      },
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    dbError(res, err, 'تعذر فحص سلامة النظام.');
  }
});

app.get('/api/admin/export-backup', requireAuth, async (req: AuthRequest, res: Response) => {
  const actor = requireDbUser(req, res);
  if (!actor) return;
  if (actor.role !== 'super_admin') {
    res.status(403).json({ error: 'تصدير النسخة الاحتياطية متاح للمدير العام فقط.' });
    return;
  }
  try {
    const [
      settings,
      userRows,
      catalogRows,
      areaRows,
      routeRows,
      orderRows,
      batchRows,
      flyerRows,
      walletRows,
      walletTxRows,
      topupRows,
      ticketRows,
      auditRows,
    ] = await Promise.all([
      getSettingsRow(),
      db.select().from(users),
      db.select().from(clothingItems),
      db.select().from(serviceAreas),
      db.select().from(deliveryRoutes),
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(flyerBatches),
      db.select().from(flyers),
      db.select().from(walletAccounts),
      db.select().from(walletTransactions).orderBy(desc(walletTransactions.createdAt)),
      db.select({
        id: paymentTopups.id,
        merchantOrderId: paymentTopups.merchantOrderId,
        customerId: paymentTopups.customerId,
        customerName: paymentTopups.customerName,
        method: paymentTopups.method,
        amountEgp: paymentTopups.amountEgp,
        tokensAmount: paymentTopups.tokensAmount,
        status: paymentTopups.status,
        transferReference: paymentTopups.transferReference,
        senderIdentifier: paymentTopups.senderIdentifier,
        createdAt: paymentTopups.createdAt,
        paidAt: paymentTopups.paidAt,
      }).from(paymentTopups),
      db.select().from(complaints),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(2000),
    ]);

    await recordAuditLog({
      userId: actor.uid,
      userName: actor.fullName,
      userRole: actor.role,
      action: 'admin.backup_exported',
      entityType: 'system',
      entityId: 'global',
    });

    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: actor.fullName,
      app: 'DOLABY',
      note: 'نسخة احتياطية بدون كلمات مرور أو جلسات أو صور إيصالات لتقليل الحجم وحماية الأمان.',
      settings,
      users: userRows.map(mapDbUserToAppUser),
      catalog: catalogRows,
      serviceAreas: areaRows,
      deliveryRoutes: routeRows,
      orders: orderRows.map(stripOrderSecrets),
      flyerBatches: batchRows,
      flyers: flyerRows,
      wallets: walletRows,
      walletTransactions: walletTxRows,
      paymentTopups: topupRows,
      complaints: ticketRows,
      auditLogs: auditRows,
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="dolaby-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    dbError(res, err, 'تعذر تصدير النسخة الاحتياطية.');
  }
});

// ==================== ANDROID TWA DIGITAL ASSET LINKS ====================
app.get('/.well-known/assetlinks.json', (_req, res) => {
  const DEFAULT_PACKAGE_NAME = 'studio.ai.dolaby_1.twa';
  const DEFAULT_SHA256_FINGERPRINTS =
    '82:E7:E1:25:04:0C:D2:AF:79:2E:C0:00:CD:F6:6C:24:A9:49:31:28:7E:34:A6:12:2D:63:00:04:8E:D7:4A:AE';

  const packageName = String(
    process.env['ANDROID_PACKAGE_NAME'] || DEFAULT_PACKAGE_NAME
  ).trim();
  const rawFingerprints = String(
    process.env['ANDROID_SHA256_FINGERPRINTS'] || DEFAULT_SHA256_FINGERPRINTS
  ).trim();
  const pkgValid = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(packageName);
  const shaPattern = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){31}$/;
  const fingerprints = rawFingerprints
    .split(',')
    .map((fp) => fp.trim().toUpperCase())
    .filter((fp) => shaPattern.test(fp));

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (!pkgValid || fingerprints.length === 0) {
    res.json([]);
    return;
  }

  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]);
});

// ==================== VITE / STATIC SERVING ====================

async function startServer() {
  const PORT = Number(process.env['PORT'] || 3000);
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'push-sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DOLABY server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
