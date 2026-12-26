import { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Hand,
  KeyRound,
  MapPin,
  MessageCircle,
  Phone,
  Truck,
} from 'lucide-react';
import { OrderStatusBadge } from '../../components/ui/StatusBadge';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import {
  claimOrderPickupByCourier,
  confirmPickupByCourier,
  transitionOrderStatus,
  verifyDeliveryOtpAndComplete,
} from '../../services/orderService';
import { SERVICE_LABELS } from '../../lib/rbac';
import type {
  AppUser,
  DeliveryRoute,
  OrderRecord,
  ServiceArea,
  SystemSettings,
} from '../../types/domain';

interface CourierPortalProps {
  user: AppUser;
  orders: OrderRecord[];
  routes: DeliveryRoute[];
  areas: ServiceArea[];
  settings: SystemSettings;
  onRefresh: () => void;
  onOpenOrder: (order: OrderRecord) => void;
}

function buildWhatsAppHref(raw: string | undefined | null): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  const intl = digits.startsWith('0') ? `2${digits}` : digits;
  return `https://wa.me/${intl}`;
}

export function CourierPortal({
  user,
  orders,
  routes,
  areas,
  settings,
  onRefresh,
  onOpenOrder,
}: CourierPortalProps) {
  const [pickupQty, setPickupQty] = useState<Record<string, string>>({});
  const [pickupNote, setPickupNote] = useState<Record<string, string>>({});
  const [otpInput, setOtpInput] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const areaIncoming = orders.filter(
    (o) =>
      (o.status === 'awaiting_pickup' || o.status === 'created') && !o.pickupRepId
  );
  const areaClaimedByOther = orders.filter(
    (o) =>
      Boolean(o.pickupRepId) &&
      o.pickupRepId !== user.uid &&
      ['assigned_for_pickup', 'courier_on_the_way'].includes(o.status)
  );
  const pickupTasks = orders.filter(
    (o) =>
      o.pickupRepId === user.uid &&
      ['assigned_for_pickup', 'courier_on_the_way'].includes(o.status)
  );
  const deliveryTasks = orders.filter(
    (o) =>
      o.deliveryRepId === user.uid &&
      ['assigned_for_delivery', 'out_for_delivery'].includes(o.status)
  );
  const completedPickups = orders.filter(
    (o) => o.pickupRepId === user.uid && o.pickupConfirmedAt
  ).length;
  const completedDeliveries = orders.filter(
    (o) => o.deliveryRepId === user.uid && o.status === 'delivered'
  ).length;
  const myRoutes = routes.filter((r) => r.repId === user.uid && r.status !== 'closed');

  const handleClaimPickup = async (order: OrderRecord) => {
    setBusyId(order.id);
    setError(null);
    setSuccess(null);
    try {
      await claimOrderPickupByCourier(order.id);
      setSuccess(`تم قبول الطلب ${order.orderNumber}. أصبحت أنت المندوب المسؤول عن الاستلام.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قبول الطلب.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkOnWay = async (order: OrderRecord, kind: 'pickup' | 'delivery') => {
    setBusyId(order.id);
    setError(null);
    setSuccess(null);
    try {
      await transitionOrderStatus({
        orderId: order.id,
        newStatus: kind === 'pickup' ? 'courier_on_the_way' : 'out_for_delivery',
        actor: user,
        reason: kind === 'pickup' ? 'المندوب في الطريق للاستلام' : 'الطلب خارج للتوصيل',
      });
      setSuccess(`تم تحديث حالة الطلب ${order.orderNumber}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPickup = async (order: OrderRecord) => {
    setBusyId(order.id);
    setError(null);
    setSuccess(null);
    try {
      const qty = Number(pickupQty[order.id] ?? order.expectedQuantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error('يرجى إدخال عدد القطع المستلمة بشكل صحيح.');
      }
      await confirmPickupByCourier({
        orderId: order.id,
        actor: user,
        collectedQuantity: qty,
        expectedQuantity: order.expectedQuantity,
        notes: pickupNote[order.id] ?? '',
      });
      setSuccess(`تم تأكيد استلام الطلب ${order.orderNumber}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تأكيد الاستلام.');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyOtp = async (order: OrderRecord) => {
    setBusyId(order.id);
    setError(null);
    setSuccess(null);
    try {
      await verifyDeliveryOtpAndComplete({
        orderId: order.id,
        otpInput: otpInput[order.id] ?? '',
        actor: user,
        maxAttempts: settings.otpMaxAttempts || 5,
      });
      setSuccess(`تم التحقق من OTP وإتمام تسليم الطلب ${order.orderNumber} بنجاح.`);
      setOtpInput((prev) => ({ ...prev, [order.id]: '' }));
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل التحقق من رمز OTP.');
    } finally {
      setBusyId(null);
    }
  };

  const renderCustomerContact = (order: OrderRecord) => {
    const waHref = buildWhatsAppHref(order.addressSnapshot.whatsappPhone || order.customerPhone);
    return (
      <div className="rounded-lg bg-[#F4F6F9] p-3 text-xs space-y-1.5">
        <div className="flex items-start gap-2 text-slate-700">
          <MapPin className="h-4 w-4 shrink-0 text-[#0D9488] mt-0.5" />
          <span>
            {order.areaName ? <strong>{order.areaName} — </strong> : null}
            {order.addressSnapshot.city} · {order.addressSnapshot.district} —{' '}
            {order.addressSnapshot.street}، مبنى {order.addressSnapshot.building}، دور{' '}
            {order.addressSnapshot.floor}، شقة {order.addressSnapshot.apartment}
            {order.addressSnapshot.landmark ? ` (بجوار: ${order.addressSnapshot.landmark})` : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-4 pt-1">
          <a
            href={`tel:${order.customerPhone}`}
            className="inline-flex items-center gap-1 text-[#0F2540] font-semibold hover:text-[#0D9488] hover:underline"
          >
            <Phone className="h-3.5 w-3.5 text-[#0D9488]" />
            <span className="font-mono" dir="ltr">
              {order.customerPhone}
            </span>
          </a>
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>واتساب</span>
            </a>
          )}
        </div>
        {order.customerNotes && (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
            ملاحظة العميل: {order.customerNotes}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Assigned Areas Banner */}
      {areas.length > 0 && (
        <div className="rounded-xl bg-[#0F2540] text-white px-4 py-3 flex flex-wrap items-center gap-2 text-xs">
          <MapPin className="h-4 w-4 text-teal-300 shrink-0" />
          <span className="font-semibold text-teal-200">مناطقك المسؤولة:</span>
          <span>{areas.map((a) => `${a.city} (${a.areaName})`).join(' · ')}</span>
        </div>
      )}

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-xs text-amber-800">طلبات جديدة بمنطقتك</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-900 tabular-nums">
            {areaIncoming.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">مهام الاستلام الحالية</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F2540] tabular-nums">
            {pickupTasks.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">مهام التوصيل الحالية</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0D9488] tabular-nums">
            {deliveryTasks.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">تسليمات مكتملة</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {completedDeliveries + completedPickups > 0 ? completedDeliveries : 0}
          </p>
        </div>
      </div>

      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Incoming Area Orders (Claimable by area couriers) */}
      {(areaIncoming.length > 0 || areaClaimedByOther.length > 0) && (
        <div className="space-y-3">
          <h2 className="text-base font-bold text-[#0F2540] flex items-center gap-2">
            <BellRing className="h-5 w-5 text-amber-600" />
            <span>طلبات منطقتك الجديدة (بانتظار القبول للاستلام)</span>
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {areaIncoming.map((order) => (
              <div
                key={order.id}
                className="rounded-xl border-2 border-amber-300 bg-white p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenOrder(order)}
                      className="font-mono text-sm font-bold text-[#0F2540] hover:text-[#0D9488] cursor-pointer"
                    >
                      {order.orderNumber}
                    </button>
                    <p className="text-xs font-semibold text-[#0F2540] mt-0.5">
                      العميل: {order.customerName}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {SERVICE_LABELS[order.serviceType]} · المتوقع:{' '}
                      <span className="font-mono font-semibold">{order.expectedQuantity}</span> قطعة
                      · فلاير <span className="font-mono font-semibold">{order.flyerCode}</span>
                    </p>
                  </div>
                  <OrderStatusBadge status={order.status} />
                </div>

                {renderCustomerContact(order)}

                <button
                  type="button"
                  disabled={busyId === order.id}
                  onClick={() => void handleClaimPickup(order)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#0D9488] px-4 text-sm font-bold text-white hover:bg-[#0F766E] disabled:opacity-50 cursor-pointer"
                >
                  <Hand className="h-4 w-4" />
                  <span>قبول الطلب للاستلام</span>
                </button>
              </div>
            ))}

            {areaClaimedByOther.map((order) => (
              <div
                key={order.id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs flex items-center justify-between gap-2"
              >
                <div>
                  <p className="font-mono font-bold text-[#0F2540]">{order.orderNumber}</p>
                  <p className="text-slate-600 mt-0.5">
                    {order.customerName} · {order.areaName || order.addressSnapshot.district}
                  </p>
                </div>
                <span className="rounded-md bg-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                  استلمه: {order.pickupRepName || 'زميل آخر'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Assigned Routes */}
      {myRoutes.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-[#0F2540] mb-3">خطوط السير المسندة</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {myRoutes.map((r) => (
              <div key={r.id} className="rounded-lg bg-[#F4F6F9] p-3 text-xs">
                <p className="font-semibold text-[#0F2540]">
                  {r.name} · {r.routeType === 'pickup' ? 'استلام' : 'توصيل'}
                </p>
                <p className="text-slate-600 mt-0.5">
                  المنطقة: {r.areaName} · {r.orderIds.length} طلبات
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pickup Tasks */}
      <div className="space-y-3">
        <h2 className="text-base font-bold text-[#0F2540] flex items-center gap-2">
          <Truck className="h-5 w-5 text-[#0D9488]" />
          <span>مهام الاستلام المقبولة</span>
        </h2>

        {pickupTasks.length === 0 ? (
          <EmptyState title="لا توجد مهام استلام مسندة إليك حالياً" />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {pickupTasks.map((order) => (
              <div
                key={order.id}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenOrder(order)}
                      className="font-mono text-sm font-bold text-[#0F2540] hover:text-[#0D9488] cursor-pointer"
                    >
                      {order.orderNumber}
                    </button>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {order.customerName} · {SERVICE_LABELS[order.serviceType]} · المتوقع:{' '}
                      <span className="font-mono font-semibold">{order.expectedQuantity}</span> قطعة
                    </p>
                  </div>
                  <OrderStatusBadge status={order.status} />
                </div>

                {renderCustomerContact(order)}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      العدد الفعلي المستلم
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={pickupQty[order.id] ?? String(order.expectedQuantity)}
                      onChange={(e) =>
                        setPickupQty((prev) => ({ ...prev, [order.id]: e.target.value }))
                      }
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-[#0D9488] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      ملاحظة الاستلام أو اختلاف العدد
                    </label>
                    <input
                      type="text"
                      value={pickupNote[order.id] ?? ''}
                      onChange={(e) =>
                        setPickupNote((prev) => ({ ...prev, [order.id]: e.target.value }))
                      }
                      placeholder="اختياري..."
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs focus:border-[#0D9488] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {order.status === 'assigned_for_pickup' && (
                    <button
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => void handleMarkOnWay(order, 'pickup')}
                      className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-[#0F2540] hover:bg-slate-50 cursor-pointer"
                    >
                      في الطريق للاستلام
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === order.id}
                    onClick={() => void handleConfirmPickup(order)}
                    className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white hover:bg-[#0F766E] cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>تأكيد الاستلام</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delivery Tasks with strict OTP Verification */}
      <div className="space-y-3">
        <h2 className="text-base font-bold text-[#0F2540] flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-[#0D9488]" />
          <span>مهام التوصيل والتحقق برمز OTP</span>
        </h2>

        {deliveryTasks.length === 0 ? (
          <EmptyState title="لا توجد مهام توصيل مسندة حالياً" />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {deliveryTasks.map((order) => (
              <div
                key={order.id}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenOrder(order)}
                      className="font-mono text-sm font-bold text-[#0F2540] hover:text-[#0D9488] cursor-pointer"
                    >
                      {order.orderNumber}
                    </button>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {order.customerName} · {order.actualQuantity || order.expectedQuantity} قطعة
                    </p>
                  </div>
                  <OrderStatusBadge status={order.status} />
                </div>

                {renderCustomerContact(order)}

                {order.status === 'assigned_for_delivery' && (
                  <button
                    type="button"
                    disabled={busyId === order.id}
                    onClick={() => void handleMarkOnWay(order, 'delivery')}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 text-xs font-semibold text-[#0F2540] hover:bg-slate-50 cursor-pointer"
                  >
                    بدء التوصيل (خارج للتوصيل)
                  </button>
                )}

                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <label className="block text-xs font-medium text-[#0F2540]">
                    أدخل رمز OTP الذي سيقدمه العميل لتأكيد التسليم
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      dir="ltr"
                      value={otpInput[order.id] ?? ''}
                      onChange={(e) =>
                        setOtpInput((prev) => ({
                          ...prev,
                          [order.id]: e.target.value.replace(/\D/g, ''),
                        }))
                      }
                      placeholder="••••••"
                      className="flex-1 min-h-[44px] rounded-lg border border-slate-300 px-3 text-center font-mono text-lg tracking-widest focus:border-[#0D9488] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busyId === order.id || (otpInput[order.id]?.length ?? 0) !== 6}
                      onClick={() => void handleVerifyOtp(order)}
                      className="min-h-[44px] rounded-lg bg-[#0F2540] px-5 text-xs font-semibold text-white hover:bg-[#163254] disabled:opacity-40 cursor-pointer"
                    >
                      تأكيد التسليم
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
