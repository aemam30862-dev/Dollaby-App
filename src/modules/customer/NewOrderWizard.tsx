import { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Coins,
  Loader2,
  MapPin,
  Minus,
  Plus,
  QrCode,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import { QrScannerModal } from '../../components/qr/QrScannerModal';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { formatTokens } from '../../lib/format';
import { createOrderAtomic, validateFlyerCode } from '../../services/orderService';
import type {
  AppUser,
  ClothingItem,
  CustomerAddress,
  OrderItemLine,
  OrderRecord,
  ServiceArea,
  ServiceType,
  SystemSettings,
  WalletAccount,
} from '../../types/domain';

interface NewOrderWizardProps {
  user: AppUser;
  catalog: ClothingItem[];
  addresses: CustomerAddress[];
  areas: ServiceArea[];
  wallet: WalletAccount | null;
  settings: SystemSettings;
  onOrderCreated: (order: OrderRecord) => void;
  onGoToAddresses: () => void;
  onGoToWallet: () => void;
}

export function NewOrderWizard({
  user,
  catalog,
  addresses,
  areas,
  wallet,
  settings,
  onOrderCreated,
  onGoToAddresses,
  onGoToWallet,
}: NewOrderWizardProps) {
  const activeCatalog = useMemo(
    () =>
      catalog
        .filter((item) => item.active)
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [catalog]
  );
  const activeAreas = useMemo(() => areas.filter((a) => a.active), [areas]);

  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [serviceType, setServiceType] = useState<ServiceType>('regular');
  const [selectedAreaId, setSelectedAreaId] = useState<string>(activeAreas[0]?.id || '');
  const [flyerInput, setFlyerInput] = useState('');
  const [flyerCheck, setFlyerCheck] = useState<{
    checked: boolean;
    valid: boolean;
    message: string;
    code?: string;
  } | null>(null);
  const [checkingFlyer, setCheckingFlyer] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string>(
    addresses.find((a) => a.isDefault)?.id || addresses[0]?.id || ''
  );
  const [notes, setNotes] = useState('');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() =>
    `ord-${user.uid.slice(0, 6)}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );

  const selectedItems: OrderItemLine[] = useMemo(
    () =>
      activeCatalog
        .filter((item) => (quantities[item.id] ?? 0) > 0)
        .map((item) => ({
          itemId: item.id,
          nameAr: item.nameAr,
          quantity: quantities[item.id],
          unitPrice: item.regularPrice,
        })),
    [activeCatalog, quantities]
  );

  const totalPieces = selectedItems.reduce((sum, i) => sum + i.quantity, 0);
  const minPieces = Math.max(3, settings.minOrderPieces || 3);
  const selectedAddress = addresses.find((a) => a.id === selectedAddressId) ?? null;
  const selectedArea = activeAreas.find((a) => a.id === selectedAreaId) ?? null;

  const missingPrices = selectedItems.filter(
    (i) => i.unitPrice === null || i.unitPrice === undefined
  );
  const itemsTokensSubtotal =
    missingPrices.length === 0
      ? Math.round(
          selectedItems.reduce((sum, i) => sum + (i.unitPrice ?? 0) * i.quantity, 0) * 100
        ) / 100
      : null;
  const expressMissing =
    serviceType === 'express' && (settings.expressFee === null || settings.expressFee === undefined);
  const expressFeeTokens =
    serviceType === 'express' && !expressMissing ? Math.max(0, Number(settings.expressFee ?? 0)) : 0;
  const totalTokensRequired =
    itemsTokensSubtotal !== null && !expressMissing
      ? Math.round((itemsTokensSubtotal + expressFeeTokens) * 100) / 100
      : null;
  const currentBalance = Math.round(Number(wallet?.balance ?? 0) * 100) / 100;
  const hasEnoughTokens =
    totalTokensRequired !== null && currentBalance >= totalTokensRequired;
  const remainingAfterOrder =
    totalTokensRequired !== null
      ? Math.round((currentBalance - totalTokensRequired) * 100) / 100
      : null;

  const adjustQty = (id: string, delta: number) => {
    setQuantities((prev) => {
      const next = Math.max(0, (prev[id] ?? 0) + delta);
      return { ...prev, [id]: next };
    });
  };

  const handleCheckFlyer = async (overrideCode?: string) => {
    const code = (overrideCode ?? flyerInput).trim();
    if (!code) return;
    setCheckingFlyer(true);
    setFlyerCheck(null);
    setError(null);
    try {
      const res = await validateFlyerCode(code);
      setFlyerCheck({ checked: true, valid: res.valid, message: res.message, code: res.code });
    } catch (err) {
      setFlyerCheck({
        checked: true,
        valid: false,
        message: err instanceof Error ? err.message : 'تعذر التحقق من كود الفلاير.',
      });
    } finally {
      setCheckingFlyer(false);
    }
  };

  const handleSubmitOrder = async () => {
    setError(null);
    if (totalPieces < minPieces) {
      setError(`الحد الأدنى للطلب هو ${minPieces} قطع.`);
      return;
    }
    if (missingPrices.length > 0 || expressMissing) {
      setError('أسعار بعض الأصناف أو خدمة الإكسبريس غير محددة بالتوكن بعد من الإدارة.');
      return;
    }
    if (!hasEnoughTokens) {
      setError(
        `رصيد التوكنز غير كافٍ. المطلوب ${formatTokens(totalTokensRequired)} ورصيدك ${formatTokens(currentBalance)}.`
      );
      return;
    }
    if (!flyerCheck?.valid) {
      setError('يجب إدخال أو مسح كود فلاير صالح ومتاح قبل تأكيد الطلب.');
      return;
    }
    if (!selectedArea) {
      setError('يرجى اختيار منطقة الخدمة لإرسال الطلب لمندوب منطقتك.');
      return;
    }
    if (!selectedAddress) {
      setError('يرجى اختيار عنوان الاستلام.');
      return;
    }

    setSubmitting(true);
    try {
      const order = await createOrderAtomic({
        actor: user,
        items: selectedItems,
        serviceType,
        areaId: selectedArea.id,
        address: selectedAddress,
        flyerCode: flyerCheck.code || flyerInput,
        customerNotes: notes,
        minOrderPieces: minPieces,
        idempotencyKey,
      });
      onOrderCreated(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء إنشاء الطلب.');
    } finally {
      setSubmitting(false);
    }
  };

  if (activeCatalog.length === 0) {
    return (
      <EmptyState
        title="كتالوج الملابس غير مهيأ بعد"
        description="لم تقم إدارة دولابي بإضافة أصناف الملابس في قاعدة البيانات حتى الآن. بمجرد إضافتها من لوحة الكتالوج ستظهر هنا تلقائياً."
      />
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Live Token Balance Bar */}
      <div className="rounded-xl bg-[#0F2540] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs sm:text-sm">
          <Coins className="h-4 w-4 text-teal-300 shrink-0" />
          <span>رصيد محفظتك الحالي:</span>
          <span className="font-mono font-bold text-teal-300">{formatTokens(currentBalance)}</span>
        </div>
        <button
          type="button"
          onClick={onGoToWallet}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F766E] cursor-pointer"
        >
          <Wallet className="h-3.5 w-3.5" />
          <span>شحن التوكنز</span>
        </button>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-white p-2">
        {[
          { n: 1 as const, label: '1. محتويات الفلاير' },
          { n: 2 as const, label: '2. سكان الفلاير والمنطقة' },
          { n: 3 as const, label: '3. الخصم والإرسال' },
        ].map((s) => (
          <button
            key={s.n}
            type="button"
            onClick={() => {
              if (s.n === 2 && totalPieces < minPieces) return;
              if (
                s.n === 3 &&
                (totalPieces < minPieces || !flyerCheck?.valid || !selectedArea || !selectedAddress)
              ) {
                return;
              }
              setStep(s.n);
            }}
            className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              step === s.n ? 'bg-[#0F2540] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}

      {/* Step 1: Catalog Selection */}
      {step === 1 && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div>
              <h2 className="text-base font-bold text-[#0F2540]">حدد محتويات الفلاير</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                الحد الأدنى <span className="font-mono font-semibold">{minPieces}</span> قطع ·
                المحدد:{' '}
                <span
                  className={`font-mono font-bold tabular-nums ${
                    totalPieces >= minPieces ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {totalPieces}
                </span>
                {totalTokensRequired !== null && (
                  <>
                    {' · '}التكلفة:{' '}
                    <span className="font-mono font-bold text-[#0D9488]">
                      {formatTokens(totalTokensRequired)}
                    </span>
                  </>
                )}
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-[#F4F6F9] p-1">
              <button
                type="button"
                onClick={() => setServiceType('regular')}
                className={`min-h-[36px] rounded-md px-3 text-xs font-medium cursor-pointer ${
                  serviceType === 'regular' ? 'bg-white text-[#0F2540] shadow-xs' : 'text-slate-600'
                }`}
              >
                خدمة عادية
              </button>
              <button
                type="button"
                onClick={() => setServiceType('express')}
                className={`min-h-[36px] rounded-md px-3 text-xs font-medium cursor-pointer ${
                  serviceType === 'express' ? 'bg-[#0D9488] text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                إكسبريس
                {settings.expressFee !== null && settings.expressFee > 0
                  ? ` (+${formatTokens(settings.expressFee)})`
                  : ''}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeCatalog.map((item) => {
              const qty = quantities[item.id] ?? 0;
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border bg-white p-4 flex flex-col justify-between transition-colors ${
                    qty > 0 ? 'border-[#0D9488]' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.nameAr}
                        className="h-14 w-14 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="h-14 w-14 rounded-lg bg-[#F4F6F9] border border-slate-200 flex items-center justify-center text-xs font-bold text-[#0F2540] shrink-0">
                        {item.nameAr.slice(0, 2)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-[#0F2540] truncate">
                        {item.nameAr}
                      </h3>
                      <p className="text-[11px] font-mono font-bold text-[#0D9488] mt-0.5">
                        {item.regularPrice !== null ? formatTokens(item.regularPrice) : 'السعر غير محدد'}
                      </p>
                      {item.description && (
                        <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                          {item.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between pt-3 border-t border-slate-100">
                    <span className="text-[11px] text-slate-500">
                      {qty > 0 && item.regularPrice !== null
                        ? formatTokens(item.regularPrice * qty)
                        : 'العدد'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => adjustQty(item.id, -1)}
                        disabled={qty === 0}
                        aria-label={`إنقاص ${item.nameAr}`}
                        className="h-8 w-8 rounded-lg border border-slate-300 flex items-center justify-center text-[#0F2540] disabled:opacity-30 cursor-pointer"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="font-mono text-sm font-bold w-6 text-center tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(item.id, 1)}
                        aria-label={`زيادة ${item.nameAr}`}
                        className="h-8 w-8 rounded-lg bg-[#0F2540] text-white flex items-center justify-center hover:bg-[#163254] cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {missingPrices.length > 0 && (
            <BannerNotice
              tone="warning"
              message={`لم تحدد الإدارة سعر التوكن لبعض الأصناف المختارة: ${missingPrices.map((i) => i.nameAr).join('، ')}.`}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs sm:text-sm text-[#0F2540]">
              إجمالي الطلب:{' '}
              <span className="font-mono font-bold text-[#0D9488]">
                {totalTokensRequired !== null ? formatTokens(totalTokensRequired) : '—'}
              </span>
            </div>
            <button
              type="button"
              disabled={totalPieces < minPieces || missingPrices.length > 0 || expressMissing}
              onClick={() => setStep(2)}
              className="min-h-[44px] rounded-lg bg-[#0F2540] px-6 text-sm font-semibold text-white hover:bg-[#163254] disabled:opacity-40 cursor-pointer"
            >
              التالي: سكان الفلاير والمنطقة ({totalPieces}/{minPieces})
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Flyer QR Scan, Service Area & Address */}
      {step === 2 && (
        <div className="space-y-5">
          {/* Mandatory Flyer Validation */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-base font-bold text-[#0F2540] flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-[#0D9488]" />
                  <span>اسكان كود الفلاير (إلزامي)</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  امسح رمز QR على الفلاير أو اكتب الكود. كل فلاير يُستخدم مرة واحدة فقط.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-lg border border-[#0D9488] bg-[#F0FDFA] px-4 text-xs font-semibold text-[#0F766E] hover:bg-teal-100/70 cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                <span>مسح بالكاميرا QR</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                dir="ltr"
                value={flyerInput}
                onChange={(e) => {
                  setFlyerInput(e.target.value);
                  setFlyerCheck(null);
                }}
                placeholder="DLB-XXXX-XXXX"
                className="flex-1 min-h-[44px] rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase text-right focus:border-[#0D9488] focus:outline-none"
              />
              <button
                type="button"
                disabled={checkingFlyer || !flyerInput.trim()}
                onClick={() => void handleCheckFlyer()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F2540] px-5 text-sm font-semibold text-white hover:bg-[#163254] disabled:opacity-50 cursor-pointer"
              >
                {checkingFlyer && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>التحقق من الكود</span>
              </button>
            </div>

            {flyerCheck && (
              <div
                className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                  flyerCheck.valid
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {flyerCheck.valid ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                )}
                <span>{flyerCheck.message}</span>
              </div>
            )}
          </div>

          {/* Mandatory Service Area Selection */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-bold text-[#0F2540] flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#0D9488]" />
              <span>منطقة الخدمة (لإرسال الطلب لمندوب منطقتك)</span>
            </h2>
            {activeAreas.length === 0 ? (
              <BannerNotice
                tone="warning"
                message="لم تتم إضافة مناطق خدمة نشطة بعد. يرجى من إدارة دولابي إضافة المناطق وتعيين المناديب من قسم المناطق وخطوط السير."
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {activeAreas.map((area) => {
                  const active = area.id === selectedAreaId;
                  return (
                    <button
                      key={area.id}
                      type="button"
                      onClick={() => setSelectedAreaId(area.id)}
                      className={`rounded-xl border p-3.5 text-start transition-colors cursor-pointer ${
                        active
                          ? 'border-[#0D9488] bg-[#F0FDFA] ring-2 ring-[#0D9488]/20'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <p className="text-sm font-bold text-[#0F2540]">{area.areaName}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {area.city} · {area.district}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Address Selection */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0F2540]">عنوان الاستلام والتوصيل</h2>
              <button
                type="button"
                onClick={onGoToAddresses}
                className="text-xs font-medium text-[#0D9488] hover:underline cursor-pointer"
              >
                إضافة / إدارة العناوين
              </button>
            </div>

            {addresses.length === 0 ? (
              <EmptyState
                title="لا توجد عناوين محفوظة"
                description="أضف عنوان الاستلام الخاص بك للمتابعة."
                action={
                  <button
                    type="button"
                    onClick={onGoToAddresses}
                    className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    إضافة عنوان الآن
                  </button>
                }
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {addresses.map((addr) => {
                  const active = addr.id === selectedAddressId;
                  return (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => setSelectedAddressId(addr.id)}
                      className={`rounded-xl border p-4 text-start transition-colors cursor-pointer ${
                        active
                          ? 'border-[#0D9488] bg-[#F0FDFA]/60'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <p className="text-sm font-semibold text-[#0F2540]">{addr.label}</p>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {addr.governorate} · {addr.city} · {addr.district} — {addr.street}، مبنى{' '}
                        {addr.building}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 mt-1" dir="ltr">
                        {addr.phone}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                ملاحظات للطلب أو المندوب (اختياري)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="مثال: موعد الاستلام المفضل أو تعليمات خاصة بالملابس..."
                className="w-full rounded-lg border border-slate-300 p-3 text-sm focus:border-[#0D9488] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-[#0F2540] cursor-pointer"
            >
              رجوع
            </button>
            <button
              type="button"
              disabled={!flyerCheck?.valid || !selectedArea || !selectedAddress}
              onClick={() => setStep(3)}
              className="min-h-[44px] rounded-lg bg-[#0F2540] px-6 text-sm font-semibold text-white hover:bg-[#163254] disabled:opacity-40 cursor-pointer"
            >
              التالي: مراجعة التوكنز والإرسال
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Review, Immediate Token Deduction & Send */}
      {step === 3 && selectedAddress && selectedArea && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="text-lg font-bold text-[#0F2540]">مراجعة الطلب وخصم التوكنز</h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs text-slate-500">نوع الخدمة</p>
              <p className="font-semibold text-[#0F2540] mt-0.5">
                {serviceType === 'express' ? 'مستعجلة (إكسبريس)' : 'عادية'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">كود الفلاير</p>
              <p className="font-mono font-semibold text-[#0D9488] mt-0.5">
                {flyerCheck?.code || flyerInput}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">منطقة الخدمة</p>
              <p className="font-semibold text-[#0F2540] mt-0.5">
                {selectedArea.city} — {selectedArea.areaName}
              </p>
            </div>
            <div className="sm:col-span-3">
              <p className="text-xs text-slate-500">عنوان الاستلام</p>
              <p className="text-[#0F2540] mt-0.5">
                {selectedAddress.governorate} · {selectedAddress.city} · {selectedAddress.district}{' '}
                — {selectedAddress.street}، مبنى {selectedAddress.building}، دور{' '}
                {selectedAddress.floor}، شقة {selectedAddress.apartment}
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-[#0F2540] mb-2">
              <span>محتويات الفلاير</span>
              <span className="font-mono tabular-nums">{totalPieces} قطعة</span>
            </div>
            <ul className="divide-y divide-slate-100 text-sm">
              {selectedItems.map((item) => (
                <li key={item.itemId} className="flex justify-between py-2">
                  <span>
                    {item.nameAr} × <span className="font-mono">{item.quantity}</span>
                  </span>
                  <span className="font-mono font-medium tabular-nums text-[#0F2540]">
                    {formatTokens((item.unitPrice ?? 0) * item.quantity)}
                  </span>
                </li>
              ))}
              {serviceType === 'express' && expressFeeTokens > 0 && (
                <li className="flex justify-between py-2 text-[#0D9488]">
                  <span>رسوم خدمة إكسبريس</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatTokens(expressFeeTokens)}
                  </span>
                </li>
              )}
            </ul>
          </div>

          {/* Token Deduction Summary Box */}
          <div
            className={`rounded-xl border p-4 space-y-2 text-sm ${
              hasEnoughTokens
                ? 'border-teal-200 bg-teal-50/70 text-[#0F2540]'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            <div className="flex justify-between">
              <span>سيُخصم من محفظتك فور الإرسال</span>
              <span className="font-mono font-bold text-[#0F2540]">
                {totalTokensRequired !== null ? formatTokens(totalTokensRequired) : '—'}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span>رصيدك الحالي</span>
              <span className="font-mono">{formatTokens(currentBalance)}</span>
            </div>
            {remainingAfterOrder !== null && (
              <div className="flex justify-between text-xs border-t border-black/10 pt-2 font-semibold">
                <span>الرصيد المتبقي بعد الخصم</span>
                <span
                  className={`font-mono ${hasEnoughTokens ? 'text-[#0D9488]' : 'text-rose-700'}`}
                >
                  {formatTokens(remainingAfterOrder)}
                </span>
              </div>
            )}
            {!hasEnoughTokens && (
              <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium">
                  رصيدك غير كافٍ لإرسال الطلب. اشحن التوكنز عبر فودافون كاش أو إنستا باي أولاً.
                </p>
                <button
                  type="button"
                  onClick={onGoToWallet}
                  className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
                >
                  شحن التوكنز الآن
                </button>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500">
            بمجرد الضغط على إرسال الطلب، تُخصم التوكنز فوراً ويصل إشعار بالتفاصيل لإدارة دولابي ولمندوبي
            منطقة {selectedArea.areaName}.
          </p>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep(2)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-[#0F2540] cursor-pointer"
            >
              رجوع
            </button>
            <button
              type="button"
              disabled={submitting || !hasEnoughTokens}
              onClick={() => void handleSubmitOrder()}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#0D9488] px-7 text-sm font-bold text-white hover:bg-[#0F766E] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>إرسال الطلب وخصم التوكنز</span>
            </button>
          </div>
        </div>
      )}

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={(decoded) => {
          setFlyerInput(decoded);
          void handleCheckFlyer(decoded);
        }}
      />
    </div>
  );
}
