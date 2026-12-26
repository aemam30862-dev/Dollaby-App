import type {
  AppNotification,
  AppUser,
  AuditLog,
  ClothingItem,
  ComplaintMessage,
  ComplaintTicket,
  CustomerAddress,
  DeliveryRoute,
  FlyerBatch,
  FlyerMovement,
  FlyerRecord,
  OrderRecord,
  OrderStatusHistoryEntry,
  PricingVersion,
  ServiceArea,
  SystemSettings,
  WalletAccount,
  WalletTransaction,
} from '../types/domain';

const DB_KEY = 'dolaby_local_db_v1';
const SESSION_KEY = 'dolaby_active_session_uid';

export interface StoredCredential {
  uid: string;
  email: string;
  passwordHash: string;
  salt: string;
}

export interface OrderDeliveryOtpRecord {
  orderId: string;
  orderNumber: string;
  customerId: string;
  code: string;
  expiresAt: string;
  consumed: boolean;
  createdAt: string;
}

export interface LocalDatabase {
  users: Record<string, AppUser>;
  credentials: Record<string, StoredCredential>;
  addresses: Record<string, CustomerAddress>;
  clothingItems: Record<string, ClothingItem>;
  pricingVersions: Record<string, PricingVersion>;
  orders: Record<string, OrderRecord>;
  orderStatusHistory: Record<string, OrderStatusHistoryEntry>;
  orderDeliveryOtps: Record<string, OrderDeliveryOtpRecord>;
  flyerBatches: Record<string, FlyerBatch>;
  flyers: Record<string, FlyerRecord>;
  flyerMovements: Record<string, FlyerMovement>;
  walletAccounts: Record<string, WalletAccount>;
  walletTransactions: Record<string, WalletTransaction>;
  serviceAreas: Record<string, ServiceArea>;
  deliveryRoutes: Record<string, DeliveryRoute>;
  complaints: Record<string, ComplaintTicket>;
  complaintMessages: Record<string, ComplaintMessage>;
  notifications: Record<string, AppNotification>;
  auditLogs: Record<string, AuditLog>;
  systemSettings: SystemSettings | null;
}

function emptyDb(): LocalDatabase {
  return {
    users: {},
    credentials: {},
    addresses: {},
    clothingItems: {},
    pricingVersions: {},
    orders: {},
    orderStatusHistory: {},
    orderDeliveryOtps: {},
    flyerBatches: {},
    flyers: {},
    flyerMovements: {},
    walletAccounts: {},
    walletTransactions: {},
    serviceAreas: {},
    deliveryRoutes: {},
    complaints: {},
    complaintMessages: {},
    notifications: {},
    auditLogs: {},
    systemSettings: null,
  };
}

export function readDb(): LocalDatabase {
  if (typeof window === 'undefined') return emptyDb();
  try {
    const raw = window.localStorage.getItem(DB_KEY);
    if (!raw) return emptyDb();
    const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
    return { ...emptyDb(), ...parsed };
  } catch {
    return emptyDb();
  }
}

export function writeDb(db: LocalDatabase): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    throw new Error('مساحة التخزين المحلية ممتلئة. يرجى تقليل حجم الصور المرفقة أو مسح بعض البيانات القديمة.');
  }
}

export function mutateDb<T>(fn: (db: LocalDatabase) => T): T {
  const db = readDb();
  const result = fn(db);
  writeDb(db);
  return result;
}

export function makeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function getSessionUid(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(SESSION_KEY);
}

export function setSessionUid(uid: string | null): void {
  if (typeof window === 'undefined') return;
  if (uid) {
    window.localStorage.setItem(SESSION_KEY, uid);
  } else {
    window.localStorage.removeItem(SESSION_KEY);
  }
}

// Compress uploaded images cleanly so they fit comfortably in browser storage
export function fileToCompressedDataUrl(file: File, maxDim = 900, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function exportDatabaseJson(): string {
  return JSON.stringify(readDb(), null, 2);
}

export function resetLocalDatabase(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(DB_KEY);
  window.localStorage.removeItem(SESSION_KEY);
}
