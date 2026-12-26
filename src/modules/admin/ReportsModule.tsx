import { Download, Printer } from 'lucide-react';
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { downloadCsv, formatDateTime, formatTokens } from '../../lib/format';
import { ORDER_STATUS_LABELS, SERVICE_LABELS } from '../../lib/rbac';
import type {
  AppUser,
  ComplaintTicket,
  FlyerRecord,
  OrderRecord,
  WalletTransaction,
} from '../../types/domain';

interface ReportsModuleProps {
  orders: OrderRecord[];
  flyers: FlyerRecord[];
  walletTransactions: WalletTransaction[];
  tickets: ComplaintTicket[];
  staff: AppUser[];
  currency: string;
}

export function ReportsModule({
  orders,
  flyers,
  walletTransactions,
  tickets,
  staff,
  currency,
}: ReportsModuleProps) {
  const regularCount = orders.filter((o) => o.serviceType === 'regular').length;
  const expressCount = orders.filter((o) => o.serviceType === 'express').length;

  const serviceData = [
    { name: 'عادية', value: regularCount, color: '#0F2540' },
    { name: 'إكسبريس', value: expressCount, color: '#0D9488' },
  ].filter((d) => d.value > 0);

  const approvedTotal = orders.reduce((s, o) => s + (o.approvedPrice?.finalTotal ?? 0), 0);
  const collectedTotal = orders.reduce((s, o) => s + (o.paymentCollectedAmount ?? 0), 0);
  const totalGarments = orders.reduce((s, o) => s + (o.actualQuantity || o.expectedQuantity), 0);
  const reworkCount = orders.filter((o) => o.status === 'rework_required').length;
  const deliveredCount = orders.filter((o) => o.status === 'delivered').length;
  const openTickets = tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length;

  const couriers = staff.filter((s) => s.role === 'delivery_rep');

  const exportOrdersCsv = () => {
    downloadCsv(
      `dolaby-orders-report-${Date.now()}.csv`,
      ['رقم الطلب', 'العميل', 'الفلاير', 'الخدمة', 'الحالة', 'الكمية المتوقعة', 'الكمية الفعلية', 'السعر المعتمد', 'التاريخ'],
      orders.map((o) => [
        o.orderNumber,
        o.customerName,
        o.flyerCode,
        SERVICE_LABELS[o.serviceType],
        ORDER_STATUS_LABELS[o.status],
        o.expectedQuantity,
        o.actualQuantity,
        o.approvedPrice?.finalTotal ?? '',
        formatDateTime(o.createdAt),
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-lg font-bold text-[#0F2540]">التقارير والتحليلات التشغيلية</h2>
          <p className="text-xs text-slate-500">
            تقارير فورية مبنية على البيانات الفعلية المسجلة مع دعم التصدير إلى Excel (CSV) والطباعة (PDF).
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={orders.length === 0}
            onClick={exportOrdersCsv}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-[#0F2540] disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>تصدير Excel / CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة / PDF</span>
          </button>
        </div>
      </div>

      {/* Report Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 text-xs">
          <h3 className="text-sm font-bold text-[#0F2540]">تقرير التوكنز</h3>
          <p className="flex justify-between">
            <span className="text-slate-500">إجمالي المعتمد:</span>
            <span className="font-mono font-semibold">{formatTokens(approvedTotal)}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-slate-500">التوكنز المحصلة:</span>
            <span className="font-mono font-semibold text-emerald-700">{formatTokens(collectedTotal)}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-slate-500">حركات المحفظة:</span>
            <span className="font-mono font-semibold">{walletTransactions.length}</span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 text-xs">
          <h3 className="text-sm font-bold text-[#0F2540]">أداء مركز التشغيل</h3>
          <p className="flex justify-between">
            <span className="text-slate-500">إجمالي القطع المعالجة:</span>
            <span className="font-mono font-semibold">{totalGarments}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-slate-500">طلبات مسلمة:</span>
            <span className="font-mono font-semibold text-emerald-700">{deliveredCount}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-slate-500">مطلوب إعادة كي:</span>
            <span className="font-mono font-semibold text-rose-700">{reworkCount}</span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 text-xs">
          <h3 className="text-sm font-bold text-[#0F2540]">مخزون الفلايرز والدعم</h3>
          <p className="flex justify-between">
            <span className="text-slate-500">فلايرز متاحة / مستخدمة:</span>
            <span className="font-mono font-semibold">
              {flyers.filter((f) => f.status === 'available').length} /{' '}
              {flyers.filter((f) => f.status === 'consumed').length}
            </span>
          </p>
          <p className="flex justify-between">
            <span className="text-slate-500">إجمالي الشكاوى:</span>
            <span className="font-mono font-semibold">{tickets.length}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-slate-500">شكاوى مفتوحة:</span>
            <span className="font-mono font-semibold text-amber-700">{openTickets}</span>
          </p>
        </div>
      </div>

      {/* Service Split + Representative Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-[#0F2540] mb-3">توزيع نوع الخدمة</h3>
          {serviceData.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-400">لا توجد طلبات كافية للرسم البياني.</p>
          ) : (
            <div className="h-[220px]" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={serviceData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80}>
                    {serviceData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-[#0F2540] mb-3">أداء المناديب</h3>
          {couriers.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-400">لا يوجد مناديب مسجلون حالياً.</p>
          ) : (
            <table className="w-full text-xs text-right">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 font-medium">المندوب</th>
                  <th className="py-2 font-medium">استلامات</th>
                  <th className="py-2 font-medium">تسليمات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {couriers.map((c) => (
                  <tr key={c.uid}>
                    <td className="py-2.5 font-medium text-[#0F2540]">{c.fullName}</td>
                    <td className="py-2.5 font-mono">
                      {orders.filter((o) => o.pickupRepId === c.uid && o.pickupConfirmedAt).length}
                    </td>
                    <td className="py-2.5 font-mono">
                      {orders.filter((o) => o.deliveryRepId === c.uid && o.status === 'delivered').length}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
