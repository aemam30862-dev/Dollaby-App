import { useEffect, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { OrderStatusBadge } from '../ui/StatusBadge';
import { BannerNotice } from '../ui/EmptyState';
import { formatDateTime, formatTokens } from '../../lib/format';
import {
  ALLOWED_ORDER_TRANSITIONS,
  hasPermission,
  ORDER_STATUS_LABELS,
  ROLE_LABELS,
  SERVICE_LABELS,
} from '../../lib/rbac';
import {
  fetchCustomerDeliveryOtp,
  fetchOrderHistory,
  generateOrderDeliveryOtp,
  transitionOrderStatus,
} from '../../services/orderService';
import type {
  AppUser,
  OrderRecord,
  OrderStatus,
  OrderStatusHistoryEntry,
  SystemSettings,
} from '../../types/domain';

interface OrderDetailDrawerProps {
  order: OrderRecord | null;
  user: AppUser;
  settings: SystemSettings;
  onClose: () => void;
  onOrderUpdated: () => void;
}

export function OrderDetailDrawer({
  order,
  user,
  settings,
  onClose,
  onOrderUpdated,
}: OrderDetailDrawerProps) {
  const [history, setHistory] = useState<OrderStatusHistoryEntry[]>([]);
  const [customerOtp, setCustomerOtp] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const isCustomer = user.role === 'customer';
  const canTransition = hasPermission(user.role, 'orders:transition', user.customPermissions);
  const canGenerateOtp =
    hasPermission(user.role, 'orders:assign_courier', user.customPermissions) ||
    hasPermission(user.role, 'operations:approve_price', user.customPermissions) ||
    user.role === 'super_admin';

  useEffect(() => {
    if (!order) return;
    setError(null);
    setSuccess(null);
    setCustomerOtp(null);
    void fetchOrderHistory(order.id).then(setHistory).catch(() => setHistory([]));

    // Only the owning customer may read the plaintext OTP code. Couriers NEVER see it.
    if (user.uid === order.customerId && !order.deliveryOtpConsumed) {
      void fetchCustomerDeliveryOtp(order.id)
        .then(setCustomerOtp)
        .catch(() => setCustomerOtp(null));
    }
  }, [order, user.uid]);

  if (!order) return null;

  const allowedNext = ALLOWED_ORDER_TRANSITIONS[order.status].filter(
    (st) => st !== 'delivered' // Delivered requires strict OTP verification!
  );

  const handleTransition = async (newStatus: OrderStatus) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await transitionOrderStatus({
        orderId: order.id,
        newStatus,
        actor: user,
        reason: reason.trim() || `تغيير الحالة إلى ${ORDER_STATUS_LABELS[newStatus]}`,
      });
      setReason('');
      setSuccess(`تم تحديث حالة الطلب إلى "${ORDER_STATUS_LABELS[newStatus]}".`);
      onOrderUpdated();
      const updatedHist = await fetchOrderHistory(order.id);
      setHistory(updatedHist);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateOtp = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await generateOrderDeliveryOtp(order.id, settings, user);
      setSuccess(`تم إصدار رمز OTP جديد للعميل صالح حتى ${formatDateTime(res.expiresAt)}.`);
      onOrderUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إصدار رمز التحقق.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-2xl h-full overflow-y-auto bg-white shadow-2xl flex flex-col">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-mono text-lg font-bold text-[#0F2540]">
                {order.orderNumber}
              </h2>
              <OrderStatusBadge status={order.status} />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {SERVICE_LABELS[order.serviceType]} · {formatDateTime(order.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق تفاصيل الطلب"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 text-sm">
          {error && <BannerNotice tone="error" message={error} />}
          {success && <BannerNotice tone="success" message={success} />}

          {/* Customer-only OTP display */}
          {user.uid === order.customerId && customerOtp && !order.deliveryOtpConsumed && (
            <div className="rounded-xl border border-[#0D9488]/30 bg-[#F0FDFA] p-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <KeyRound className="h-5 w-5 text-[#0D9488] shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-[#0F2540]">
                    رمز تأكيد الاستلام النهائي (OTP)
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    سلّم هذا الرمز لمندوب التوصيل فقط عند استلام الملابس.
                  </p>
                </div>
              </div>
              <span className="font-mono text-2xl font-bold tracking-widest text-[#0F2540] tabular-nums">
                {customerOtp}
              </span>
            </div>
          )}

          {/* Customer & Address & Flyer */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-[#F4F6F9] p-4">
            <div>
              <p className="text-xs text-slate-500">العميل</p>
              <p className="font-semibold text-[#0F2540] mt-0.5">{order.customerName}</p>
              <p className="font-mono text-xs text-slate-600 mt-0.5" dir="ltr">
                {order.customerPhone}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">الفلاير المحجوز</p>
              <p className="font-mono font-semibold text-[#0F2540] mt-0.5">
                {order.flyerCode}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {order.status === 'delivered' ? 'تم الاستهلاك النهائي' : 'محجوز لهذا الطلب'}
              </p>
            </div>
            <div className="sm:col-span-2 pt-3 border-t border-slate-200">
              <p className="text-xs text-slate-500">عنوان الاستلام والتوصيل</p>
              <p className="text-sm text-[#0F2540] mt-0.5 leading-relaxed">
                {order.addressSnapshot.governorate} · {order.addressSnapshot.city} ·{' '}
                {order.addressSnapshot.district} — {order.addressSnapshot.street}، مبنى{' '}
                {order.addressSnapshot.building}، دور {order.addressSnapshot.floor}، شقة{' '}
                {order.addressSnapshot.apartment}
                {order.addressSnapshot.landmark ? ` (بجوار ${order.addressSnapshot.landmark})` : ''}
              </p>
            </div>
          </div>

          {/* Requested vs Actual Items */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-[#0F2540]">الأصناف المطلوبة</h3>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {order.expectedQuantity} قطعة
                </span>
              </div>
              <ul className="space-y-1.5 text-xs">
                {order.expectedItems.map((it, idx) => (
                  <li key={`${it.itemId}-${idx}`} className="flex justify-between">
                    <span>{it.nameAr}</span>
                    <span className="font-mono tabular-nums">{it.quantity}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-[#0F2540]">الفحص الفعلي بالمركز</h3>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {order.actualQuantity || 0} قطعة
                </span>
              </div>
              {order.actualItems.length === 0 ? (
                <p className="text-xs text-slate-400">لم يتم الفحص الفعلي بعد.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {order.actualItems.map((it, idx) => (
                    <li key={`${it.itemId}-${idx}`} className="flex justify-between gap-2">
                      <span>
                        {it.nameAr}
                        {it.conditionNote ? ` (${it.conditionNote})` : ''}
                      </span>
                      <span className="font-mono tabular-nums">{it.quantity}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Pricing Breakdown */}
          <div className="rounded-xl border border-slate-200 p-4">
            <h3 className="text-sm font-semibold text-[#0F2540] mb-3">التكلفة بالتوكنز</h3>
            {order.approvedPrice ? (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">مجموع القطع الفعلية</span>
                  <span className="font-mono tabular-nums">
                    {formatTokens(order.approvedPrice.itemsSubtotal)}
                  </span>
                </div>
                {order.approvedPrice.expressFee > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">رسوم خدمة إكسبريس</span>
                    <span className="font-mono tabular-nums">
                      {formatTokens(order.approvedPrice.expressFee)}
                    </span>
                  </div>
                )}
                {order.approvedPrice.additionalCharges > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      رسوم إضافية {order.approvedPrice.additionalChargesReason ? `(${order.approvedPrice.additionalChargesReason})` : ''}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatTokens(order.approvedPrice.additionalCharges)}
                    </span>
                  </div>
                )}
                {order.approvedPrice.discount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>خصم {order.approvedPrice.discountReason ? `(${order.approvedPrice.discountReason})` : ''}</span>
                    <span className="font-mono tabular-nums">
                      -{formatTokens(order.approvedPrice.discount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-2.5 text-sm font-bold text-[#0F2540]">
                  <span>الإجمالي النهائي المعتمد</span>
                  <span className="font-mono tabular-nums text-[#0D9488]">
                    {formatTokens(order.approvedPrice.finalTotal)}
                  </span>
                </div>
                {!isCustomer && order.approvedPrice.approvedByName && (
                  <p className="text-[11px] text-slate-500 pt-1">
                    اعتمد بواسطة {order.approvedPrice.approvedByName} في{' '}
                    {formatDateTime(order.approvedPrice.approvedAt)}
                  </p>
                )}
              </div>
            ) : order.paymentCollectedAmount && order.paymentCollectedAmount > 0 ? (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-[#0F2540] font-semibold">
                  <span>تم الخصم عند إرسال الطلب</span>
                  <span className="font-mono text-[#0D9488]">
                    {formatTokens(order.paymentCollectedAmount)}
                  </span>
                </div>
                {order.areaName && (
                  <p className="text-slate-500">
                    المنطقة: <span className="font-medium text-[#0F2540]">{order.areaName}</span>
                  </p>
                )}
                <p className="text-slate-500">
                  تم إشعار الإدارة ومندوبي المنطقة لاستلام الفلاير ومراجعة العدد الفعلي بالمركز.
                </p>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-slate-600">
                سيتم تحديد التكلفة النهائية بعد استلام الملابس وفحصها داخل مركز تشغيل دولابي.
              </p>
            )}
          </div>

          {/* Pickup / Ops / Delivery Assignments */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs rounded-xl border border-slate-200 p-4">
            <div>
              <p className="text-slate-500">مندوب الاستلام</p>
              <p className="font-medium text-[#0F2540] mt-0.5">
                {order.pickupRepName || 'لم يُعيّن بعد'}
              </p>
              {order.pickupConfirmedAt && (
                <p className="text-slate-500 mt-0.5">
                  تأكيد الاستلام: {formatDateTime(order.pickupConfirmedAt)}
                </p>
              )}
            </div>
            <div>
              <p className="text-slate-500">مندوب التوصيل</p>
              <p className="font-medium text-[#0F2540] mt-0.5">
                {order.deliveryRepName || 'لم يُعيّن بعد'}
              </p>
              {order.deliveredAt && (
                <p className="text-emerald-700 mt-0.5">
                  تم التسليم: {formatDateTime(order.deliveredAt)}
                </p>
              )}
            </div>
            {order.pickupDiscrepancyNote && !isCustomer && (
              <div className="sm:col-span-2 rounded-lg bg-amber-50 border border-amber-200 p-3 text-amber-900">
                {order.pickupDiscrepancyNote}
              </div>
            )}
          </div>

          {/* Staff Inspection Photos */}
          {order.inspectionPhotos && order.inspectionPhotos.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-[#0F2540] mb-2">صور الفحص</h3>
              <div className="grid grid-cols-3 gap-2">
                {order.inspectionPhotos.map((url, idx) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200">
                    <img src={url} alt={`صورة فحص ${idx + 1}`} className="h-24 w-full object-cover" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Notes (Internal notes strictly hidden from customers!) */}
          {(order.customerNotes || (!isCustomer && order.inspectionNotes)) && (
            <div className="space-y-2 text-xs">
              {order.customerNotes && (
                <div className="rounded-lg border border-slate-200 p-3">
                  <p className="font-semibold text-[#0F2540] mb-1">ملاحظات العميل</p>
                  <p className="text-slate-600">{order.customerNotes}</p>
                </div>
              )}
              {!isCustomer && order.inspectionNotes && (
                <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-3">
                  <p className="font-semibold text-[#0F2540] mb-1">ملاحظات الفحص الداخلية</p>
                  <p className="text-slate-700">{order.inspectionNotes}</p>
                </div>
              )}
            </div>
          )}

          {/* Authorized Staff Transition Controls */}
          {(canTransition || canGenerateOtp) && (
            <div className="rounded-xl border border-slate-200 bg-[#F4F6F9] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-xs font-semibold text-[#0F2540]">إجراءات حالة الطلب</h3>
                {canGenerateOtp &&
                  !order.deliveryOtpConsumed &&
                  (order.status === 'ready_for_delivery' ||
                    order.status === 'assigned_for_delivery' ||
                    order.status === 'out_for_delivery') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGenerateOtp}
                      className="rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0F766E] cursor-pointer"
                    >
                      {order.deliveryOtpHash ? 'إعادة إصدار رمز OTP' : 'إصدار رمز OTP للتوصيل'}
                    </button>
                  )}
              </div>

              {canTransition && allowedNext.length > 0 && (
                <>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="سبب التحديث أو ملاحظة (اختياري)..."
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs focus:border-[#0D9488] focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-2">
                    {allowedNext.map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={busy}
                        onClick={() => handleTransition(st)}
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-[#0F2540] hover:border-[#0D9488] hover:text-[#0D9488] disabled:opacity-50 cursor-pointer"
                      >
                        {ORDER_STATUS_LABELS[st]}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Status Timeline */}
          <div>
            <h3 className="text-sm font-semibold text-[#0F2540] mb-3">السجل الزمني للطلب</h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400">لا توجد أحداث إضافية مسجلة.</p>
            ) : (
              <ol className="space-y-3 border-s-2 border-slate-200 ps-4">
                {history.map((h) => (
                  <li key={h.id} className="relative text-xs">
                    <span
                      aria-hidden="true"
                      className="absolute -start-[21px] top-1 h-2.5 w-2.5 rounded-full bg-[#0D9488]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F2540]">
                        {ORDER_STATUS_LABELS[h.newStatus]}
                      </span>
                      <span className="text-slate-400 font-mono text-[11px]">
                        {formatDateTime(h.createdAt)}
                      </span>
                    </div>
                    <p className="text-slate-500 mt-0.5">
                      {h.userName} ({ROLE_LABELS[h.userRole]})
                      {h.reason ? ` — ${h.reason}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
