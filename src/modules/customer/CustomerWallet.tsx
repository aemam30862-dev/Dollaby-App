import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  ImagePlus,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { formatCurrency, formatDateTime, formatTokens } from '../../lib/format';
import { WALLET_TX_LABELS } from '../../lib/rbac';
import { submitManualTransferTopup } from '../../services/walletService';
import type {
  PaymentGatewayStatus,
  PaymentTopup,
  PaymentTopupStatus,
  SystemSettings,
  WalletAccount,
  WalletTransaction,
} from '../../types/domain';

interface CustomerWalletProps {
  wallet: WalletAccount | null;
  transactions: WalletTransaction[];
  paymentTopups: PaymentTopup[];
  paymentGateway: PaymentGatewayStatus;
  settings: SystemSettings;
  currency: string;
  tokenUnitValue: number | null;
  returnNotice?: { tone: 'success' | 'info' | 'error'; message: string } | null;
  onDismissReturnNotice?: () => void;
  onRefresh: () => void;
}

const PRESET_AMOUNTS = [100, 250, 500, 1000];

const TOPUP_STATUS_META: Record<
  PaymentTopupStatus,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  paid: {
    label: 'تم الشحن',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
  },
  pending: {
    label: 'بانتظار المراجعة',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: Clock,
  },
  rejected: {
    label: 'مرفوض',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: XCircle,
  },
  failed: {
    label: 'لم تكتمل',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: XCircle,
  },
  cancelled: {
    label: 'ملغاة',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: XCircle,
  },
};

const METHOD_LABELS: Record<string, string> = {
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستا باي',
  card: 'بطاقة بنكية',
  wallet: 'محفظة إلكترونية',
};

function compressReceiptImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح.'));
      img.onload = () => {
        const maxWidth = 1000;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function CustomerWallet({
  wallet,
  transactions,
  paymentTopups,
  paymentGateway,
  settings,
  currency,
  tokenUnitValue,
  returnNotice,
  onDismissReturnNotice,
  onRefresh,
}: CustomerWalletProps) {
  const vfcNumber = (settings.vodafoneCashNumber ?? '').trim();
  const instapayHandle = (settings.instapayHandle ?? '').trim();
  const rawInstapayLink = (settings.instapayLink ?? '').trim();
  const safeInstapayLink = rawInstapayLink.startsWith('https://') ? rawInstapayLink : '';
  const instructions = (settings.transferInstructions ?? '').trim();

  const initialMethod: 'vodafone_cash' | 'instapay' =
    vfcNumber || !instapayHandle ? 'vodafone_cash' : 'instapay';

  const [method, setMethod] = useState<'vodafone_cash' | 'instapay'>(initialMethod);
  const [amount, setAmount] = useState('');
  const [senderIdentifier, setSenderIdentifier] = useState('');
  const [transferReference, setTransferReference] = useState('');
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const numericAmount = Number(amount);
  const hasValidAmount =
    Number.isFinite(numericAmount) && numericAmount >= 10 && numericAmount <= 50000;
  const effectiveTokenValue = tokenUnitValue && tokenUnitValue > 0 ? tokenUnitValue : null;
  const estimatedTokens =
    hasValidAmount && effectiveTokenValue
      ? Math.round((numericAmount / effectiveTokenValue) * 100) / 100
      : null;

  const isSelectedMethodReady =
    (method === 'vodafone_cash'
      ? Boolean(vfcNumber) || paymentGateway.vodafoneCashEnabled
      : Boolean(instapayHandle || safeInstapayLink) || paymentGateway.instapayEnabled) &&
    Boolean(effectiveTokenValue);

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setError('تعذر النسخ تلقائياً، يمكنك تحديد الرقم ونسخه يدوياً.');
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('يرجى اختيار ملف صورة (JPG أو PNG أو WebP).');
      return;
    }
    try {
      const compressed = await compressReceiptImage(file);
      setReceiptImage(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل صورة الإيصال.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!isSelectedMethodReady) {
      setError(
        method === 'vodafone_cash'
          ? 'رقم فودافون كاش غير مضاف بعد من الإدارة.'
          : 'حساب إنستا باي غير مضاف بعد من الإدارة.'
      );
      return;
    }
    if (!hasValidAmount) {
      setError(`يرجى إدخال مبلغ صحيح بين 10 و 50,000 ${currency}.`);
      return;
    }
    if (senderIdentifier.trim().length < 3) {
      setError(
        method === 'vodafone_cash'
          ? 'يرجى إدخال رقم فودافون كاش الذي تم التحويل منه.'
          : 'يرجى إدخال حساب أو رقم الهاتف المحوّل منه على إنستا باي.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await submitManualTransferTopup({
        method,
        amount: Math.round(numericAmount * 100) / 100,
        senderIdentifier: senderIdentifier.trim(),
        transferReference: transferReference.trim() || undefined,
        receiptImage,
      });
      setAmount('');
      setSenderIdentifier('');
      setTransferReference('');
      setReceiptImage(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setSuccess(
        `تم إرسال طلب شحن ${estimatedTokens ?? ''} توكن بنجاح! سيتم مراجعة التحويل وإضافة التوكنز لمحفظتك فوراً.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب الشحن.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {returnNotice && (
        <BannerNotice
          tone={
            returnNotice.tone === 'error'
              ? 'error'
              : returnNotice.tone === 'success'
                ? 'success'
                : 'warning'
          }
          message={returnNotice.message}
          onDismiss={onDismissReturnNotice}
        />
      )}

      {/* Balance Cards — 100% Tokens */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl bg-[#0F2540] text-white p-5">
          <p className="text-xs text-teal-300 flex items-center gap-1.5">
            <Coins className="h-3.5 w-3.5" />
            <span>رصيد التوكنز الحالي</span>
          </p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums">
            {formatTokens(wallet?.balance ?? 0)}
          </p>
          {effectiveTokenValue && (
            <p className="mt-1.5 text-[11px] text-teal-200">
              سعر التوكن الواحد: <span className="font-mono font-semibold">{effectiveTokenValue}</span>{' '}
              {currency === 'EGP' ? 'ج.م' : currency}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">إجمالي التوكنز المشحونة</p>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {formatTokens(wallet?.totalCredits ?? 0)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">إجمالي التوكنز المستخدمة</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#0F2540] tabular-nums">
            {formatTokens(wallet?.totalDebits ?? 0)}
          </p>
        </div>
      </div>

      {!effectiveTokenValue && (
        <BannerNotice
          tone="warning"
          message="لم تقم إدارة دولابي بتحديد قيمة التوكن الواحد بعد. بمجرد تحديدها من إعدادات النظام ستظهر باقات الشحن هنا تلقائياً."
        />
      )}

      {/* Vodafone Cash & InstaPay Top-Up Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-bold text-[#0F2540]">
              شحن التوكنز عبر فودافون كاش أو إنستا باي
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              اختر باقة الشحن المناسبة لك، حوّل المبلغ بالجنيه، ثم أدخل بيانات التحويل ليتم إضافة
              التوكنز إلى محفظتك بعد التأكيد.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#0D9488] bg-teal-50 border border-teal-200 rounded-lg px-2.5 py-1">
            <ShieldCheck className="h-3.5 w-3.5" />
            بدون عمولات إضافية
          </span>
        </div>

        {/* Method Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setMethod('vodafone_cash');
              setError(null);
            }}
            className={`min-h-[56px] flex items-center gap-3 rounded-xl border px-4 py-3 text-start transition-colors cursor-pointer ${
              method === 'vodafone_cash'
                ? 'border-rose-500 bg-rose-50/70 text-[#0F2540]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <div className="h-9 w-9 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold">فودافون كاش</p>
              <p className="text-[11px] text-slate-500">تحويل مباشر لمحفظة دولابي</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setMethod('instapay');
              setError(null);
            }}
            className={`min-h-[56px] flex items-center gap-3 rounded-xl border px-4 py-3 text-start transition-colors cursor-pointer ${
              method === 'instapay'
                ? 'border-indigo-500 bg-indigo-50/70 text-[#0F2540]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <div className="h-9 w-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold">إنستا باي (InstaPay)</p>
              <p className="text-[11px] text-slate-500">تحويل فوري لحساب إنستا باي</p>
            </div>
          </button>
        </div>

        {/* Receiver Details Box */}
        {method === 'vodafone_cash' ? (
          vfcNumber ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-rose-700">
                  حوّل المبلغ إلى رقم فودافون كاش التالي:
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-[#0F2540]" dir="ltr">
                  {vfcNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(vfcNumber, 'vfc')}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-white border border-rose-200 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100/50 cursor-pointer"
              >
                {copiedKey === 'vfc' ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    <span>نسخ الرقم</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <BannerNotice
              tone="warning"
              message="رقم فودافون كاش غير مضاف بعد. يرجى من الإدارة إضافته من قسم إعدادات النظام."
            />
          )
        ) : instapayHandle || safeInstapayLink ? (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium text-indigo-700">
                حوّل المبلغ عبر إنستا باي إلى:
              </p>
              {instapayHandle && (
                <p className="mt-1 font-mono text-lg font-bold text-[#0F2540]" dir="ltr">
                  {instapayHandle}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {instapayHandle && (
                <button
                  type="button"
                  onClick={() => void handleCopy(instapayHandle, 'ipa')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-white border border-indigo-200 px-3.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100/50 cursor-pointer"
                >
                  {copiedKey === 'ipa' ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>نسخ الحساب</span>
                    </>
                  )}
                </button>
              )}
              {safeInstapayLink && (
                <a
                  href={safeInstapayLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>فتح إنستا باي</span>
                </a>
              )}
            </div>
          </div>
        ) : (
          <BannerNotice
            tone="warning"
            message="حساب إنستا باي غير مضاف بعد. يرجى من الإدارة إضافته من قسم إعدادات النظام."
          />
        )}

        {instructions && (
          <p className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
            {instructions}
          </p>
        )}

        {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
        {success && (
          <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />
        )}

        {/* Transfer Confirmation Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[#0F2540]">
              اختر باقة الشحن أو أدخل مبلغ التحويل ({currency === 'EGP' ? 'ج.م' : currency}){' '}
              <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {PRESET_AMOUNTS.map((preset) => {
                const pkgTokens = effectiveTokenValue
                  ? Math.round((preset / effectiveTokenValue) * 100) / 100
                  : null;
                const active = Number(amount) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(String(preset))}
                    className={`rounded-xl border p-3 text-center transition-all cursor-pointer ${
                      active
                        ? 'border-[#0D9488] bg-teal-50 ring-2 ring-[#0D9488]/20'
                        : 'border-slate-200 bg-white hover:border-[#0D9488]/60 hover:bg-slate-50'
                    }`}
                  >
                    <p className="font-mono text-sm font-bold text-[#0F2540]">
                      {preset} {currency === 'EGP' ? 'ج.م' : currency}
                    </p>
                    <p
                      className={`mt-1 font-mono text-xs font-semibold ${
                        active ? 'text-[#0F766E]' : 'text-[#0D9488]'
                      }`}
                    >
                      {pkgTokens !== null ? `= ${formatTokens(pkgTokens)}` : '—'}
                    </p>
                  </button>
                );
              })}
            </div>
            <input
              type="number"
              min={10}
              max={50000}
              step="1"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={`أو اكتب مبلغاً آخر (من 10 إلى 50,000 ${currency === 'EGP' ? 'ج.م' : currency})`}
              className="w-full sm:max-w-sm min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
            />
            {estimatedTokens !== null && (
              <p className="text-xs text-[#0D9488] font-semibold inline-flex items-center gap-1.5 rounded-lg bg-teal-50 border border-teal-200 px-3 py-2">
                <Coins className="h-4 w-4 shrink-0" />
                <span>
                  مقابل <span className="font-mono">{numericAmount}</span>{' '}
                  {currency === 'EGP' ? 'ج.م' : currency} سيُضاف لمحفظتك{' '}
                  <span className="font-mono font-bold">{formatTokens(estimatedTokens)}</span>
                </span>
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                {method === 'vodafone_cash'
                  ? 'رقم فودافون كاش المحوّل منه'
                  : 'حساب أو رقم الهاتف المحوّل منه'}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                dir="ltr"
                required
                value={senderIdentifier}
                onChange={(e) => setSenderIdentifier(e.target.value)}
                placeholder={method === 'vodafone_cash' ? '010xxxxxxxx' : 'username@instapay'}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] text-start focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                رقم العملية / المرجع (موصى به)
              </label>
              <input
                type="text"
                dir="ltr"
                value={transferReference}
                onChange={(e) => setTransferReference(e.target.value)}
                placeholder="مثال: 123456789"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm text-[#0F2540] text-start focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
              />
            </div>
          </div>

          {/* Receipt Screenshot Upload */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#0F2540]">
              صورة إيصال التحويل (اختياري — لتسريع المراجعة)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            {receiptImage ? (
              <div className="inline-flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <img
                  src={receiptImage}
                  alt="معاينة إيصال التحويل"
                  className="h-24 w-24 rounded-lg object-cover border border-slate-200"
                />
                <button
                  type="button"
                  onClick={() => {
                    setReceiptImage(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>حذف</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-xs font-semibold text-slate-700 hover:border-[#0D9488] hover:text-[#0D9488] cursor-pointer"
              >
                <ImagePlus className="h-4 w-4" />
                <span>إرفاق لقطة شاشة لإيصال التحويل</span>
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || !isSelectedMethodReady}
            className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-6 text-sm font-bold text-white hover:bg-[#0b7f75] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {submitting ? 'جاري إرسال طلب الشحن...' : 'تأكيد التحويل وإرسال طلب الشحن'}
            </span>
          </button>
        </form>
      </div>

      {/* Top-up Requests History */}
      {paymentTopups.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0F2540]">طلبات شحن المحفظة</h3>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D9488] hover:underline cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              تحديث الحالة
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-xs text-right">
              <thead className="border-b border-slate-200 bg-[#F4F6F9] text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">المرجع</th>
                  <th className="px-4 py-3 font-semibold">الطريقة</th>
                  <th className="px-4 py-3 font-semibold">المبلغ</th>
                  <th className="px-4 py-3 font-semibold">التوكنز</th>
                  <th className="px-4 py-3 font-semibold">الحالة</th>
                  <th className="px-4 py-3 font-semibold">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paymentTopups.map((p) => {
                  const meta = TOPUP_STATUS_META[p.status] ?? TOPUP_STATUS_META.pending;
                  const StatusIcon = meta.icon;
                  return (
                    <tr key={p.id}>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600" dir="ltr">
                        {p.merchantOrderId}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {METHOD_LABELS[p.method] ?? p.method}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#0F2540]">
                        {formatCurrency(p.amountEgp, p.currency)}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#0D9488]">
                        {p.tokensAmount ? p.tokensAmount : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta.className}`}
                        >
                          <StatusIcon className="h-3 w-3" />
                          {meta.label}
                        </span>
                        {p.status === 'rejected' && p.failureReason && (
                          <p className="mt-1 text-[11px] text-rose-600">{p.failureReason}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                        {formatDateTime(p.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="text-xs text-slate-500">
        يُدار رصيد المحفظة حصرياً عبر قيود محاسبية موثقة ومحمية من التعديل المباشر.
      </p>

      {transactions.length === 0 ? (
        <EmptyState
          title="لا توجد حركات محفظة مسجلة"
          description="ستظهر هنا جميع الإضافات والاستردادات والخصومات المرتبطة بحسابك."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">العملية</th>
                <th className="px-4 py-3 font-semibold">التوكنز</th>
                <th className="px-4 py-3 font-semibold">الرصيد بعد</th>
                <th className="px-4 py-3 font-semibold">الوصف / السبب</th>
                <th className="px-4 py-3 font-semibold">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((tx) => {
                const isCredit = tx.type === 'credit' || tx.type === 'refund';
                return (
                  <tr key={tx.id}>
                    <td className="px-4 py-3 font-medium text-[#0F2540]">
                      {WALLET_TX_LABELS[tx.type]}
                    </td>
                    <td
                      className={`px-4 py-3 font-mono font-semibold tabular-nums ${
                        isCredit ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatTokens(tx.amount)}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                      {formatTokens(tx.balanceAfter)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {tx.description} — {tx.reason}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">
                      {formatDateTime(tx.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
