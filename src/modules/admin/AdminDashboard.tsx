import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatTokens } from '../../lib/format';
import { ORDER_STATUS_LABELS } from '../../lib/rbac';
import type {
  AppUser,
  FlyerRecord,
  OrderRecord,
  OrderStatus,
  WalletTransaction,
} from '../../types/domain';

interface AdminDashboardProps {
  orders: OrderRecord[];
  customersCount: number;
  staff: AppUser[];
  flyers: FlyerRecord[];
  walletTransactions: WalletTransaction[];
  currency: string;
}

type PeriodFilter = 'today' | 'week' | 'month' | 'all';

export function AdminDashboard({
  orders,
  customersCount,
  staff,
  flyers,
  walletTransactions,
  currency,
}: AdminDashboardProps) {
  const [period, setPeriod] = useState<PeriodFilter>('all');

  const scopedOrders = useMemo(() => {
    if (period === 'all') return orders;
    const now = new Date();
    const start = new Date(now);
    if (period === 'today') start.setHours(0, 0, 0, 0);
    if (period === 'week') start.setDate(now.getDate() - 7);
    if (period === 'month') start.setDate(now.getDate() - 30);
    return orders.filter((o) => new Date(o.createdAt) >= start);
  }, [orders, period]);

  const countBy = (statuses: OrderStatus[]) =>
    scopedOrders.filter((o) => statuses.includes(o.status)).length;

  const approvedValue = scopedOrders.reduce(
    (sum, o) => sum + (o.approvedPrice?.finalTotal ?? 0),
    0
  );
  const collectedValue = scopedOrders.reduce(
    (sum, o) => sum + (o.paymentCollectedAmount ?? 0),
    0
  );
  const totalCredits = walletTransactions
    .filter((t) => t.type === 'credit' || t.type === 'refund')
    .reduce((sum, t) => sum + t.amount, 0);
  const totalDebits = walletTransactions
    .filter((t) => t.type === 'debit' || t.type === 'order_usage' || t.type === 'adjustment' || t.type === 'reversal')
    .reduce((sum, t) => sum + t.amount, 0);

  const stageChartData = [
    { name: 'بانتظار استلام', count: countBy(['created', 'awaiting_pickup', 'assigned_for_pickup']) },
    { name: 'في الطريق/مستلم', count: countBy(['courier_on_the_way', 'picked_up']) },
    { name: 'فحص واعتماد', count: countBy(['received_at_center', 'inspection_in_progress', 'awaiting_price_approval']) },
    { name: 'الكي والجودة', count: countBy(['price_approved', 'awaiting_ironing', 'ironing_in_progress', 'ironing_completed', 'quality_check', 'rework_required']) },
    { name: 'تغليف/توصيل', count: countBy(['packaging', 'ready_for_delivery', 'assigned_for_delivery', 'out_for_delivery']) },
    { name: 'مكتمل', count: countBy(['delivered']) },
    { name: 'ملغي', count: countBy(['cancelled']) },
  ];

  const kpis = [
    { label: 'إجمالي الطلبات', value: scopedOrders.length, tone: 'text-[#0F2540]' },
    { label: 'في انتظار الاستلام', value: countBy(['created', 'awaiting_pickup']), tone: 'text-amber-700' },
    { label: 'بانتظار الفحص / السعر', value: countBy(['received_at_center', 'inspection_in_progress', 'awaiting_price_approval']), tone: 'text-indigo-700' },
    { label: 'قيد الكي / الجودة', value: countBy(['awaiting_ironing', 'ironing_in_progress', 'quality_check', 'rework_required']), tone: 'text-[#0D9488]' },
    { label: 'جاهز / خارج للتوصيل', value: countBy(['packaging', 'ready_for_delivery', 'assigned_for_delivery', 'out_for_delivery']), tone: 'text-sky-700' },
    { label: 'تم التسليم', value: countBy(['delivered']), tone: 'text-emerald-700' },
    { label: 'العملاء المسجلون', value: customersCount, tone: 'text-[#0F2540]' },
    { label: 'فريق العمل النشط', value: staff.filter((s) => s.status === 'active').length, tone: 'text-[#0F2540]' },
    { label: 'فلايرز متاحة', value: flyers.filter((f) => f.status === 'available').length, tone: 'text-emerald-700' },
    { label: 'فلايرز محجوزة', value: flyers.filter((f) => f.status === 'reserved').length, tone: 'text-amber-700' },
    { label: 'فلايرز مستخدمة', value: flyers.filter((f) => f.status === 'consumed').length, tone: 'text-slate-700' },
    { label: 'فلايرز تالفة/ملغية', value: flyers.filter((f) => f.status === 'damaged' || f.status === 'cancelled').length, tone: 'text-rose-700' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0F2540]">ملخص الأداء التشغيلي المباشر</h2>
          <p className="text-xs text-slate-500">
            جميع الأرقام مستخرجة مباشرة من سجلات النظام الفعلية بدون أي بيانات وهمية.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-white border border-slate-200 p-1">
          {[
            { id: 'today' as const, label: 'اليوم' },
            { id: 'week' as const, label: '7 أيام' },
            { id: 'month' as const, label: '30 يوم' },
            { id: 'all' as const, label: 'الكل' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`min-h-[34px] rounded-md px-3 text-xs font-medium cursor-pointer ${
                period === p.id ? 'bg-[#0F2540] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Financial Highlights */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#0F2540] text-white p-5">
          <p className="text-xs text-teal-300">قيمة الطلبات المعتمدة</p>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums">
            {formatTokens(approvedValue)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">التوكنز المحصلة من الطلبات</p>
          <p className="mt-2 font-mono text-xl font-bold text-emerald-700 tabular-nums">
            {formatTokens(collectedValue)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">إضافات المحافظ (توكنز)</p>
          <p className="mt-2 font-mono text-xl font-bold text-[#0D9488] tabular-nums">
            {formatTokens(totalCredits)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">خصومات المحافظ (توكنز)</p>
          <p className="mt-2 font-mono text-xl font-bold text-[#0F2540] tabular-nums">
            {formatTokens(totalDebits)}
          </p>
        </div>
      </div>

      {/* Operational KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {kpis.map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">{item.label}</p>
            <p className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${item.tone}`}>
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Distribution Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-bold text-[#0F2540] mb-4">توزيع الطلبات حسب المرحلة</h3>
        <div className="h-[280px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={stageChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
              <Tooltip />
              <Bar dataKey="count" name="عدد الطلبات" fill="#0D9488" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-3 text-[11px] text-slate-400">
          الطلبات الملغاة في الفترة: {countBy(['cancelled'])} · المعلقة: {countBy(['on_hold'])} ·{' '}
          {ORDER_STATUS_LABELS.issue_reported}: {countBy(['issue_reported'])}
        </p>
      </div>
    </div>
  );
}
