import { useMemo, useState, type FormEvent } from 'react';
import { Download, Loader2, Printer, Plus, QrCode } from 'lucide-react';
import { QrCanvas } from '../../components/qr/QrCanvas';
import { FlyerStatusBadge } from '../../components/ui/StatusBadge';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { downloadCsv, formatDateTime } from '../../lib/format';
import { FLYER_STATUS_LABELS, hasPermission } from '../../lib/rbac';
import {
  createFlyerBatchWithCodes,
  updateFlyerStatusAtomic,
} from '../../services/flyerService';
import type {
  AppUser,
  FlyerBatch,
  FlyerRecord,
  FlyerStatus,
} from '../../types/domain';

interface FlyerInventoryProps {
  user: AppUser;
  batches: FlyerBatch[];
  flyers: FlyerRecord[];
  onRefresh: () => void;
}

export function FlyerInventory({
  user,
  batches,
  flyers,
  onRefresh,
}: FlyerInventoryProps) {
  const canManage = hasPermission(user.role, 'flyers:manage', user.customPermissions);

  const [batchName, setBatchName] = useState('');
  const [prefix, setPrefix] = useState('DLB');
  const [count, setCount] = useState('20');
  const [custodian, setCustodian] = useState('المخزن الرئيسي');
  const [notes, setNotes] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<FlyerStatus | 'all'>('all');
  const [viewMode, setViewMode] = useState<'table' | 'qr'>('table');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const filteredFlyers = useMemo(
    () =>
      flyers.filter((f) => {
        if (selectedBatchId !== 'all' && f.batchId !== selectedBatchId) return false;
        if (statusFilter !== 'all' && f.status !== statusFilter) return false;
        return true;
      }),
    [flyers, selectedBatchId, statusFilter]
  );

  const stats = useMemo(
    () => ({
      total: flyers.length,
      available: flyers.filter((f) => f.status === 'available').length,
      reserved: flyers.filter((f) => f.status === 'reserved').length,
      consumed: flyers.filter((f) => f.status === 'consumed').length,
      damaged: flyers.filter((f) => f.status === 'damaged' || f.status === 'cancelled').length,
    }),
    [flyers]
  );

  const handleCreateBatch = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await createFlyerBatchWithCodes({
        name: batchName,
        prefix,
        count: Number(count),
        custodian,
        notes,
        actor: user,
      });
      setBatchName('');
      setNotes('');
      setSelectedBatchId(res.batch.id);
      setSuccess(`تم إنشاء الدفعة "${res.batch.name}" بعدد ${res.flyers.length} كود فلاير فريد.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء دفعة الفلايرز.');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkStatus = async (code: string, status: 'available' | 'damaged' | 'cancelled') => {
    const reason =
      status === 'damaged'
        ? 'تسجيل فلاير تالف من الإدارة'
        : status === 'cancelled'
        ? 'إلغاء فلاير من الإدارة'
        : 'إرجاع فلاير متاح للمخزون';
    setBusy(true);
    setError(null);
    try {
      await updateFlyerStatusAtomic({ flyerCode: code, newStatus: status, reason, actor: user });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الفلاير.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `dolaby-flyers-${Date.now()}.csv`,
      ['الكود', 'QR', 'الدفعة', 'الحالة', 'العهدة', 'رقم الطلب', 'تاريخ الإنشاء'],
      filteredFlyers.map((f) => [
        f.code,
        f.qrPayload,
        f.batchName,
        FLYER_STATUS_LABELS[f.status],
        f.custodian ?? '',
        f.orderNumber ?? '',
        formatDateTime(f.createdAt),
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 no-print">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">إجمالي الفلايرز</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F2540] tabular-nums">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">متاح</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">{stats.available}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">محجوز</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">{stats.reserved}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">مستخدم</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-700 tabular-nums">{stats.consumed}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">تالف / ملغي</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-700 tabular-nums">{stats.damaged}</p>
        </div>
      </div>

      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Create Batch Form */}
      {canManage && (
        <form
          onSubmit={handleCreateBatch}
          className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 no-print"
        >
          <input
            type="text"
            required
            value={batchName}
            onChange={(e) => setBatchName(e.target.value)}
            placeholder="اسم الدفعة (مثال: دفعة التجمع 1)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs lg:col-span-2"
          />
          <input
            type="text"
            dir="ltr"
            maxLength={6}
            value={prefix}
            onChange={(e) => setPrefix(e.target.value.toUpperCase())}
            placeholder="DLB"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-xs text-right"
          />
          <input
            type="number"
            min={1}
            max={200}
            required
            value={count}
            onChange={(e) => setCount(e.target.value)}
            placeholder="العدد (1-200)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white hover:bg-[#163254] disabled:opacity-50 cursor-pointer"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>توليد دفعة و QR</span>
          </button>
          <input
            type="text"
            value={custodian}
            onChange={(e) => setCustodian(e.target.value)}
            placeholder="العهدة / الموقع"
            className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs lg:col-span-2"
          />
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="ملاحظات الدفعة (اختياري)"
            className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs lg:col-span-3"
          />
        </form>
      )}

      {/* Filter & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedBatchId}
            onChange={(e) => setSelectedBatchId(e.target.value)}
            className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="all">كل الدفعات ({batches.length})</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.totalCount})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as FlyerStatus | 'all')}
            className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="all">كل الحالات</option>
            {(Object.keys(FLYER_STATUS_LABELS) as FlyerStatus[]).map((st) => (
              <option key={st} value={st}>
                {FLYER_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'table' ? 'qr' : 'table')}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-[#0F2540] cursor-pointer"
          >
            <QrCode className="h-4 w-4 text-[#0D9488]" />
            <span>{viewMode === 'table' ? 'عرض بطاقات QR' : 'عرض الجدول'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredFlyers.length === 0}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-[#0F2540] disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>تصدير CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            disabled={filteredFlyers.length === 0}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      {filteredFlyers.length === 0 ? (
        <EmptyState
          title="لا توجد فلايرز مسجلة"
          description="أنشئ دفعة فلايرز جديدة لتوليد أكواد فريدة ورموز QR قابلة للطباعة والاستخدام الفوري في الطلبات."
        />
      ) : viewMode === 'qr' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {filteredFlyers.map((flyer) => (
            <div
              key={flyer.id}
              className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col items-center text-center gap-2 break-inside-avoid"
            >
              <p className="text-xs font-bold text-[#0F2540]">دولابي | DOLABY</p>
              <QrCanvas value={flyer.qrPayload} size={120} label={flyer.code} showDownload />
              <p className="font-mono text-xs font-semibold text-[#0F2540]">{flyer.code}</p>
              <FlyerStatusBadge status={flyer.status} />
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">الكود</th>
                <th className="px-4 py-3 font-semibold">الدفعة</th>
                <th className="px-4 py-3 font-semibold">الحالة</th>
                <th className="px-4 py-3 font-semibold">العهدة</th>
                <th className="px-4 py-3 font-semibold">رقم الطلب</th>
                {canManage && <th className="px-4 py-3 font-semibold no-print">إجراء</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredFlyers.slice(0, 120).map((f) => (
                <tr key={f.id}>
                  <td className="px-4 py-3 font-mono font-semibold text-[#0F2540]">{f.code}</td>
                  <td className="px-4 py-3 text-slate-600">{f.batchName}</td>
                  <td className="px-4 py-3">
                    <FlyerStatusBadge status={f.status} />
                  </td>
                  <td className="px-4 py-3 text-slate-600">{f.custodian || '—'}</td>
                  <td className="px-4 py-3 font-mono text-slate-600">{f.orderNumber || '—'}</td>
                  {canManage && (
                    <td className="px-4 py-3 no-print">
                      {f.status === 'available' ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleMarkStatus(f.code, 'damaged')}
                            className="text-rose-700 hover:underline cursor-pointer"
                          >
                            تالف
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMarkStatus(f.code, 'cancelled')}
                            className="text-slate-500 hover:underline cursor-pointer"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : f.status === 'damaged' || f.status === 'cancelled' ? (
                        <button
                          type="button"
                          onClick={() => void handleMarkStatus(f.code, 'available')}
                          className="text-[#0D9488] hover:underline cursor-pointer"
                        >
                          إرجاع متاح
                        </button>
                      ) : (
                        <span className="text-slate-400">مرتبط بطلب</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
