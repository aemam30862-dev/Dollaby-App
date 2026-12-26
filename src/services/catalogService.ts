import { authFetch } from '../lib/firebase';
import { fileToCompressedDataUrl } from '../lib/localStore';
import type {
  AppUser,
  ClothingItem,
  ComplaintMessage,
  DeliveryRoute,
  ServiceArea,
  SystemSettings,
  TicketCategory,
  TicketPriority,
  TicketStatus,
  UserRole,
} from '../types/domain';

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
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

async function parseJsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || fallback);
  }
  return data;
}

export async function initializeCatalogAndSettings(_actor: AppUser): Promise<void> {
  const res = await authFetch('/api/settings/initialize', { method: 'POST' });
  await parseJsonOrThrow(res, 'تعذر تهيئة الإعدادات والكتالوج.');
}

export async function saveSystemSettings(
  settings: Partial<SystemSettings>,
  _actor: AppUser
): Promise<void> {
  const res = await authFetch('/api/settings', {
    method: 'PATCH',
    body: JSON.stringify(settings),
  });
  await parseJsonOrThrow(res, 'تعذر حفظ الإعدادات.');
}

export async function uploadCatalogImage(file: File): Promise<string> {
  return await fileToCompressedDataUrl(file, 640, 0.72);
}

export async function saveClothingItem(
  item: Omit<ClothingItem, 'id' | 'createdAt' | 'updatedAt'>,
  _actor: AppUser,
  existingId?: string
): Promise<string> {
  const res = await authFetch('/api/catalog', {
    method: 'POST',
    body: JSON.stringify({ item, existingId }),
  });
  const data = await parseJsonOrThrow<{ id: string }>(res, 'تعذر حفظ الصنف.');
  return data.id;
}

export async function createPricingVersion(params: {
  versionCode: string;
  expressFee: number | null;
  notes: string;
  effectiveFrom: string;
  actor: AppUser;
}): Promise<void> {
  const res = await authFetch('/api/pricing-versions', {
    method: 'POST',
    body: JSON.stringify({
      versionCode: params.versionCode,
      expressFee: params.expressFee,
      notes: params.notes,
      effectiveFrom: params.effectiveFrom,
    }),
  });
  await parseJsonOrThrow(res, 'تعذر حفظ إصدار التسعير.');
}

export async function saveServiceArea(
  area: Omit<ServiceArea, 'id' | 'createdAt' | 'updatedAt'>,
  _actor: AppUser,
  existingId?: string
): Promise<string> {
  const res = await authFetch('/api/areas', {
    method: 'POST',
    body: JSON.stringify({ area, existingId }),
  });
  const data = await parseJsonOrThrow<{ id: string }>(res, 'تعذر حفظ المنطقة.');
  return data.id;
}

export async function saveDeliveryRoute(
  route: Omit<DeliveryRoute, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  _actor: AppUser,
  existingId?: string
): Promise<string> {
  const res = await authFetch('/api/routes', {
    method: 'POST',
    body: JSON.stringify({ route, existingId }),
  });
  const data = await parseJsonOrThrow<{ id: string }>(res, 'تعذر حفظ خط السير.');
  return data.id;
}

export async function createComplaintTicket(params: {
  actor: AppUser;
  category: TicketCategory;
  subject: string;
  description: string;
  orderId?: string | null;
  orderNumber?: string | null;
  priority?: TicketPriority;
  attachments?: string[];
}): Promise<string> {
  const res = await authFetch('/api/complaints', {
    method: 'POST',
    body: JSON.stringify({
      category: params.category,
      subject: params.subject,
      description: params.description,
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      priority: params.priority,
      attachments: params.attachments,
    }),
  });
  const data = await parseJsonOrThrow<{ id: string }>(res, 'تعذر إرسال الشكوى.');
  return data.id;
}

export async function updateComplaintTicket(
  ticketId: string,
  updates: Partial<{
    status: TicketStatus;
    priority: TicketPriority;
    assignedTo: string | null;
    assignedName: string | null;
    escalated: boolean;
    resolvedAt: string | null;
  }>,
  _actor: AppUser
): Promise<void> {
  const res = await authFetch(`/api/complaints/${encodeURIComponent(ticketId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  await parseJsonOrThrow(res, 'تعذر تحديث التذكرة.');
}

export async function addComplaintMessage(params: {
  ticketId: string;
  body: string;
  isInternal: boolean;
  actor: AppUser;
}): Promise<void> {
  const res = await authFetch(`/api/complaints/${encodeURIComponent(params.ticketId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ body: params.body, isInternal: params.isInternal }),
  });
  await parseJsonOrThrow(res, 'تعذر إرسال الرد.');
}

export async function fetchComplaintMessages(
  ticketId: string,
  _includeInternal: boolean
): Promise<ComplaintMessage[]> {
  const res = await authFetch(`/api/complaints/${encodeURIComponent(ticketId)}/messages`);
  const data = await parseJsonOrThrow<{ messages: ComplaintMessage[] }>(
    res,
    'تعذر تحميل رسائل التذكرة.'
  );
  return data.messages;
}

export async function uploadComplaintAttachment(file: File): Promise<string> {
  return await fileToCompressedDataUrl(file, 850, 0.72);
}

export async function updateStaffUserRecord(params: {
  uid: string;
  role: UserRole;
  status: 'active' | 'suspended';
  department?: string;
  jobTitle?: string;
  actor: AppUser;
}): Promise<void> {
  const res = await authFetch(`/api/staff/${encodeURIComponent(params.uid)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      role: params.role,
      status: params.status,
      department: params.department,
      jobTitle: params.jobTitle,
    }),
  });
  await parseJsonOrThrow(res, 'تعذر تحديث المستخدم.');
}
