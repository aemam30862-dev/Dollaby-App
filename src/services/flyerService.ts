import { authFetch } from '../lib/firebase';
import type {
  AppUser,
  FlyerBatch,
  FlyerMovement,
  FlyerRecord,
  FlyerStatus,
} from '../types/domain';

async function parseJsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || fallback);
  }
  return data;
}

export async function createFlyerBatchWithCodes(params: {
  name: string;
  prefix: string;
  count: number;
  notes?: string;
  custodian?: string;
  actor: AppUser;
}): Promise<{ batch: FlyerBatch; flyers: FlyerRecord[] }> {
  const res = await authFetch('/api/flyers/batches', {
    method: 'POST',
    body: JSON.stringify({
      name: params.name,
      prefix: params.prefix,
      count: params.count,
      notes: params.notes,
      custodian: params.custodian,
    }),
  });
  return await parseJsonOrThrow<{ batch: FlyerBatch; flyers: FlyerRecord[] }>(
    res,
    'تعذر إنشاء دفعة الفلايرز.'
  );
}

export async function updateFlyerStatusAtomic(params: {
  flyerCode: string;
  newStatus: Extract<FlyerStatus, 'available' | 'damaged' | 'cancelled'>;
  reason: string;
  custodian?: string;
  actor: AppUser;
}): Promise<void> {
  const res = await authFetch(
    `/api/flyers/${encodeURIComponent(params.flyerCode.trim())}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        newStatus: params.newStatus,
        reason: params.reason,
        custodian: params.custodian,
      }),
    }
  );
  await parseJsonOrThrow(res, 'تعذر تحديث حالة الفلاير.');
}

export async function fetchFlyerMovements(): Promise<FlyerMovement[]> {
  const res = await authFetch('/api/flyers/movements');
  const data = await parseJsonOrThrow<{ movements: FlyerMovement[] }>(
    res,
    'تعذر تحميل حركات الفلايرز.'
  );
  return data.movements;
}
