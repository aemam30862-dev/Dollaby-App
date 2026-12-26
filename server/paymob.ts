import crypto from 'crypto';
import type { Request } from 'express';
import type { AppUser, PaymentMethodType } from '../src/types/domain.ts';

const PAYMOB_API_BASE = 'https://accept.paymob.com';

export interface PaymobConfig {
  secretKey: string;
  publicKey: string;
  hmacSecret: string;
  cardIntegrationId: number | null;
  walletIntegrationId: number | null;
  configured: boolean;
  cardEnabled: boolean;
  walletEnabled: boolean;
}

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

export function getPaymobConfig(): PaymobConfig {
  const secretKey = (process.env['PAYMOB_SECRET_KEY'] ?? '').trim();
  const publicKey = (process.env['PAYMOB_PUBLIC_KEY'] ?? '').trim();
  const hmacSecret = (process.env['PAYMOB_HMAC_SECRET'] ?? '').trim();
  const cardIntegrationId = parsePositiveInt(process.env['PAYMOB_CARD_INTEGRATION_ID']);
  const walletIntegrationId = parsePositiveInt(process.env['PAYMOB_WALLET_INTEGRATION_ID']);

  const hasBaseKeys = Boolean(secretKey && publicKey && hmacSecret);
  const hasAnyMethod = cardIntegrationId !== null || walletIntegrationId !== null;
  const configured = hasBaseKeys && hasAnyMethod;

  return {
    secretKey,
    publicKey,
    hmacSecret,
    cardIntegrationId,
    walletIntegrationId,
    configured,
    cardEnabled: configured && cardIntegrationId !== null,
    walletEnabled: configured && walletIntegrationId !== null,
  };
}

export function resolveAppBaseUrl(req: Request): string {
  const configured = (process.env['APP_URL'] ?? '').trim().replace(/\/+$/, '');
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    return configured;
  }
  const protoRaw = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const proto = String(Array.isArray(protoRaw) ? protoRaw[0] : protoRaw)
    .split(',')[0]
    .trim();
  const safeProto = proto === 'http' ? 'http' : 'https';
  const hostRaw = req.headers['x-forwarded-host'] || req.headers.host || '';
  const host = String(Array.isArray(hostRaw) ? hostRaw[0] : hostRaw)
    .split(',')[0]
    .trim();
  return `${safeProto}://${host}`;
}

function asHmacString(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

/**
 * Verifies Paymob Transaction Processed Callback HMAC-SHA512 signature
 * over the exact 20 canonical fields specified by Paymob Accept.
 */
export function verifyPaymobHmac(
  obj: Record<string, unknown> | undefined | null,
  providedHmac: string,
  hmacSecret: string
): boolean {
  if (!obj || !providedHmac || !hmacSecret) return false;

  const order = (obj['order'] ?? {}) as Record<string, unknown>;
  const sourceData = (obj['source_data'] ?? {}) as Record<string, unknown>;

  const concatenated = [
    asHmacString(obj['amount_cents']),
    asHmacString(obj['created_at']),
    asHmacString(obj['currency']),
    asHmacString(obj['error_occured']),
    asHmacString(obj['has_parent_transaction']),
    asHmacString(obj['id']),
    asHmacString(obj['integration_id']),
    asHmacString(obj['is_3d_secure']),
    asHmacString(obj['is_auth']),
    asHmacString(obj['is_capture']),
    asHmacString(obj['is_refunded']),
    asHmacString(obj['is_standalone_payment']),
    asHmacString(obj['is_voided']),
    asHmacString(order['id']),
    asHmacString(obj['owner']),
    asHmacString(obj['pending']),
    asHmacString(sourceData['pan']),
    asHmacString(sourceData['sub_type']),
    asHmacString(sourceData['type']),
    asHmacString(obj['success']),
  ].join('');

  const computed = crypto
    .createHmac('sha512', hmacSecret)
    .update(concatenated, 'utf8')
    .digest('hex')
    .toLowerCase();
  const provided = providedHmac.trim().toLowerCase();

  try {
    const computedBuf = Buffer.from(computed, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (computedBuf.length !== providedBuf.length) return false;
    return crypto.timingSafeEqual(computedBuf, providedBuf);
  } catch {
    return false;
  }
}

export async function createPaymobIntention(params: {
  config: PaymobConfig;
  topupId: string;
  merchantOrderId: string;
  amountCents: number;
  currency: string;
  method: PaymentMethodType;
  customer: AppUser;
  appBaseUrl: string;
}): Promise<{ intentionId: string | null; checkoutUrl: string }> {
  const integrationId =
    params.method === 'wallet'
      ? params.config.walletIntegrationId
      : params.config.cardIntegrationId;

  if (!integrationId) {
    throw new Error('طريقة الدفع المختارة غير مفعلة حالياً.');
  }

  const nameParts = (params.customer.fullName || 'عميل دولابي').trim().split(/\s+/);
  const firstName = nameParts[0] || 'عميل';
  const lastName = nameParts.slice(1).join(' ') || 'دولابي';

  const payload = {
    amount: params.amountCents,
    currency: params.currency.toUpperCase(),
    payment_methods: [integrationId],
    items: [
      {
        name: 'شحن محفظة دولابي',
        amount: params.amountCents,
        description: `شحن رصيد / توكنز - مرجع ${params.merchantOrderId}`,
        quantity: 1,
      },
    ],
    billing_data: {
      apartment: params.customer.apartment || 'NA',
      first_name: firstName,
      last_name: lastName,
      street: params.customer.street || 'NA',
      building: params.customer.building || 'NA',
      phone_number: params.customer.phone || '+201000000000',
      city: params.customer.city || 'Cairo',
      country: 'EG',
      email: params.customer.email,
      floor: params.customer.floor || 'NA',
      state: params.customer.district || params.customer.city || 'Cairo',
    },
    customer: {
      first_name: firstName,
      last_name: lastName,
      email: params.customer.email,
    },
    special_reference: params.merchantOrderId,
    notification_url: `${params.appBaseUrl}/api/payments/paymob/webhook`,
    redirection_url: `${params.appBaseUrl}/?payment_ref=${encodeURIComponent(params.topupId)}`,
  };

  const response = await fetch(`${PAYMOB_API_BASE}/v1/intention/`, {
    method: 'POST',
    headers: {
      Authorization: `Token ${params.config.secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => ({}))) as {
    id?: string;
    client_secret?: string;
    detail?: string;
    message?: string;
  };

  if (!response.ok || !data.client_secret) {
    throw new Error(
      data.detail || data.message || 'تعذر بدء عملية الدفع الإلكتروني لدى المزود حالياً.'
    );
  }

  const checkoutUrl = `${PAYMOB_API_BASE}/unifiedcheckout/?publicKey=${encodeURIComponent(
    params.config.publicKey
  )}&clientSecret=${encodeURIComponent(data.client_secret)}`;

  return {
    intentionId: data.id ? String(data.id) : null,
    checkoutUrl,
  };
}
