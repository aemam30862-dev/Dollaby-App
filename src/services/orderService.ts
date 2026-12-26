import { authFetch } from '../lib/firebase';
import { fileToCompressedDataUrl } from '../lib/localStore';
import type {
  AppUser,
  CustomerAddress,
  FlyerRecord,
  OrderItemLine,
  OrderRecord,
  OrderStatus,
  OrderStatusHistoryEntry,
  PriceBreakdown,
  ServiceType,
  SystemSettings,
} from '../types/domain';

async function parseJsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || fallback);
  }
  return data;
}

export async function validateFlyerCode(rawCode: string): Promise<{
  valid: boolean;
  code: string;
  message: string;
  flyer?: FlyerRecord;
}> {
  const res = await authFetch(`/api/flyers/validate/${encodeURIComponent(rawCode.trim())}`);
  return await parseJsonOrThrow(res, 'تعذر التحقق من كود الفلاير.');
}

export async function createOrderAtomic(params: {
  actor: AppUser;
  items: OrderItemLine[];
  serviceType: ServiceType;
  areaId: string;
  address: CustomerAddress;
  flyerCode: string;
  customerNotes?: string;
  minOrderPieces: number;
  idempotencyKey: string;
}): Promise<OrderRecord> {
  const res = await authFetch('/api/orders', {
    method: 'POST',
    body: JSON.stringify({
      items: params.items,
      serviceType: params.serviceType,
      areaId: params.areaId,
      address: params.address,
      flyerCode: params.flyerCode,
      customerNotes: params.customerNotes,
      idempotencyKey: params.idempotencyKey,
    }),
  });
  const data = await parseJsonOrThrow<{ order: OrderRecord }>(res, 'تعذر إنشاء الطلب.');
  return data.order;
}

export async function claimOrderPickupByCourier(orderId: string): Promise<OrderRecord> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/claim-pickup`, {
    method: 'POST',
  });
  const data = await parseJsonOrThrow<{ order: OrderRecord }>(res, 'تعذر قبول الطلب.');
  return data.order;
}

export async function transitionOrderStatus(params: {
  orderId: string;
  newStatus: OrderStatus;
  actor: AppUser;
  reason?: string;
  extraUpdates?: Partial<OrderRecord>;
}): Promise<void> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(params.orderId)}/transition`, {
    method: 'POST',
    body: JSON.stringify({
      newStatus: params.newStatus,
      reason: params.reason,
      extraUpdates: params.extraUpdates,
    }),
  });
  await parseJsonOrThrow(res, 'تعذر تحديث حالة الطلب.');
}

export async function confirmPickupByCourier(params: {
  orderId: string;
  actor: AppUser;
  collectedQuantity: number;
  expectedQuantity: number;
  notes?: string;
}): Promise<void> {
  const discrepancy = params.collectedQuantity !== params.expectedQuantity;
  const noteText = discrepancy
    ? `اختلاف كمية عند الاستلام: المتوقع ${params.expectedQuantity} والمستلم ${params.collectedQuantity}. ${params.notes ?? ''}`.trim()
    : params.notes?.trim() ?? '';

  await transitionOrderStatus({
    orderId: params.orderId,
    newStatus: 'picked_up',
    actor: params.actor,
    reason: noteText || 'تم الاستلام من العميل',
    extraUpdates: {
      collectedQuantity: params.collectedQuantity,
      pickupDiscrepancyNote: discrepancy ? noteText : '',
      pickupConfirmedAt: new Date().toISOString(),
    },
  });
}

export async function uploadOrderPhoto(_orderId: string, file: File): Promise<string> {
  return await fileToCompressedDataUrl(file, 850, 0.7);
}

export async function submitInspectionAndProposal(params: {
  orderId: string;
  actor: AppUser;
  actualItems: OrderItemLine[];
  inspectionNotes: string;
  specialHandling: string;
  damagedFlag: boolean;
  photos: string[];
  proposedPrice: PriceBreakdown;
}): Promise<void> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(params.orderId)}/inspection`, {
    method: 'POST',
    body: JSON.stringify({
      actualItems: params.actualItems,
      inspectionNotes: params.inspectionNotes,
      specialHandling: params.specialHandling,
      damagedFlag: params.damagedFlag,
      photos: params.photos,
      proposedPrice: params.proposedPrice,
    }),
  });
  await parseJsonOrThrow(res, 'تعذر تسجيل الفحص.');
}

export async function approveFinalPrice(params: {
  orderId: string;
  actor: AppUser;
  priceBreakdown: PriceBreakdown;
  isAdjustment?: boolean;
  reason?: string;
}): Promise<void> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(params.orderId)}/approve-price`, {
    method: 'POST',
    body: JSON.stringify({
      priceBreakdown: params.priceBreakdown,
      isAdjustment: params.isAdjustment,
      reason: params.reason,
    }),
  });
  await parseJsonOrThrow(res, 'تعذر اعتماد السعر النهائي.');
}

export async function generateOrderDeliveryOtp(
  orderId: string,
  _settings: Pick<SystemSettings, 'otpValidityMinutes'>,
  _actor: AppUser
): Promise<{ expiresAt: string }> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/otp/generate`, {
    method: 'POST',
  });
  return await parseJsonOrThrow<{ expiresAt: string }>(res, 'تعذر إصدار رمز التحقق.');
}

export async function verifyDeliveryOtpAndComplete(params: {
  orderId: string;
  otpInput: string;
  actor: AppUser;
  maxAttempts: number;
}): Promise<void> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(params.orderId)}/otp/verify`, {
    method: 'POST',
    body: JSON.stringify({ otpInput: params.otpInput }),
  });
  await parseJsonOrThrow(res, 'تعذر التحقق من رمز الاستلام.');
}

export async function fetchOrderHistory(orderId: string): Promise<OrderStatusHistoryEntry[]> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/history`);
  const data = await parseJsonOrThrow<{ history: OrderStatusHistoryEntry[] }>(
    res,
    'تعذر تحميل سجل الطلب.'
  );
  return data.history;
}

export async function fetchCustomerDeliveryOtp(orderId: string): Promise<string | null> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/otp`);
  if (!res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as { code?: string | null };
  return data.code ?? null;
}

export async function searchOrdersArchive(query: string, limit = 150): Promise<OrderRecord[]> {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('limit', String(limit));
  const res = await authFetch(`/api/orders/search?${params.toString()}`);
  const data = await parseJsonOrThrow<{ orders: OrderRecord[] }>(
    res,
    'تعذر البحث في أرشيف الطلبات.'
  );
  return data.orders;
}
