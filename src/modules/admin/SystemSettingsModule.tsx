import { useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Save,
} from 'lucide-react';
import { BannerNotice } from '../../components/ui/EmptyState';
import { authFetch } from '../../lib/firebase';
import {
  initializeCatalogAndSettings,
  saveSystemSettings,
} from '../../services/catalogService';
import type { AppUser, SystemSettings } from '../../types/domain';

interface HealthCheckResult {
  ok: boolean;
  warnings: string[];
  stats: {
    usersTotal: number;
    customersCount: number;
    couriersCount: number;
    ordersTotal: number;
    availableFlyers: number;
    pendingTopups: number;
    activeAreas: number;
    negativeWallets: number;
    orphanedReservedFlyers: number;
    pushDevicesCount?: number;
  };
  checkedAt: string;
}

interface SystemSettingsModuleProps {
  user: AppUser;
  settings: SystemSettings;
  onRefresh: () => void;
}

export function SystemSettingsModule({
  user,
  settings,
  onRefresh,
}: SystemSettingsModuleProps) {
  const [form, setForm] = useState<SystemSettings>({ ...settings });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);
  const [healthResult, setHealthResult] = useState<HealthCheckResult | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await saveSystemSettings(
        {
          ...form,
          minOrderPieces: Math.max(3, Number(form.minOrderPieces) || 3),
          otpValidityMinutes: Math.max(5, Number(form.otpValidityMinutes) || 30),
          otpMaxAttempts: Math.max(1, Number(form.otpMaxAttempts) || 5),
        },
        user
      );
      setSuccess('تم حفظ إعدادات النظام بنجاح.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    } finally {
      setBusy(false);
    }
  };

  const handleBootstrap = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await initializeCatalogAndSettings(user);
      setSuccess('تمت تهيئة الإعدادات الأساسية والكتالوج الافتراضي بنجاح (بدون أسعار مفترضة).');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التهيئة.');
    } finally {
      setBusy(false);
    }
  };

  const handleHealthCheck = async () => {
    setHealthBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await authFetch('/api/admin/health-check');
      const data = (await res.json().catch(() => ({}))) as HealthCheckResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'تعذر فحص سلامة البيانات.');
      setHealthResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فحص سلامة البيانات.');
    } finally {
      setHealthBusy(false);
    }
  };

  const handleExportBackup = async () => {
    setBackupBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await authFetch('/api/admin/export-backup');
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'تعذر تصدير النسخة الاحتياطية.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dolaby-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setSuccess('تم تنزيل النسخة الاحتياطية الآمنة بنجاح (بدون كلمات مرور أو جلسات).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنزيل النسخة الاحتياطية.');
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-3xl space-y-6">
      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[#0F2540]">الإعدادات التشغيلية الأساسية</h2>
          <button
            type="button"
            disabled={busy}
            onClick={handleBootstrap}
            className="rounded-lg border border-[#0D9488] px-3 py-1.5 text-xs font-semibold text-[#0F766E] cursor-pointer"
          >
            تهيئة الإعدادات والكتالوج الأساسي
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">اسم الشركة (عربي)</label>
            <input
              type="text"
              value={form.companyNameAr}
              onChange={(e) => setForm({ ...form, companyNameAr: e.target.value })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">اسم الشركة (إنجليزي)</label>
            <input
              type="text"
              dir="ltr"
              value={form.companyNameEn}
              onChange={(e) => setForm({ ...form, companyNameEn: e.target.value })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-right"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">العملة</label>
            <input
              type="text"
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">المنطقة الزمنية</label>
            <input
              type="text"
              dir="ltr"
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-right"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">الحد الأدنى للطلب (لا يقل عن 3)</label>
            <input
              type="number"
              min={3}
              value={form.minOrderPieces}
              onChange={(e) => setForm({ ...form, minOrderPieces: Number(e.target.value) })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">رسوم الإكسبريس (توكن)</label>
            <input
              type="number"
              min={0}
              step="0.5"
              value={form.expressFee ?? ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  expressFee: e.target.value === '' ? null : Number(e.target.value),
                })
              }
              placeholder="غير محدد بعد"
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              قيمة التوكن الواحد ({form.currency === 'EGP' ? 'ج.م' : form.currency})
            </label>
            <input
              type="number"
              min={0.01}
              step="0.01"
              value={form.tokenUnitValue ?? ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  tokenUnitValue: e.target.value === '' ? null : Number(e.target.value),
                })
              }
              placeholder="مثال: 5 (100 ج.م = 20 توكن)"
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">مدة صلاحية OTP (بالدقائق)</label>
            <input
              type="number"
              min={5}
              value={form.otpValidityMinutes}
              onChange={(e) => setForm({ ...form, otpValidityMinutes: Number(e.target.value) })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">الحد الأقصى لمحاولات OTP</label>
            <input
              type="number"
              min={1}
              max={10}
              value={form.otpMaxAttempts}
              onChange={(e) => setForm({ ...form, otpMaxAttempts: Number(e.target.value) })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">هاتف الدعم</label>
            <input
              type="text"
              dir="ltr"
              value={form.supportPhone}
              onChange={(e) => setForm({ ...form, supportPhone: e.target.value })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-right font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">ساعات العمل</label>
            <input
              type="text"
              value={form.businessHours}
              onChange={(e) => setForm({ ...form, businessHours: e.target.value })}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">قواعد المحفظة والتوكنز</label>
            <textarea
              rows={2}
              value={form.tokenRulesNote}
              onChange={(e) => setForm({ ...form, tokenRulesNote: e.target.value })}
              placeholder="اكتب سياسة التوكنز المعتمدة للإدارة..."
              className="w-full rounded-lg border border-slate-300 p-2.5"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">سياسة الإلغاء والاسترداد</label>
            <textarea
              rows={2}
              value={form.cancellationPolicy}
              onChange={(e) => setForm({ ...form, cancellationPolicy: e.target.value })}
              className="w-full rounded-lg border border-slate-300 p-2.5"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#0F2540] px-6 text-sm font-semibold text-white cursor-pointer"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>حفظ الإعدادات</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-[#0F2540]">
            بيانات استلام الشحن (فودافون كاش وإنستا باي)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            البيانات التي تحفظها هنا تظهر تلقائياً لجميع العملاء داخل صفحة المحفظة لشحن الرصيد والتوكنز.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">رقم فودافون كاش</label>
            <input
              type="tel"
              dir="ltr"
              value={form.vodafoneCashNumber ?? ''}
              onChange={(e) => setForm({ ...form, vodafoneCashNumber: e.target.value })}
              placeholder="010xxxxxxxx"
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-start"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              حساب إنستا باي (IPA / يوزرنيم)
            </label>
            <input
              type="text"
              dir="ltr"
              value={form.instapayHandle ?? ''}
              onChange={(e) => setForm({ ...form, instapayHandle: e.target.value })}
              placeholder="yourname@instapay"
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-start"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">
              رابط الدفع عبر إنستا باي (اختياري — يبدأ بـ https://)
            </label>
            <input
              type="url"
              dir="ltr"
              value={form.instapayLink ?? ''}
              onChange={(e) => setForm({ ...form, instapayLink: e.target.value })}
              placeholder="https://ipn.eg/S/..."
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-start"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">
              تعليمات إضافية للعميل عند التحويل (اختياري)
            </label>
            <textarea
              rows={2}
              value={form.transferInstructions ?? ''}
              onChange={(e) => setForm({ ...form, transferInstructions: e.target.value })}
              placeholder="مثال: يتم اعتماد التحويل وإضافة التوكنز خلال 10 دقائق في مواعيد العمل."
              className="w-full rounded-lg border border-slate-300 p-2.5"
            />
          </div>
        </div>

        <div className="pt-1 flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#0D9488] px-6 text-sm font-semibold text-white cursor-pointer"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>حفظ بيانات الدفع</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2540]">صيانة النظام والنسخ الاحتياطي</h2>
            <p className="mt-1 text-xs text-slate-500">
              افحص جاهزية البيانات والمحافظ والمناطق قبل التشغيل الحقيقي، واحتفظ بنسخة احتياطية دورية.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={healthBusy}
              onClick={() => void handleHealthCheck()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#0D9488] bg-teal-50 px-4 text-xs font-semibold text-[#0F766E] hover:bg-teal-100 disabled:opacity-60 cursor-pointer"
            >
              {healthBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Activity className="h-4 w-4" />
              )}
              <span>فحص سلامة البيانات</span>
            </button>
            {user.role === 'super_admin' && (
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleExportBackup()}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white hover:bg-[#163254] disabled:opacity-60 cursor-pointer"
              >
                {backupBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>تنزيل نسخة احتياطية JSON</span>
              </button>
            )}
          </div>
        </div>

        {healthResult && (
          <div className="space-y-3 border-t border-slate-100 pt-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">العملاء</p>
                <p className="font-mono text-base font-bold text-[#0F2540] mt-0.5">
                  {healthResult.stats.customersCount}
                </p>
              </div>
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">المناديب النشطون</p>
                <p className="font-mono text-base font-bold text-[#0F2540] mt-0.5">
                  {healthResult.stats.couriersCount}
                </p>
              </div>
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">إجمالي الطلبات</p>
                <p className="font-mono text-base font-bold text-[#0F2540] mt-0.5">
                  {healthResult.stats.ordersTotal}
                </p>
              </div>
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">الفلايرز المتاحة</p>
                <p className="font-mono text-base font-bold text-[#0D9488] mt-0.5">
                  {healthResult.stats.availableFlyers}
                </p>
              </div>
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">المناطق النشطة</p>
                <p className="font-mono text-base font-bold text-[#0F2540] mt-0.5">
                  {healthResult.stats.activeAreas}
                </p>
              </div>
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">تحويلات معلّقة</p>
                <p className="font-mono text-base font-bold text-amber-700 mt-0.5">
                  {healthResult.stats.pendingTopups}
                </p>
              </div>
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">محافظ سالبة</p>
                <p
                  className={`font-mono text-base font-bold mt-0.5 ${
                    healthResult.stats.negativeWallets > 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {healthResult.stats.negativeWallets}
                </p>
              </div>
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">فلايرز عالقة</p>
                <p
                  className={`font-mono text-base font-bold mt-0.5 ${
                    healthResult.stats.orphanedReservedFlyers > 0
                      ? 'text-rose-600'
                      : 'text-emerald-700'
                  }`}
                >
                  {healthResult.stats.orphanedReservedFlyers}
                </p>
              </div>
              <div className="rounded-lg bg-[#F4F6F9] p-3">
                <p className="text-slate-500">أجهزة إشعارات الخلفية</p>
                <p className="font-mono text-base font-bold text-[#0D9488] mt-0.5">
                  {healthResult.stats.pushDevicesCount ?? 0}
                </p>
              </div>
            </div>

            {healthResult.warnings.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>النظام جاهز وسليم بالكامل بدون أي ملاحظات أو تحذيرات!</span>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-1.5 text-amber-900">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>ملاحظات تحتاج مراجعة قبل بدء التشغيل ({healthResult.warnings.length}):</span>
                </div>
                <ul className="list-disc list-inside space-y-1">
                  {healthResult.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs space-y-2 text-slate-600">
        <h3 className="text-sm font-bold text-[#0F2540]">حالة الخدمات الخارجية</h3>
        <p>
          الطلبات، الفلايرز، المحافظ، والأسعار تُحفظ وتُزامن مركزياً لجميع المستخدمين والأجهزة.
        </p>
        <p>
          شحن المحفظة متاح عبر فودافون كاش وإنستا باي بمراجعة سريعة من الإدارة، مع إمكانية تفعيل
          بوابة دفع إلكتروني تلقائي مستقبلاً عند الحاجة.
        </p>
      </div>
    </form>
  );
}
