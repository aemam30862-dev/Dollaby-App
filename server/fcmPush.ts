import crypto from 'crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { fcmTokens } from '../src/db/schema.ts';
import { adminMessaging } from '../src/lib/firebase-admin.ts';

export interface FcmPushPayload {
  title: string;
  body: string;
  type?: string;
  orderId?: string | null;
}

const INVALID_TOKEN_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
]);

export function fcmTokenId(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function normalizeFcmToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 32 || trimmed.length > 4096) return null;
  if (/\s/.test(trimmed)) return null;
  return trimmed;
}

export async function countFcmTokensForUser(userId: string): Promise<number> {
  const res = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(fcmTokens)
    .where(eq(fcmTokens.userId, userId));
  return res[0]?.count ?? 0;
}

export async function countAllFcmTokens(): Promise<number> {
  const res = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(fcmTokens);
  return res[0]?.count ?? 0;
}

export async function sendFcmToUser(
  userId: string,
  payload: FcmPushPayload
): Promise<{ sent: number; failed: number; removed: number }> {
  const stats = { sent: 0, failed: 0, removed: 0 };
  if (!userId) return stats;

  try {
    const rows = await db
      .select()
      .from(fcmTokens)
      .where(eq(fcmTokens.userId, userId));

    if (rows.length === 0) return stats;

    const tokens = rows.map((r) => r.token);
    const response = await adminMessaging.sendEachForMulticast({
      tokens,
      notification: {
        title: String(payload.title || 'دولابي | DOLABY').slice(0, 140),
        body: String(payload.body || '').slice(0, 400),
      },
      data: {
        type: String(payload.type || 'system'),
        orderId: payload.orderId ? String(payload.orderId) : '',
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'dolaby_orders',
          sound: 'default',
          defaultVibrateTimings: true,
        },
      },
    });

    const now = new Date().toISOString();
    const staleIds: string[] = [];
    const okIds: string[] = [];

    response.responses.forEach((res, idx) => {
      const row = rows[idx];
      if (!row) return;
      if (res.success) {
        stats.sent += 1;
        okIds.push(row.id);
      } else {
        const code = res.error?.code ?? '';
        if (INVALID_TOKEN_CODES.has(code)) {
          staleIds.push(row.id);
        } else {
          stats.failed += 1;
          console.warn('FCM send failed:', code || res.error?.message);
        }
      }
    });

    if (okIds.length > 0) {
      await db
        .update(fcmTokens)
        .set({ lastSuccessAt: now, updatedAt: now })
        .where(inArray(fcmTokens.id, okIds));
    }
    if (staleIds.length > 0) {
      await db.delete(fcmTokens).where(inArray(fcmTokens.id, staleIds));
      stats.removed = staleIds.length;
    }
  } catch (err) {
    console.error('sendFcmToUser error:', err instanceof Error ? err.message : err);
  }

  return stats;
}
