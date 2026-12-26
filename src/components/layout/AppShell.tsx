import { useState, type ReactNode } from 'react';
import {
  Bell,
  ClipboardList,
  Factory,
  FileBarChart2,
  Home,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  MessageSquareWarning,
  PlusCircle,
  QrCode,
  Route,
  ScrollText,
  Settings,
  Shield,
  Shirt,
  Truck,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { DolabyLogo } from '../ui/DolabyLogo';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { hasPermission, ROLE_LABELS } from '../../lib/rbac';
import type { AppNotification, AppUser, Permission } from '../../types/domain';

export type NavSection =
  | 'customer_home'
  | 'new_order'
  | 'my_orders'
  | 'addresses'
  | 'my_wallet'
  | 'courier_portal'
  | 'dashboard'
  | 'orders_mgmt'
  | 'operations'
  | 'flyers'
  | 'catalog_pricing'
  | 'wallets_finance'
  | 'routes_areas'
  | 'customers'
  | 'staff_rbac'
  | 'complaints'
  | 'notifications'
  | 'reports'
  | 'audit_logs'
  | 'promo_video'
  | 'settings';

interface NavItem {
  id: NavSection;
  label: string;
  icon: ReactNode;
  permission?: Permission;
  rolesOnly?: AppUser['role'][];
}

const NAV_ITEMS: NavItem[] = [
  // Customer navigation
  { id: 'customer_home', label: 'الرئيسية', icon: <Home className="h-[18px] w-[18px]" />, rolesOnly: ['customer'] },
  { id: 'new_order', label: 'طلب جديد', icon: <PlusCircle className="h-[18px] w-[18px]" />, permission: 'orders:create' },
  { id: 'my_orders', label: 'طلباتي', icon: <ClipboardList className="h-[18px] w-[18px]" />, permission: 'orders:view_own' },
  { id: 'addresses', label: 'عناويني', icon: <MapPin className="h-[18px] w-[18px]" />, rolesOnly: ['customer'] },
  { id: 'my_wallet', label: 'محفظتي', icon: <Wallet className="h-[18px] w-[18px]" />, permission: 'wallet:view_own' },

  // Courier portal
  { id: 'courier_portal', label: 'مهام المندوب', icon: <Truck className="h-[18px] w-[18px]" />, permission: 'pickup:execute' },

  // Admin & Operations
  { id: 'dashboard', label: 'لوحة التحكم', icon: <LayoutDashboard className="h-[18px] w-[18px]" />, permission: 'dashboard:view' },
  { id: 'orders_mgmt', label: 'إدارة الطلبات', icon: <ClipboardList className="h-[18px] w-[18px]" />, permission: 'orders:view_all' },
  { id: 'operations', label: 'مركز التشغيل', icon: <Factory className="h-[18px] w-[18px]" />, permission: 'operations:inspect' },
  { id: 'flyers', label: 'الفلايرز و QR', icon: <QrCode className="h-[18px] w-[18px]" />, permission: 'flyers:view' },
  { id: 'catalog_pricing', label: 'الكتالوج والأسعار', icon: <Shirt className="h-[18px] w-[18px]" />, permission: 'catalog:manage' },
  { id: 'wallets_finance', label: 'المحافظ والمالية', icon: <Wallet className="h-[18px] w-[18px]" />, permission: 'wallet:view_all' },
  { id: 'routes_areas', label: 'الخطوط والمناطق', icon: <Route className="h-[18px] w-[18px]" />, permission: 'routes:manage' },
  { id: 'customers', label: 'العملاء', icon: <Users className="h-[18px] w-[18px]" />, permission: 'customers:view' },
  { id: 'staff_rbac', label: 'الموظفون والصلاحيات', icon: <Shield className="h-[18px] w-[18px]" />, permission: 'staff:manage' },
  { id: 'complaints', label: 'الشكاوى والدعم', icon: <MessageSquareWarning className="h-[18px] w-[18px]" /> },
  { id: 'reports', label: 'التقارير والتحليلات', icon: <FileBarChart2 className="h-[18px] w-[18px]" />, permission: 'reports:view' },
  { id: 'audit_logs', label: 'سجل التدقيق', icon: <ScrollText className="h-[18px] w-[18px]" />, permission: 'audit:view' },
  { id: 'notifications', label: 'الإشعارات', icon: <Bell className="h-[18px] w-[18px]" />, permission: 'notifications:view' },
  { id: 'promo_video', label: 'الفيديو التسويقي', icon: <Video className="h-[18px] w-[18px]" />, permission: 'settings:manage' },
  { id: 'settings', label: 'إعدادات النظام', icon: <Settings className="h-[18px] w-[18px]" />, permission: 'settings:manage' },
];

interface AppShellProps {
  user: AppUser;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  notifications: AppNotification[];
  onLogout: () => void;
  onOpenChangePassword?: () => void;
  children: ReactNode;
}

export function AppShell({
  user,
  activeSection,
  onSelectSection,
  notifications,
  onLogout,
  onOpenChangePassword,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (item.rolesOnly && !item.rolesOnly.includes(user.role)) return false;
    if (item.permission) return hasPermission(user.role, item.permission, user.customPermissions);
    return true;
  });

  // Include operations view for ironing & qc employees
  if (
    (user.role === 'ironing_employee' || user.role === 'quality_control') &&
    !visibleNav.some((n) => n.id === 'operations')
  ) {
    visibleNav.unshift({
      id: 'operations',
      label: 'مركز التشغيل',
      icon: <Factory className="h-[18px] w-[18px]" />,
    });
  }

  const unreadCount = notifications.filter((n) => !n.read).length;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0F2540] text-white">
      <div className="flex h-16 items-center justify-between px-5 border-b border-white/10">
        <DolabyLogo inverted />
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10"
          aria-label="إغلاق القائمة"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {visibleNav.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0D9488] text-white'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'notifications' && unreadCount > 0 && (
                <span className="font-mono text-[11px] font-semibold bg-white text-[#0F2540] rounded px-1.5 py-0.5 tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-4 space-y-3">
        <div>
          <p className="text-sm font-semibold text-white truncate">{user.fullName}</p>
          <p className="text-xs text-teal-300 truncate">{ROLE_LABELS[user.role]}</p>
        </div>
        <PWAInstallButton variant="sidebar" showFallback />
        {onOpenChangePassword && (
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenChangePassword();
            }}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <KeyRound className="h-4 w-4" />
            <span>تغيير كلمة المرور</span>
          </button>
        )}
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          <span>تسجيل الخروج</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F6F9]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="w-72 max-w-[82vw] h-full shadow-xl">{sidebarContent}</div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-slate-950/50"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 border-b border-slate-200 bg-white px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="فتح القائمة"
              className="lg:hidden flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-[#0F2540] cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="lg:hidden">
              <DolabyLogo compact />
            </div>
            <div className="hidden sm:block min-w-0">
              <h1 className="text-base font-bold text-[#0F2540] truncate">
                {visibleNav.find((n) => n.id === activeSection)?.label || 'دولابي'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton variant="compact" />
            <button
              type="button"
              onClick={() => onSelectSection('notifications')}
              aria-label="الإشعارات"
              className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:text-[#0F2540] hover:bg-slate-50 cursor-pointer"
            >
              <Bell className="h-[18px] w-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -start-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0D9488] px-1 text-[10px] font-bold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            <span className="hidden md:inline-block text-xs text-slate-500">
              {ROLE_LABELS[user.role]} · مصر (EGP)
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
