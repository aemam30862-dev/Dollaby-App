import crypto from 'crypto';
import * as webpush from 'web-push';
import { eq, sql } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { pushConfig, pushSubscriptions } from '../src/db/schema.ts';

interface VapidState {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushPayload {
  title: string;
  body: string;
  type?: string;
  orderId?: string | null;
  url?: string;
  tag?: string;
}

const DEFAULT_SUBJECT = 'mailto:notifications@dolaby.app';
const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.googleapis.com',
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
  '.push.opera.com',
];

let cachedVapid: VapidState | null = null;
let initPromise: Promise<VapidState> | null = null;

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  // Reject raw IPv4 or IPv6 literals for push endpoints
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(lower) || lower.includes(':')) {
    return true;
  }
  return false;
}

export function validatePushEndpoint(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.port && parsed.port !== '443') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrBlockedHostname(host)) return null;
  const matchesKnownService = ALLOWED_PUSH_HOST_SUFFIXES.some(
    (suffix) => host.endsWith(suffix) || host === suffix.slice(1)
  );
  if (!matchesKnownService) return null;
  return parsed.toString();
}

export function subscriptionIdFromEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint, 'utf8').digest('hex');
}

function normalizeSubject(raw?: string): string {
  const val = (raw ?? '').trim();
  if (!val) return DEFAULT_SUBJECT;
  if (val.startsWith('mailto:') || val.startsWith('https://')) return val;
  if (val.includes('@')) return `mailto:${val}`;
  return DEFAULT_SUBJECT;
}

export async function ensureVapidConfigured(): Promise<VapidState> {
  if (cachedVapid) return cachedVapid;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const envPublic = (process.env.VAPID_PUBLIC_KEY ?? '').trim();
    const envPrivate = (process.env.VAPID_PRIVATE_KEY ?? '').trim();
    const envSubject = normalizeSubject(process.env.VAPID_SUBJECT);

    if (envPublic && envPrivate) {
      const state: VapidState = {
        publicKey: envPublic,
        privateKey: envPrivate,
        subject: envSubject,
      };
      webpush.setVapidDetails(state.subject, state.publicKey, state.privateKey);
      cachedVapid = state;
      return state;
    }

    const existing = await db
      .select()
      .from(pushConfig)
      .where(eq(pushConfig.id, 'vapid'))
      .limit(1);

    if (existing[0]?.publicKey && existing[0]?.privateKey) {
      const state: VapidState = {
        publicKey: existing[0].publicKey,
        privateKey: existing[0].privateKey,
        subject: normalizeSubject(existing[0].subject || envSubject),
      };
      webpush.setVapidDetails(state.subject, state.publicKey, state.privateKey);
      cachedVapid = state;
      return state;
    }

    const generated = webpush.generateVAPIDKeys();
    const now = new Date().toISOString();
    await db
      .insert(pushConfig)
      .values({
        id: 'vapid',
        publicKey: generated.publicKey,
        privateKey: generated.privateKey,
        subject: envSubject,
        createdAt: now,
      })
      .onConflictDoNothing({ target: pushConfig.id });

    // Re-read in case another concurrent instance inserted first
    const [stored] = await db
      .select()
      .from(pushConfig)
      .where(eq(pushConfig.id, 'vapid'))
      .limit(1);

    const state: VapidState = {
      publicKey: stored?.publicKey ?? generated.publicKey,
      privateKey: stored?.privateKey ?? generated.privateKey,
      subject: normalizeSubject(stored?.subject || envSubject),
    };
    webpush.setVapidDetails(state.subject, state.publicKey, state.privateKey);
    cachedVapid = state;
    return state;
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

export async function getPublicVapidKey(): Promise<string> {
  const state = await ensureVapidConfigured();
  return state.publicKey;
}

export async function isPushConfigured(): Promise<boolean> {
  try {
    const state = await ensureVapidConfigured();
    return Boolean(state.publicKey && state.privateKey);
  } catch {
    return false;
  }
}

export async function countPushSubscriptionsForUser(userId: string): Promise<number> {
  const res = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));
  return res[0]?.count ?? 0;
}

export async function countAllPushSubscriptions(): Promise<number> {
  const res = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(pushSubscriptions);
  return res[0]?.count ?? 0;
}

export async function sendPushToUser(
  userId: string,
  payload: PushPayload
): Promise<{ sent: number; failed: number; removed: number }> {
  const stats = { sent: 0, failed: 0, removed: 0 };
  if (!userId) return stats;

  try {
    await ensureVapidConfigured();
    const subs = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));

    if (subs.length === 0) return stats;

    const jsonBody = JSON.stringify({
      title: String(payload.title || 'دولابي | DOLABY').slice(0, 140),
      body: String(payload.body || '').slice(0, 400),
      type: payload.type || 'system',
      orderId: payload.orderId ?? null,
      url: payload.url || '/',
      tag: payload.tag || (payload.orderId ? `dolaby-order-${payload.orderId}` : `dolaby-${Date.now()}`),
      timestamp: Date.now(),
    });

    const now = new Date().toISOString();

    await Promise.all(
      subs.map(async (sub) => {
        const safeEndpoint = validatePushEndpoint(sub.endpoint);
        if (!safeEndpoint) {
          await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
          stats.removed += 1;
          return;
        }
        try {
          await webpush.sendNotification(
            {
              endpoint: safeEndpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            jsonBody,
            {
              TTL: 86400,
              urgency: 'high',
            }
          );
          stats.sent += 1;
          await db
            .update(pushSubscriptions)
            .set({ lastSuccessAt: now, updatedAt: now })
            .where(eq(pushSubscriptions.id, sub.id));
        } catch (err: unknown) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410 || statusCode === 401 || statusCode === 403) {
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
            stats.removed += 1;
          } else {
            stats.failed += 1;
            console.warn('Web push delivery failed:', statusCode || (err instanceof Error ? err.message : err));
          }
        }
      })
    );
  } catch (err) {
    console.error('sendPushToUser error:', err instanceof Error ? err.message : err);
  }

  return stats;
}
