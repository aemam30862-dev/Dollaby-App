export type UserRole =
  | 'customer'
  | 'delivery_rep'
  | 'customer_service'
  | 'operations_employee'
  | 'ironing_employee'
  | 'quality_control'
  | 'flyer_manager'
  | 'delivery_manager'
  | 'accountant'
  | 'operations_manager'
  | 'super_admin';

export type Permission =
  | 'dashboard:view'
  | 'orders:create'
  | 'orders:view_own'
  | 'orders:view_assigned'
  | 'orders:view_all'
  | 'orders:transition'
  | 'orders:assign_courier'
  | 'orders:cancel'
  | 'pickup:execute'
  | 'delivery:execute'
  | 'operations:receive'
  | 'operations:inspect'
  | 'operations:propose_price'
  | 'operations:approve_price'
  | 'operations:adjust_price'
  | 'ironing:execute'
  | 'qc:execute'
  | 'packaging:execute'
  | 'flyers:view'
  | 'flyers:manage'
  | 'catalog:view'
  | 'catalog:manage'
  | 'pricing:view'
  | 'pricing:manage'
  | 'wallet:view_own'
  | 'wallet:view_all'
  | 'wallet:adjust'
  | 'finance:view_reports'
  | 'routes:view_assigned'
  | 'routes:manage'
  | 'areas:manage'
  | 'customers:view'
  | 'staff:manage'
  | 'roles:manage'
  | 'complaints:create'
  | 'complaints:manage'
  | 'notifications:view'
  | 'notifications:configure'
  | 'reports:view'
  | 'audit:view'
  | 'settings:manage';

export type OrderStatus =
  | 'created'
  | 'awaiting_pickup'
  | 'assigned_for_pickup'
  | 'courier_on_the_way'
  | 'picked_up'
  | 'received_at_center'
  | 'inspection_in_progress'
  | 'awaiting_price_approval'
  | 'price_approved'
  | 'awaiting_ironing'
  | 'ironing_in_progress'
  | 'ironing_completed'
  | 'quality_check'
  | 'rework_required'
  | 'packaging'
  | 'ready_for_delivery'
  | 'assigned_for_delivery'
  | 'out_for_delivery'
  | 'delivery_failed'
  | 'delivered'
  | 'cancelled'
  | 'on_hold'
  | 'issue_reported';

export type ServiceType = 'regular' | 'express';

export type FlyerStatus = 'available' | 'reserved' | 'consumed' | 'damaged' | 'cancelled';

export type TicketStatus =
  | 'new'
  | 'under_review'
  | 'assigned'
  | 'in_progress'
  | 'waiting_for_customer'
  | 'resolved'
  | 'closed'
  | 'reopened';

export type TicketCategory =
  | 'pickup_delay'
  | 'delivery_delay'
  | 'missing_clothes'
  | 'quantity_mismatch'
  | 'ironing_quality'
  | 'price_issue'
  | 'representative_issue'
  | 'flyer_issue'
  | 'wallet_issue'
  | 'other';

export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export type WalletTransactionType =
  | 'credit'
  | 'debit'
  | 'refund'
  | 'adjustment'
  | 'order_usage'
  | 'reversal';

export interface AppUser {
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  whatsappPhone?: string;
  city?: string;
  district?: string;
  street?: string;
  building?: string;
  floor?: string;
  apartment?: string;
  profileCompleted?: boolean;
  role: UserRole;
  customPermissions?: Permission[];
  status: 'active' | 'suspended';
  department?: string;
  jobTitle?: string;
  availability?: 'available' | 'busy' | 'offline';
  createdAt: string;
  updatedAt: string;
}

export interface CustomerAddress {
  id: string;
  customerId: string;
  label: string;
  governorate: string;
  city: string;
  district: string;
  street: string;
  building: string;
  floor: string;
  apartment: string;
  landmark?: string;
  phone: string;
  whatsappPhone?: string;
  instructions?: string;
  lat?: number | null;
  lng?: number | null;
  isDefault?: boolean;
  createdAt: string;
}

export interface ClothingItem {
  id: string;
  nameAr: string;
  nameEn?: string;
  category: string;
  description?: string;
  imageUrl?: string;
  regularPrice: number | null; // null means not yet configured by admin (never invent prices!)
  expressSurchargeItem?: number | null;
  active: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItemLine {
  itemId: string;
  nameAr: string;
  quantity: number;
  unitPrice?: number | null;
  conditionNote?: string;
  addedDuringInspection?: boolean;
  reason?: string;
}

export interface PriceBreakdown {
  itemsSubtotal: number;
  expressFee: number;
  additionalCharges: number;
  additionalChargesReason?: string;
  discount: number;
  discountReason?: string;
  finalTotal: number;
  pricingVersion: string;
  currency: string;
  calculatedAt: string;
  calculatedBy: string;
  approvedAt?: string;
  approvedBy?: string;
  approvedByName?: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  idempotencyKey?: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  addressSnapshot: CustomerAddress;
  flyerId: string;
  flyerCode: string;
  serviceType: ServiceType;
  expectedItems: OrderItemLine[];
  actualItems: OrderItemLine[];
  expectedQuantity: number;
  actualQuantity: number;
  collectedQuantity?: number;
  pickupDiscrepancyNote?: string;
  inspectionNotes?: string;
  inspectionPhotos?: string[];
  specialHandling?: string;
  damagedFlag?: boolean;
  proposedPrice?: PriceBreakdown | null;
  approvedPrice?: PriceBreakdown | null;
  paymentCollectedAmount?: number;
  paymentStatus?: 'unpaid' | 'partial' | 'collected';
  pickupRepId?: string | null;
  pickupRepName?: string | null;
  deliveryRepId?: string | null;
  deliveryRepName?: string | null;
  pickupConfirmedAt?: string | null;
  receivedAtCenterAt?: string | null;
  ironingAssignedTo?: string | null;
  ironingAssignedName?: string | null;
  ironingStartedAt?: string | null;
  ironingCompletedAt?: string | null;
  qcEmployeeId?: string | null;
  qcEmployeeName?: string | null;
  qcNotes?: string | null;
  qcPassedAt?: string | null;
  packagingEmployeeId?: string | null;
  packagingEmployeeName?: string | null;
  packedCount?: number | null;
  packagingNotes?: string | null;
  packagedAt?: string | null;
  deliveryOtpHash?: string | null;
  deliveryOtpExpiresAt?: string | null;
  deliveryOtpAttempts?: number;
  deliveryOtpConsumed?: boolean;
  // Separate secure customer-view OTP document lives in orderDeliveryOtps/{orderId}
  deliveredAt?: string | null;
  customerNotes?: string;
  internalNotes?: string;
  areaId?: string | null;
  areaName?: string | null;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface OrderStatusHistoryEntry {
  id: string;
  orderId: string;
  previousStatus: OrderStatus | null;
  newStatus: OrderStatus;
  userId: string;
  userName: string;
  userRole: UserRole;
  reason?: string;
  createdAt: string;
}

export interface FlyerBatch {
  id: string;
  name: string;
  prefix: string;
  totalCount: number;
  availableCount: number;
  reservedCount: number;
  consumedCount: number;
  damagedCount: number;
  cancelledCount: number;
  notes?: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface FlyerRecord {
  id: string;
  code: string;
  qrPayload: string;
  batchId: string;
  batchName: string;
  status: FlyerStatus;
  custodian?: string;
  orderId?: string | null;
  orderNumber?: string | null;
  damagedReason?: string | null;
  issuedAt?: string | null;
  reservedAt?: string | null;
  consumedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FlyerMovement {
  id: string;
  flyerId: string;
  flyerCode: string;
  batchId: string;
  previousStatus: FlyerStatus | null;
  newStatus: FlyerStatus;
  action: 'stock_in' | 'issue' | 'return' | 'reserve' | 'consume' | 'damage' | 'cancel';
  reason: string;
  orderId?: string | null;
  userId: string;
  userName: string;
  createdAt: string;
}

export interface WalletAccount {
  id: string; // customerId
  customerId: string;
  customerName: string;
  customerEmail: string;
  balance: number;
  totalCredits: number;
  totalDebits: number;
  status: 'active' | 'frozen';
  createdAt: string;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  customerId: string;
  customerName: string;
  orderId?: string | null;
  orderNumber?: string | null;
  type: WalletTransactionType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  description: string;
  reason: string;
  referenceKey?: string | null;
  referenceTransactionId?: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export type PaymentMethodType = 'vodafone_cash' | 'instapay' | 'card' | 'wallet';
export type PaymentTopupStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'rejected';

export interface PaymentGatewayStatus {
  configured: boolean;
  cardEnabled: boolean;
  walletEnabled: boolean;
  vodafoneCashEnabled: boolean;
  instapayEnabled: boolean;
  currency: string;
  tokenUnitValue: number | null;
}

export interface PaymentTopup {
  id: string;
  merchantOrderId: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  method: PaymentMethodType;
  amountEgp: number;
  amountCents: number;
  currency: string;
  tokensAmount: number | null;
  tokenUnitValueSnapshot: number | null;
  status: PaymentTopupStatus;
  provider: 'paymob' | 'manual_transfer';
  transferReference?: string | null;
  senderIdentifier?: string | null;
  receiptImage?: string | null;
  reviewedBy?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  providerIntentionId?: string | null;
  providerTransactionId?: string | null;
  walletTransactionId?: string | null;
  failureReason?: string | null;
  paidAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PricingVersion {
  id: string;
  versionCode: string;
  expressFee: number | null;
  notes: string;
  effectiveFrom: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface ServiceArea {
  id: string;
  governorate: string;
  city: string;
  district: string;
  areaName: string;
  active: boolean;
  areaFee?: number | null;
  assignedRepIds: string[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryRoute {
  id: string;
  name: string;
  routeType: 'pickup' | 'delivery';
  areaId: string;
  areaName: string;
  repId: string;
  repName: string;
  orderIds: string[];
  completedOrderIds: string[];
  status: 'planned' | 'active' | 'closed';
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  closedAt?: string | null;
}

export interface ComplaintTicket {
  id: string;
  ticketNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  orderId?: string | null;
  orderNumber?: string | null;
  category: TicketCategory;
  subject: string;
  description: string;
  attachments?: string[];
  priority: TicketPriority;
  status: TicketStatus;
  assignedTo?: string | null;
  assignedName?: string | null;
  escalated?: boolean;
  firstResponseAt?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ComplaintMessage {
  id: string;
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  body: string;
  isInternal: boolean;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: 'order' | 'wallet' | 'complaint' | 'system';
  orderId?: string | null;
  read: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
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
  createdAt: string;
}

export interface SystemSettings {
  companyNameAr: string;
  companyNameEn: string;
  supportPhone: string;
  supportEmail: string;
  currency: string;
  defaultLanguage: 'ar' | 'en';
  timezone: string;
  minOrderPieces: number;
  expressFee: number | null; // configurable — never invented
  tokenUnitValue: number | null; // configurable — never invented
  tokenRulesNote: string;
  activePricingVersion: string;
  otpValidityMinutes: number;
  otpMaxAttempts: number;
  businessHours: string;
  cancellationPolicy: string;
  refundPolicy: string;
  fcmEnabled: boolean;
  smsProviderConfigured: boolean;
  whatsappProviderConfigured: boolean;
  vodafoneCashNumber?: string;
  instapayHandle?: string;
  instapayLink?: string;
  transferInstructions?: string;
  updatedAt: string;
  updatedBy?: string;
}
