import { authFetch } from '../lib/firebase';
import type {
  AppUser,
  PaymentMethodType,
  PaymentTopup,
  WalletTransaction,
  WalletTransactionType,
} from '../types/domain';

export async function recordWalletLedgerEntry(params: {
  customerId: string;
  customerName: string;
  customerEmail: string;
  type: WalletTransactionType;
  amount: number;
  description: string;
  reason: string;
  orderId?: string | null;
  orderNumber?: string | null;
  referenceKey?: string | null;
  referenceTransactionId?: string | null;
  actor: AppUser;
}): Promise<WalletTransaction> {
  const res = await authFetch('/api/wallet/entries', {
    method: 'POST',
    body: JSON.stringify({
      customerId: params.customerId,
      customerName: params.customerName,
      customerEmail: params.customerEmail,
      type: params.type,
      amount: params.amount,
      description: params.description,
      reason: params.reason,
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      referenceKey: params.referenceKey,
      referenceTransactionId: params.referenceTransactionId,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    transaction?: WalletTransaction;
    error?: string;
  };
  if (!res.ok || !data.transaction) {
    throw new Error(data.error || 'تعذر تسجيل القيد المالي.');
  }
  return data.transaction;
}

export async function initiateWalletTopup(params: {
  amount: number;
  method: PaymentMethodType;
}): Promise<{ topup: PaymentTopup; checkoutUrl: string }> {
  const res = await authFetch('/api/payments/topup/initiate', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    topup?: PaymentTopup;
    checkoutUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.topup || !data.checkoutUrl) {
    throw new Error(data.error || 'تعذر بدء عملية الدفع الإلكتروني.');
  }
  return { topup: data.topup, checkoutUrl: data.checkoutUrl };
}

export async function fetchTopupStatus(topupId: string): Promise<PaymentTopup> {
  const res = await authFetch(`/api/payments/topups/${encodeURIComponent(topupId)}`);
  const data = (await res.json().catch(() => ({}))) as {
    topup?: PaymentTopup;
    error?: string;
  };
  if (!res.ok || !data.topup) {
    throw new Error(data.error || 'تعذر التحقق من حالة الدفع.');
  }
  return data.topup;
}

export async function submitManualTransferTopup(params: {
  method: 'vodafone_cash' | 'instapay';
  amount: number;
  senderIdentifier: string;
  transferReference?: string;
  receiptImage?: string | null;
}): Promise<PaymentTopup> {
  const res = await authFetch('/api/payments/manual-transfer/submit', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    topup?: PaymentTopup;
    error?: string;
  };
  if (!res.ok || !data.topup) {
    throw new Error(data.error || 'تعذر إرسال طلب الشحن.');
  }
  return data.topup;
}

export async function reviewManualTransferTopup(
  topupId: string,
  decision: 'approve' | 'reject',
  note?: string
): Promise<PaymentTopup> {
  const res = await authFetch(`/api/payments/manual-transfer/${encodeURIComponent(topupId)}/review`, {
    method: 'POST',
    body: JSON.stringify({ decision, note }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    topup?: PaymentTopup;
    error?: string;
  };
  if (!res.ok || !data.topup) {
    throw new Error(data.error || 'تعذر مراجعة طلب الشحن.');
  }
  return data.topup;
}
