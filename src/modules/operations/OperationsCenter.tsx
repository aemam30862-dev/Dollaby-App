import { useState } from 'react';
import { CheckCircle2, ImagePlus, Loader2, Plus, ShieldCheck } from 'lucide-react';
import { OrderStatusBadge } from '../../components/ui/StatusBadge';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { formatTokens } from '../../lib/format';
import { hasPermission, SERVICE_LABELS } from '../../lib/rbac';
import {
  approveFinalPrice,
  submitInspectionAndProposal,
  transitionOrderStatus,
  uploadOrderPhoto,
} from '../../services/orderService';
import type {
  AppUser,
  ClothingItem,
  OrderItemLine,
  OrderRecord,
  OrderStatus,
  PriceBreakdown,
  SystemSettings,
} from '../../types/domain';

interface OperationsCenterProps {
  user: AppUser;
  orders: OrderRecord[];
  catalog: ClothingItem[];
  settings: SystemSettings;
  onRefresh: () => void;
  onOpenOrder: (order: OrderRecord) => void;
}

const QUEUES: { id: string; label: string; statuses: OrderStatus[] }[] = [
  { id: 'incoming', label: 'وارد للاستلام', statuses: ['picked_up'] },
  { id: 'inspection', label: 'الفحص الفعلي', statuses: ['received_at_center', 'inspection_in_progress'] },
  { id: 'approval', label: 'اعتماد السعر', statuses: ['awaiting_price_approval'] },
  { id: 'ironing', label: 'الكي', statuses: ['price_approved', 'awaiting_ironing', 'ironing_in_progress', 'rework_required'] },
  { id: 'qc', label: 'مراقبة الجودة', statuses: ['ironing_completed', 'quality_check'] },
  { id: 'packaging', label: 'التغليف والجاهز', statuses: ['packaging', 'ready_for_delivery'] },
];

export function OperationsCenter({
  user,
  orders,
  catalog,
  settings,
  onRefresh,
  onOpenOrder,
}: OperationsCenterProps) {
  const [activeQueue, setActiveQueue] = useState<string>('incoming');
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [actualItems, setActualItems] = useState<OrderItemLine[]>([]);
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [specialHandling, setSpecialHandling] = useState('');
  const [damagedFlag, setDamagedFlag] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [extraCharge, setExtraCharge] = useState('0');
  const [extraReason, setExtraReason] = useState('');
  const [discount, setDiscount] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const canInspect = hasPermission(user.role, 'operations:inspect', user.customPermissions);
  const canApprovePrice = hasPermission(user.role, 'operations:approve_price', user.customPermissions);
  const canIron = hasPermission(user.role, 'ironing:execute', user.customPermissions);
  const canQc = hasPermission(user.role, 'qc:execute', user.customPermissions);
  const canPackage = hasPermission(user.role, 'packaging:execute', user.customPermissions);

  const currentQueueDef = QUEUES.find((q) => q.id === activeQueue) ?? QUEUES[0];
  const queueOrders = orders.filter((o) => currentQueueDef.statuses.includes(o.status));

  const startInspection = (order: OrderRecord) => {
    setSelectedOrder(order);
    const seed =
      order.actualItems.length > 0
        ? order.actualItems
        : order.expectedItems.map((it) => {
            const cat = catalog.find((c) => c.id === it.itemId);
            return {
              ...it,
              unitPrice: it.unitPrice ?? cat?.regularPrice ?? 0,
            };
          });
    setActualItems(seed);
    setInspectionNotes(order.inspectionNotes ?? '');
    setSpecialHandling(order.specialHandling ?? '');
    setDamagedFlag(Boolean(order.damagedFlag));
    setPhotos(order.inspectionPhotos ?? []);
    setExtraCharge(String(order.proposedPrice?.additionalCharges ?? 0));
    setExtraReason(order.proposedPrice?.additionalChargesReason ?? '');
    setDiscount(String(order.proposedPrice?.discount ?? 0));
    setDiscountReason(order.proposedPrice?.discountReason ?? '');
    setError(null);
    setSuccess(null);
  };

  const computeBreakdown = (order: OrderRecord): PriceBreakdown => {
    const itemsSubtotal = Math.round(
      actualItems.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0), 0) * 100
    ) / 100;
    const expressFee =
      order.serviceType === 'express' ? Math.max(0, Number(settings.expressFee ?? 0)) : 0;
    const addAmt = Math.max(0, Number(extraCharge) || 0);
    const discAmt = Math.max(0, Number(discount) || 0);
    const finalTotal = Math.max(0, Math.round((itemsSubtotal + expressFee + addAmt - discAmt) * 100) / 100);

    return {
      itemsSubtotal,
      expressFee,
      additionalCharges: addAmt,
      additionalChargesReason: extraReason.trim(),
      discount: discAmt,
      discountReason: discountReason.trim(),
      finalTotal,
      pricingVersion: settings.activePricingVersion || 'v1',
      currency: 'توكن',
      calculatedAt: new Date().toISOString(),
      calculatedBy: user.uid,
    };
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file || !selectedOrder) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const url = await uploadOrderPhoto(selectedOrder.id, file);
      setPhotos((prev) => [...prev, url]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الصورة.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleQuickTransition = async (order: OrderRecord, status: OrderStatus, reasonText: string) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await transitionOrderStatus({
        orderId: order.id,
        newStatus: status,
        actor: user,
        reason: reasonText,
      });
      setSuccess(`تم تحديث الطلب ${order.orderNumber}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitInspection = async () => {
    if (!selectedOrder) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const breakdown = computeBreakdown(selectedOrder);
      await submitInspectionAndProposal({
        orderId: selectedOrder.id,
        actor: user,
        actualItems,
        inspectionNotes,
        specialHandling,
        damagedFlag,
        photos,
        proposedPrice: breakdown,
      });
      setSuccess('تم حفظ الفحص الفعلي وإرسال السعر المقترح للاعتماد.');
      setSelectedOrder(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الفحص.');
    } finally {
      setBusy(false);
    }
  };

  const handleApprovePrice = async (order: OrderRecord, breakdown: PriceBreakdown) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await approveFinalPrice({
        orderId: order.id,
        actor: user,
        priceBreakdown: breakdown,
        reason: 'اعتماد السعر النهائي بعد مراجعة الفحص الفعلي',
      });
      setSuccess(`تم اعتماد السعر النهائي للطلب ${order.orderNumber}.`);
      setSelectedOrder(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد السعر.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Stage Queues */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-4">
        {QUEUES.map((q) => {
          const count = orders.filter((o) => q.statuses.includes(o.status)).length;
          const active = activeQueue === q.id;
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setActiveQueue(q.id);
                setSelectedOrder(null);
              }}
              className={`min-h-[40px] inline-flex items-center gap-2 rounded-lg px-4 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0F2540] text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:border-[#0D9488]'
              }`}
            >
              <span>{q.label}</span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  active ? 'text-teal-300' : 'text-slate-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Inspection Editor Drawer/Panel */}
      {selectedOrder && (
        <div className="rounded-2xl border border-[#0D9488] bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-bold text-[#0F2540]">
                فحص فعلي وحساب سعر —{' '}
                <span className="font-mono">{selectedOrder.orderNumber}</span>
              </h3>
              <p className="text-xs text-slate-500">
                الكمية الأصلية المطلوبة من العميل محفوظة ولن تُستبدل: {selectedOrder.expectedQuantity} قطعة
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedOrder(null)}
              className="text-xs font-medium text-slate-500 hover:text-[#0F2540] cursor-pointer"
            >
              إغلاق
            </button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F2540]">الأصناف الفعلية المستلمة</span>
              <button
                type="button"
                onClick={() =>
                  setActualItems((prev) => [
                    ...prev,
                    {
                      itemId: `extra-${Date.now()}`,
                      nameAr: 'صنف إضافي',
                      quantity: 1,
                      unitPrice: 0,
                      addedDuringInspection: true,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0D9488] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة صنف</span>
              </button>
            </div>

            {actualItems.map((it, idx) => (
              <div key={`${it.itemId}-${idx}`} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={it.nameAr}
                  onChange={(e) =>
                    setActualItems((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, nameAr: e.target.value } : row))
                    )
                  }
                  className="col-span-4 min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs"
                />
                <input
                  type="number"
                  min={0}
                  value={it.quantity}
                  onChange={(e) =>
                    setActualItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, quantity: Number(e.target.value) } : row
                      )
                    )
                  }
                  placeholder="الكمية"
                  className="col-span-2 min-h-[38px] rounded-lg border border-slate-300 px-2 text-center font-mono text-xs"
                />
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={it.unitPrice ?? 0}
                  onChange={(e) =>
                    setActualItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, unitPrice: Number(e.target.value) } : row
                      )
                    )
                  }
                  placeholder="سعر القطعة"
                  className="col-span-3 min-h-[38px] rounded-lg border border-slate-300 px-2 text-center font-mono text-xs"
                />
                <input
                  type="text"
                  value={it.conditionNote ?? ''}
                  onChange={(e) =>
                    setActualItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, conditionNote: e.target.value } : row
                      )
                    )
                  }
                  placeholder="حالة القطعة"
                  className="col-span-3 min-h-[38px] rounded-lg border border-slate-300 px-2 text-xs"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">رسوم إضافية</label>
              <input
                type="number"
                min={0}
                value={extraCharge}
                onChange={(e) => setExtraCharge(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">سبب الرسوم الإضافية</label>
              <input
                type="text"
                value={extraReason}
                onChange={(e) => setExtraReason(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">خصم معتمد</label>
              <input
                type="number"
                min={0}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">سبب الخصم</label>
              <input
                type="text"
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <textarea
              rows={2}
              value={inspectionNotes}
              onChange={(e) => setInspectionNotes(e.target.value)}
              placeholder="ملاحظات الفحص..."
              className="rounded-lg border border-slate-300 p-2.5 text-xs"
            />
            <textarea
              rows={2}
              value={specialHandling}
              onChange={(e) => setSpecialHandling(e.target.value)}
              placeholder="تعليمات عناية خاصة..."
              className="rounded-lg border border-slate-300 p-2.5 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={damagedFlag}
                  onChange={(e) => setDamagedFlag(e.target.checked)}
                />
                <span>توجد قطعة متضررة</span>
              </label>

              <label className="inline-flex items-center gap-1.5 font-medium text-[#0D9488] cursor-pointer">
                {uploadingPhoto ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ImagePlus className="h-4 w-4" />
                )}
                <span>رفع صورة فحص ({photos.length})</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => void handlePhotoUpload(e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-sm font-bold text-[#0F2540]">
                الإجمالي: {formatTokens(computeBreakdown(selectedOrder).finalTotal)}
              </span>

              <button
                type="button"
                disabled={busy}
                onClick={handleSubmitInspection}
                className="min-h-[40px] rounded-lg border border-[#0F2540] px-4 text-xs font-semibold text-[#0F2540] hover:bg-slate-50 cursor-pointer"
              >
                حفظ وإرسال للاعتماد
              </button>

              {canApprovePrice && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleApprovePrice(selectedOrder, computeBreakdown(selectedOrder))}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white hover:bg-[#0F766E] cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>اعتماد السعر النهائي</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Queue Orders Grid */}
      {queueOrders.length === 0 ? (
        <EmptyState title={`لا توجد طلبات في مرحلة "${currentQueueDef.label}" حالياً`} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {queueOrders.map((order) => (
            <div
              key={order.id}
              className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4"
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
                  <p className="text-xs text-slate-600 mt-1">
                    {order.customerName} · {SERVICE_LABELS[order.serviceType]} · فلاير{' '}
                    <span className="font-mono">{order.flyerCode}</span>
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    متوقع: {order.expectedQuantity} · فعلي: {order.actualQuantity || '—'}
                    {order.proposedPrice
                      ? ` · مقترح: ${formatTokens(order.proposedPrice.finalTotal)}`
                      : ''}
                  </p>
                </div>
                <OrderStatusBadge status={order.status} />
              </div>

              {order.pickupDiscrepancyNote && (
                <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                  {order.pickupDiscrepancyNote}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                {order.status === 'picked_up' && canInspect && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuickTransition(order, 'received_at_center', 'تأكيد استلام الملابس في مركز التشغيل')}
                    className="min-h-[38px] rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white cursor-pointer"
                  >
                    تأكيد الوصول للمركز
                  </button>
                )}

                {(order.status === 'received_at_center' || order.status === 'inspection_in_progress') && canInspect && (
                  <button
                    type="button"
                    onClick={() => startInspection(order)}
                    className="min-h-[38px] rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white cursor-pointer"
                  >
                    فتح الفحص الفعلي
                  </button>
                )}

                {order.status === 'awaiting_price_approval' && canApprovePrice && order.proposedPrice && (
                  <>
                    <button
                      type="button"
                      onClick={() => startInspection(order)}
                      className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs font-medium text-[#0F2540] cursor-pointer"
                    >
                      مراجعة
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleApprovePrice(order, order.proposedPrice!)}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>اعتماد السعر</span>
                    </button>
                  </>
                )}

                {(order.status === 'price_approved' || order.status === 'awaiting_ironing' || order.status === 'rework_required') && canIron && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuickTransition(order, 'ironing_in_progress', 'بدء عملية الكي')}
                    className="min-h-[38px] rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white cursor-pointer"
                  >
                    بدء الكي
                  </button>
                )}

                {order.status === 'ironing_in_progress' && canIron && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuickTransition(order, 'ironing_completed', 'اكتمال الكي')}
                    className="min-h-[38px] rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white cursor-pointer"
                  >
                    إنهاء الكي
                  </button>
                )}

                {order.status === 'ironing_completed' && canQc && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuickTransition(order, 'quality_check', 'بدء فحص الجودة')}
                    className="min-h-[38px] rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white cursor-pointer"
                  >
                    بدء فحص الجودة
                  </button>
                )}

                {order.status === 'quality_check' && canQc && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleQuickTransition(order, 'packaging', 'اجتياز فحص الجودة')}
                      className="min-h-[38px] rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white cursor-pointer"
                    >
                      اعتماد الجودة
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleQuickTransition(order, 'rework_required', 'رفض الجودة وإرجاع لإعادة الكي')}
                      className="min-h-[38px] rounded-lg border border-rose-300 px-4 text-xs font-semibold text-rose-700 cursor-pointer"
                    >
                      إعادة كي
                    </button>
                  </>
                )}

                {order.status === 'packaging' && canPackage && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuickTransition(order, 'ready_for_delivery', 'اكتمال التغليف والجاهزية للتوصيل')}
                    className="min-h-[38px] rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white cursor-pointer"
                  >
                    إنهاء التغليف (جاهز للتوصيل)
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
