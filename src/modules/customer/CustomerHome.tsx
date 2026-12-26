import { MapPin, PlusCircle, Wallet, MessageSquareWarning } from 'lucide-react';
import { OrderStatusBadge } from '../../components/ui/StatusBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { formatDateTime, formatTokens } from '../../lib/format';
import { SERVICE_LABELS } from '../../lib/rbac';
import type { AppUser, OrderRecord, WalletAccount } from '../../types/domain';
import type { NavSection } from '../../components/layout/AppShell';

interface CustomerHomeProps {
  user: AppUser;
  orders: OrderRecord[];
  wallet: WalletAccount | null;
  currency: string;
  onNavigate: (section: NavSection) => void;
  onOpenOrder: (order: OrderRecord) => void;
}

export function CustomerHome({
  user,
  orders,
  wallet,
  currency,
  onNavigate,
  onOpenOrder,
}: CustomerHomeProps) {
  const activeOrders = orders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled');
  const completedCount = orders.filter((o) => o.status === 'delivered').length;

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-2xl bg-[#0F2540] text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
        <div>
          <p className="text-xs text-teal-300 font-medium">أهلاً بك في دولابي</p>
          <h2 className="mt-1 text-2xl sm:text-3xl font-bold">{user.fullName}</h2>
          <p className="mt-2 text-sm text-slate-300 max-w-lg">
            اطلب استلام ملابسك باستخدام كود الفلاير، وتابع حالة الفحص والكي والتوصيل حتى استلامها برمز الأمان OTP.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('new_order')}
          className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-6 text-sm font-semibold text-white hover:bg-[#0F766E] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PlusCircle className="h-5 w-5" />
          <span>إنشاء طلب جديد</span>
        </button>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">الطلبات النشطة</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F2540] tabular-nums">
            {activeOrders.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">الطلبات المكتملة</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F2540] tabular-nums">
            {completedCount}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('my_wallet')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-start hover:border-[#0D9488] transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-500">رصيد التوكنز</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0D9488] tabular-nums">
            {formatTokens(wallet?.balance ?? 0)}
          </p>
        </button>
      </div>

      {/* Quick Shortcuts */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('addresses')}
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-start hover:border-[#0D9488] cursor-pointer"
        >
          <MapPin className="h-5 w-5 text-[#0D9488]" />
          <div>
            <p className="text-sm font-semibold text-[#0F2540]">العناوين المحفوظة</p>
            <p className="text-xs text-slate-500">إدارة مواقع الاستلام والتوصيل</p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('my_wallet')}
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-start hover:border-[#0D9488] cursor-pointer"
        >
          <Wallet className="h-5 w-5 text-[#0D9488]" />
          <div>
            <p className="text-sm font-semibold text-[#0F2540]">المحفظة والحركات</p>
            <p className="text-xs text-slate-500">مراجعة الرصيد وسجل التوكنز</p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('complaints')}
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-start hover:border-[#0D9488] cursor-pointer"
        >
          <MessageSquareWarning className="h-5 w-5 text-[#0D9488]" />
          <div>
            <p className="text-sm font-semibold text-[#0F2540]">الدعم والشكاوى</p>
            <p className="text-xs text-slate-500">إرسال تذكرة أو متابعة استفسار</p>
          </div>
        </button>
      </div>

      {/* Active Orders List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0F2540]">الطلبات الحالية</h3>
          {orders.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('my_orders')}
              className="text-xs font-medium text-[#0D9488] hover:underline cursor-pointer"
            >
              عرض كل الطلبات ({orders.length})
            </button>
          )}
        </div>

        {activeOrders.length === 0 ? (
          <EmptyState
            title="لا توجد طلبات نشطة حالياً"
            description="ابدأ أول طلب الآن باستخدام كود فلاير دولابي واختيار 3 قطع على الأقل."
            action={
              <button
                type="button"
                onClick={() => onNavigate('new_order')}
                className="rounded-lg bg-[#0F2540] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163254] cursor-pointer"
              >
                إنشاء طلب جديد
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeOrders.map((order) => (
              <button
                key={order.id}
                type="button"
                onClick={() => onOpenOrder(order)}
                className="rounded-xl border border-slate-200 bg-white p-5 text-start hover:border-[#0D9488] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-[#0F2540]">
                    {order.orderNumber}
                  </span>
                  <OrderStatusBadge status={order.status} />
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    {order.expectedQuantity} قطعة · {SERVICE_LABELS[order.serviceType]}
                  </span>
                  <span className="font-mono">{formatDateTime(order.createdAt)}</span>
                </div>
                <p className="mt-2 text-xs font-medium text-[#0D9488]">
                  {order.approvedPrice
                    ? `الإجمالي المعتمد: ${formatTokens(order.approvedPrice.finalTotal)}`
                    : order.paymentCollectedAmount && order.paymentCollectedAmount > 0
                      ? `مخصوم عند الإرسال: ${formatTokens(order.paymentCollectedAmount)}`
                      : 'في انتظار الفحص'}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
