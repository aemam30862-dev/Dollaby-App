import { useMemo, useState } from 'react';
import { Database, Loader2, Search } from 'lucide-react';
import { OrderStatusBadge } from '../../components/ui/StatusBadge';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { formatDateTime, formatTokens } from '../../lib/format';
import {
  hasPermission,
  ORDER_STATUS_LABELS,
  SERVICE_LABELS,
} from '../../lib/rbac';
import { searchOrdersArchive, transitionOrderStatus } from '../../services/orderService';
import type { AppUser, OrderRecord, OrderStatus, ServiceType } from '../../types/domain';

interface OrdersManagementProps {
  user: AppUser;
  orders: OrderRecord[];
  staff: AppUser[];
  currency: string;
  onRefresh: () => void;
  onOpenOrder: (order: OrderRecord) => void;
}

export function OrdersManagement({
  user,
  orders,
  staff,
  currency,
  onRefresh,
  onOpenOrder,
}: OrdersManagementProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [serviceFilter, setServiceFilter] = useState<ServiceType | 'all'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [archiveResults, setArchiveResults] = useState<OrderRecord[] | null>(null);
  const [searchingArchive, setSearchingArchive] = useState(false);

  const canAssign = hasPermission(user.role, 'orders:assign_courier', user.customPermissions);
  const couriers = staff.filter((s) => s.role === 'delivery_rep' && s.status === 'active');

  const sourceOrders = archiveResults ?? orders;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sourceOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (serviceFilter !== 'all' && o.serviceType !== serviceFilter) return false;
      if (archiveResults !== null) return true;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.flyerCode.toLowerCase().includes(q) ||
        o.customerPhone.includes(q) ||
        (o.areaName ?? '').toLowerCase().includes(q)
      );
    });
  }, [sourceOrders, archiveResults, search, statusFilter, serviceFilter]);

  const handleArchiveSearch = async () => {
    setSearchingArchive(true);
    setError(null);
    setSuccess(null);
    try {
      const results = await searchOrdersArchive(search, 200);
      setArchiveResults(results);
      setSuccess(`تم جلب ${results.length} طلب من الأرشيف الكامل لقاعدة البيانات.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر البحث في الأرشيف.');
    } finally {
      setSearchingArchive(false);
    }
  };

  const handleAssignCourier = async (
    order: OrderRecord,
    repId: string,
    kind: 'pickup' | 'delivery'
  ) => {
    const rep = couriers.find((c) => c.uid === repId);
    if (!rep) return;
    setBusyId(order.id);
    setError(null);
    setSuccess(null);
    try {
      await transitionOrderStatus({
        orderId: order.id,
        newStatus: kind === 'pickup' ? 'assigned_for_pickup' : 'assigned_for_delivery',
        actor: user,
        reason: `تعيين المندوب ${rep.fullName} لـ${kind === 'pickup' ? 'الاستلام' : 'التوصيل'}`,
        extraUpdates:
          kind === 'pickup'
            ? { pickupRepId: rep.uid, pickupRepName: rep.fullName }
            : { deliveryRepId: rep.uid, deliveryRepName: rep.fullName },
      });
      setSuccess(`تم تعيين ${rep.fullName} للطلب ${order.orderNumber}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعيين المندوب.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث برقم الطلب أو العميل أو كود الفلاير أو الهاتف..."
            className="w-full min-h-[40px] rounded-lg border border-slate-300 ps-9 pe-3 text-xs focus:border-[#0D9488] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as OrderStatus | 'all')}
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
        >
          <option value="all">كل الحالات</option>
          {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((st) => (
            <option key={st} value={st}>
              {ORDER_STATUS_LABELS[st]}
            </option>
          ))}
        </select>
        <select
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value as ServiceType | 'all')}
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
        >
          <option value="all">كل الخدمات</option>
          <option value="regular">عادية</option>
          <option value="express">إكسبريس</option>
        </select>
        <button
          type="button"
          disabled={searchingArchive}
          onClick={() => void handleArchiveSearch()}
          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#0D9488] bg-teal-50 px-3.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-100 disabled:opacity-60 cursor-pointer"
        >
          {searchingArchive ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Database className="h-3.5 w-3.5" />
          )}
          <span>بحث في الأرشيف الكامل</span>
        </button>
        {archiveResults !== null && (
          <button
            type="button"
            onClick={() => setArchiveResults(null)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            العودة لآخر الطلبات
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="لا توجد طلبات مطابقة"
          description="ستظهر هنا جميع الطلبات فور إنشائها من قبل العملاء في قاعدة البيانات."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">رقم الطلب</th>
                <th className="px-4 py-3 font-semibold">العميل</th>
                <th className="px-4 py-3 font-semibold">الفلاير</th>
                <th className="px-4 py-3 font-semibold">الخدمة / القطع</th>
                <th className="px-4 py-3 font-semibold">الحالة</th>
                <th className="px-4 py-3 font-semibold">السعر المعتمد</th>
                {canAssign && <th className="px-4 py-3 font-semibold">تعيين مندوب</th>}
                <th className="px-4 py-3 font-semibold">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((order) => (
                <tr key={order.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => onOpenOrder(order)}
                      className="font-mono font-bold text-[#0F2540] hover:text-[#0D9488] cursor-pointer"
                    >
                      {order.orderNumber}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-[#0F2540]">{order.customerName}</p>
                    <p className="font-mono text-[11px] text-slate-500" dir="ltr">
                      {order.customerPhone}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700">{order.flyerCode}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {SERVICE_LABELS[order.serviceType]} · {order.actualQuantity || order.expectedQuantity} قطعة
                    {order.areaName && (
                      <span className="block text-[11px] text-[#0D9488]">{order.areaName}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <OrderStatusBadge status={order.status} />
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-[#0F2540]">
                    {order.approvedPrice
                      ? formatTokens(order.approvedPrice.finalTotal)
                      : order.paymentCollectedAmount && order.paymentCollectedAmount > 0
                        ? `مخصوم: ${formatTokens(order.paymentCollectedAmount)}`
                        : 'بانتظار الفحص'}
                  </td>
                  {canAssign && (
                    <td className="px-4 py-3">
                      {order.status === 'awaiting_pickup' || order.status === 'created' ? (
                        <select
                          disabled={busyId === order.id || couriers.length === 0}
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) {
                              void handleAssignCourier(order, e.target.value, 'pickup');
                            }
                          }}
                          className="min-h-[32px] rounded border border-slate-300 bg-white px-2 text-[11px]"
                        >
                          <option value="">
                            {couriers.length === 0 ? 'لا يوجد مناديب' : 'مندوب استلام...'}
                          </option>
                          {couriers.map((c) => (
                            <option key={c.uid} value={c.uid}>
                              {c.fullName}
                            </option>
                          ))}
                        </select>
                      ) : order.status === 'ready_for_delivery' ? (
                        <select
                          disabled={busyId === order.id || couriers.length === 0}
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) {
                              void handleAssignCourier(order, e.target.value, 'delivery');
                            }
                          }}
                          className="min-h-[32px] rounded border border-slate-300 bg-white px-2 text-[11px]"
                        >
                          <option value="">
                            {couriers.length === 0 ? 'لا يوجد مناديب' : 'مندوب توصيل...'}
                          </option>
                          {couriers.map((c) => (
                            <option key={c.uid} value={c.uid}>
                              {c.fullName}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-slate-500">
                          {order.deliveryRepName || order.pickupRepName || '—'}
                        </span>
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                    {formatDateTime(order.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
