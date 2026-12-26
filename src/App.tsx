import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { BellRing, Loader2, ShieldCheck, X } from 'lucide-react';
import { auth, authFetch, isManualSessionActive } from './lib/firebase';
import { hasPermission, SERVICE_LABELS } from './lib/rbac';
import { formatCurrency, formatDateTime, formatTokens } from './lib/format';
import {
  getNotificationPrefs,
  playNotificationChime,
  showBrowserNotification,
  syncExistingPushSubscriptionSilently,
  unsubscribeFromBackgroundPush,
} from './lib/notifications';
import {
  initNativeAppChrome,
  setupNativePushNotifications,
  unregisterNativePushToken,
} from './lib/nativePush';
import { isNativeApp } from './lib/apiConfig';
import {
  changeOwnPassword,
  claimInitialSuperAdmin,
  fetchOwnPasswordStatus,
  logoutUser,
  restoreManualSession,
  syncCurrentAuthUser,
} from './services/authService';
import { DEFAULT_SYSTEM_SETTINGS } from './services/catalogService';
import { fetchTopupStatus } from './services/walletService';
import { AuthScreen } from './components/auth/AuthScreen';
import { CompleteProfileScreen } from './components/auth/CompleteProfileScreen';
import { AppShell, type NavSection } from './components/layout/AppShell';
import { OrderDetailDrawer } from './components/orders/OrderDetailDrawer';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { BannerNotice, EmptyState, LoadingPanel } from './components/ui/EmptyState';
import { OrderStatusBadge } from './components/ui/StatusBadge';

import { CustomerHome } from './modules/customer/CustomerHome';
import { NewOrderWizard } from './modules/customer/NewOrderWizard';
import { CustomerAddresses } from './modules/customer/CustomerAddresses';
import { CustomerWallet } from './modules/customer/CustomerWallet';
import { CourierPortal } from './modules/courier/CourierPortal';
import { OperationsCenter } from './modules/operations/OperationsCenter';
import { AdminDashboard } from './modules/admin/AdminDashboard';
import { OrdersManagement } from './modules/admin/OrdersManagement';
import { FlyerInventory } from './modules/admin/FlyerInventory';
import { CatalogAndPricing } from './modules/admin/CatalogAndPricing';
import { WalletAndFinance } from './modules/admin/WalletAndFinance';
import { RoutesAndAreas } from './modules/admin/RoutesAndAreas';
import { CustomersDirectory } from './modules/admin/CustomersDirectory';
import { StaffAndRbac } from './modules/admin/StaffAndRbac';
import { ComplaintsModule } from './modules/admin/ComplaintsModule';
import { ReportsModule } from './modules/admin/ReportsModule';
import { AuditLogsModule, NotificationsModule } from './modules/admin/AuditAndNotifications';
import { PromoVideoStudio } from './modules/admin/PromoVideoStudio';
import { SystemSettingsModule } from './modules/admin/SystemSettingsModule';

import type {
  AppNotification,
  AppUser,
  AuditLog,
  ClothingItem,
  ComplaintTicket,
  CustomerAddress,
  DeliveryRoute,
  FlyerBatch,
  FlyerRecord,
  OrderRecord,
  PaymentGatewayStatus,
  PaymentTopup,
  PricingVersion,
  ServiceArea,
  SystemSettings,
  WalletAccount,
  WalletTransaction,
} from './types/domain';

interface WorkspaceResponse {
  user: AppUser;
  bootstrapAvailable: boolean;
  settings: SystemSettings;
  catalog: ClothingItem[];
  notifications: AppNotification[];
  orders: OrderRecord[];
  addresses: CustomerAddress[];
  wallet: WalletAccount | null;
  wallets: WalletAccount[];
  walletTransactions: WalletTransaction[];
  paymentTopups: PaymentTopup[];
  paymentGateway: PaymentGatewayStatus;
  flyerBatches: FlyerBatch[];
  flyers: FlyerRecord[];
  areas: ServiceArea[];
  routes: DeliveryRoute[];
  allUsers: AppUser[];
  pricingVersions: PricingVersion[];
  tickets: ComplaintTicket[];
  auditLogs: AuditLog[];
  error?: string;
}

function defaultSectionForRole(role: AppUser['role']): NavSection {
  if (role === 'customer') return 'customer_home';
  if (role === 'delivery_rep') return 'courier_portal';
  if (role === 'operations_employee' || role === 'ironing_employee' || role === 'quality_control') {
    return 'operations';
  }
  if (role === 'flyer_manager') return 'flyers';
  if (role === 'accountant') return 'wallets_finance';
  if (role === 'delivery_manager') return 'routes_areas';
  if (role === 'customer_service') return 'complaints';
  return 'dashboard';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<AppUser | null>(null);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>('customer_home');
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);

  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [catalog, setCatalog] = useState<ClothingItem[]>([]);
  const [pricingVersions, setPricingVersions] = useState<PricingVersion[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const ordersRef = useRef<OrderRecord[]>([]);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [wallet, setWallet] = useState<WalletAccount | null>(null);
  const [wallets, setWallets] = useState<WalletAccount[]>([]);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
  const [paymentTopups, setPaymentTopups] = useState<PaymentTopup[]>([]);
  const [paymentGateway, setPaymentGateway] = useState<PaymentGatewayStatus>({
    configured: false,
    cardEnabled: false,
    walletEnabled: false,
    vodafoneCashEnabled: false,
    instapayEnabled: false,
    currency: 'EGP',
    tokenUnitValue: null,
  });
  const [paymentReturnNotice, setPaymentReturnNotice] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);
  const [flyerBatches, setFlyerBatches] = useState<FlyerBatch[]>([]);
  const [flyers, setFlyers] = useState<FlyerRecord[]>([]);
  const [areas, setAreas] = useState<ServiceArea[]>([]);
  const [routes, setRoutes] = useState<DeliveryRoute[]>([]);
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  const [tickets, setTickets] = useState<ComplaintTicket[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    title: string;
    body: string;
    orderId?: string | null;
  } | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);
  const [hasLocalPassword, setHasLocalPassword] = useState(true);

  const pulseInitRef = useRef(false);
  const seenNotifIdRef = useRef<string | null>(null);
  const seenUnreadRef = useRef<number>(0);
  const seenTopupsRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  const loadWorkspaceData = useCallback(async (updateSectionIfFirstLoad = false, silent = false) => {
    if (!silent) {
      setLoadingData(true);
      setLoadError(null);
    }
    try {
      const res = await authFetch('/api/workspace');
      const data = (await res.json().catch(() => ({}))) as WorkspaceResponse;
      if (!res.ok) {
        if (!silent) throw new Error(data.error || 'تعذر تحميل بيانات النظام.');
        return;
      }

      setUser(data.user);
      setBootstrapAvailable(Boolean(data.bootstrapAvailable));
      if (updateSectionIfFirstLoad) {
        setActiveSection(defaultSectionForRole(data.user.role));
      }
      setSettings({ ...DEFAULT_SYSTEM_SETTINGS, ...(data.settings ?? {}) });
      setCatalog(data.catalog ?? []);
      setNotifications(data.notifications ?? []);
      const nextOrders = data.orders ?? [];
      setOrders(nextOrders);
      setSelectedOrder((prev) =>
        prev ? nextOrders.find((o) => o.id === prev.id) ?? null : null
      );
      setAddresses(data.addresses ?? []);
      setWallet(data.wallet ?? null);
      setWallets(data.wallets ?? []);
      setWalletTransactions(data.walletTransactions ?? []);
      setPaymentTopups(data.paymentTopups ?? []);
      if (data.paymentGateway) {
        setPaymentGateway(data.paymentGateway);
      }
      setFlyerBatches(data.flyerBatches ?? []);
      setFlyers(data.flyers ?? []);
      setAreas(data.areas ?? []);
      setRoutes(data.routes ?? []);
      setAllUsers(data.allUsers ?? []);
      setPricingVersions(data.pricingVersions ?? []);
      setTickets(data.tickets ?? []);
      setAuditLogs(data.auditLogs ?? []);
    } catch (err) {
      if (!silent) {
        setLoadError(err instanceof Error ? err.message : 'تعذر تحميل بيانات النظام.');
      }
    } finally {
      if (!silent) {
        setLoadingData(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unsub: (() => void) | undefined;

    const init = async () => {
      const restored = await restoreManualSession();
      if (cancelled) return;

      if (restored) {
        setUser(restored.user);
        setBootstrapAvailable(restored.bootstrapAvailable);
        setActiveSection(defaultSectionForRole(restored.user.role));
        if (restored.user.role !== 'customer' || restored.user.profileCompleted) {
          await loadWorkspaceData(false);
        }
        if (!cancelled) setAuthReady(true);
      }

      unsub = onAuthStateChanged(auth, async (fbUser) => {
        if (cancelled) return;
        if (isManualSessionActive()) {
          setAuthReady(true);
          return;
        }
        if (!fbUser) {
          setUser(null);
          setBootstrapAvailable(false);
          setAuthReady(true);
          return;
        }
        try {
          const { user: synced, bootstrapAvailable: canBootstrap } = await syncCurrentAuthUser();
          if (cancelled) return;
          setUser(synced);
          setBootstrapAvailable(canBootstrap);
          setActiveSection(defaultSectionForRole(synced.role));
          if (synced.role !== 'customer' || synced.profileCompleted) {
            await loadWorkspaceData(false);
          }
        } catch (err) {
          if (!cancelled) {
            setLoadError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الحساب.');
            setUser(null);
          }
        } finally {
          if (!cancelled) setAuthReady(true);
        }
      });
    };

    void init();
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [loadWorkspaceData]);

  const handleAuthenticated = (loggedUser: AppUser, canBootstrap: boolean) => {
    setUser(loggedUser);
    setBootstrapAvailable(canBootstrap);
    setActiveSection(defaultSectionForRole(loggedUser.role));
    if (loggedUser.role !== 'customer' || loggedUser.profileCompleted) {
      void loadWorkspaceData(false);
    }
  };

  const handleProfileCompleted = (updatedUser: AppUser) => {
    setUser(updatedUser);
    setActiveSection(defaultSectionForRole(updatedUser.role));
    void loadWorkspaceData(false);
  };

  const handleClaimSuperAdmin = async () => {
    setBootstrapping(true);
    setLoadError(null);
    try {
      const { user: promoted } = await claimInitialSuperAdmin();
      setUser(promoted);
      setBootstrapAvailable(false);
      setActiveSection('dashboard');
      await loadWorkspaceData(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'تعذر تفعيل صلاحية المدير العام.');
    } finally {
      setBootstrapping(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const refId = params.get('payment_ref');
    if (!refId) return;

    setActiveSection('my_wallet');
    params.delete('payment_ref');
    const cleanQuery = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`
    );

    let cancelled = false;
    const verify = async (attempt = 0) => {
      try {
        const topup = await fetchTopupStatus(refId);
        if (cancelled) return;
        if (topup.status === 'paid') {
          setPaymentReturnNotice({
            tone: 'success',
            message: `تم تأكيد الدفع وإضافة ${formatCurrency(topup.amountEgp, topup.currency)}${
              topup.tokensAmount ? ` (${topup.tokensAmount} توكن)` : ''
            } إلى محفظتك تلقائياً.`,
          });
          void loadWorkspaceData(false);
        } else if (topup.status === 'failed' || topup.status === 'cancelled') {
          setPaymentReturnNotice({
            tone: 'error',
            message: topup.failureReason || 'لم تكتمل عملية الدفع، يمكنك المحاولة مرة أخرى.',
          });
          void loadWorkspaceData(false);
        } else if (attempt < 5) {
          setPaymentReturnNotice({
            tone: 'info',
            message: 'جاري تأكيد عملية الدفع من مزود الخدمة وإضافة الرصيد تلقائياً...',
          });
          window.setTimeout(() => void verify(attempt + 1), 2500);
        }
      } catch {
        if (!cancelled) {
          setPaymentReturnNotice({
            tone: 'info',
            message: 'تم الرجوع من بوابة الدفع، اضغط تحديث الحالة للاطلاع على أحدث حالة للعملية.',
          });
        }
      }
    };
    void verify();
    return () => {
      cancelled = true;
    };
  }, [user, loadWorkspaceData]);

  // Lightweight 15-second live notifications pulse + auto-sync
  useEffect(() => {
    if (!user || (user.role === 'customer' && !user.profileCompleted)) {
      pulseInitRef.current = false;
      seenNotifIdRef.current = null;
      return;
    }

    let cancelled = false;
    const poll = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        const res = await authFetch('/api/notifications/pulse');
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          unreadCount: number;
          latest: {
            id: string;
            title: string;
            body: string;
            type: string;
            orderId?: string | null;
            createdAt: string;
          } | null;
          pendingTopupsCount: number;
        };

        const latestId = data.latest?.id ?? null;
        if (!pulseInitRef.current) {
          pulseInitRef.current = true;
          seenNotifIdRef.current = latestId;
          seenUnreadRef.current = data.unreadCount;
          seenTopupsRef.current = data.pendingTopupsCount;
          return;
        }

        const isNewNotif = Boolean(latestId && latestId !== seenNotifIdRef.current);
        const countChanged =
          data.unreadCount !== seenUnreadRef.current ||
          data.pendingTopupsCount !== seenTopupsRef.current;

        seenNotifIdRef.current = latestId;
        seenUnreadRef.current = data.unreadCount;
        seenTopupsRef.current = data.pendingTopupsCount;

        if (isNewNotif || countChanged) {
          void loadWorkspaceData(false, true);
        }

        if (isNewNotif && data.latest) {
          const item = data.latest;
          setLiveToast({
            id: item.id,
            title: item.title,
            body: item.body,
            orderId: item.orderId ?? null,
          });
          if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = window.setTimeout(() => setLiveToast(null), 6500);

          const prefs = getNotificationPrefs();
          if (prefs.soundEnabled) playNotificationChime();
          if (prefs.browserEnabled) {
            showBrowserNotification(item.title, item.body, () => {
              setActiveSection('notifications');
            });
          }
        }
      } catch {
        // Ignore transient offline pulse errors
      }
    };

    void poll();
    const intervalId = window.setInterval(() => void poll(), 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [user?.uid, user?.profileCompleted, user?.role, loadWorkspaceData]);

  // Initialize native Android/iOS status bar & splash screen when running in Capacitor
  useEffect(() => {
    void initNativeAppChrome();
  }, []);

  // Keep background Web Push (web/PWA) or native FCM (Capacitor APK) bound to signed-in account
  useEffect(() => {
    if (!user || (user.role === 'customer' && !user.profileCompleted)) return;
    if (isNativeApp()) {
      void setupNativePushNotifications((orderId) => {
        void loadWorkspaceData(false, true);
        if (orderId) {
          const found = ordersRef.current.find((o) => o.id === orderId);
          if (found) {
            setSelectedOrder(found);
            return;
          }
        }
        setActiveSection('notifications');
      });
    } else {
      void syncExistingPushSubscriptionSilently();
    }
  }, [user?.uid, user?.profileCompleted, user?.role, loadWorkspaceData]);

  // Handle clicks on background push notifications (open order directly)
  useEffect(() => {
    if (!user || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string; orderId?: string | null } | undefined;
      if (msg?.type !== 'DOLABY_NOTIFICATION_CLICK') return;
      void loadWorkspaceData(false, true);
      if (msg.orderId) {
        const found = orders.find((o) => o.id === msg.orderId);
        if (found) {
          setSelectedOrder(found);
          return;
        }
      }
      setActiveSection('notifications');
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, [user?.uid, orders, loadWorkspaceData]);

  // Handle ?open_order= launched from a closed-app background notification
  useEffect(() => {
    if (!user || orders.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const openOrderId = params.get('open_order');
    if (!openOrderId) return;
    const target = orders.find((o) => o.id === openOrderId);
    params.delete('open_order');
    const cleanQuery = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`
    );
    if (target) {
      setSelectedOrder(target);
    } else {
      setActiveSection('notifications');
    }
  }, [user?.uid, orders]);

  // Handle Android home-screen app shortcuts (?action=new_order | wallet)
  useEffect(() => {
    if (!user || (user.role === 'customer' && !user.profileCompleted)) return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (!action) return;
    if (action === 'new_order' || action === 'wallet') {
      params.delete('action');
      const cleanQuery = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`
      );
      if (action === 'new_order' && hasPermission(user.role, 'orders:create', user.customPermissions)) {
        setActiveSection('new_order');
      } else if (action === 'wallet' && hasPermission(user.role, 'wallet:view_own', user.customPermissions)) {
        setActiveSection('my_wallet');
      }
    }
  }, [user?.uid, user?.role, user?.profileCompleted, user?.customPermissions]);

  const handleChangeOwnPassword = async (e: FormEvent) => {
    e.preventDefault();
    setPassError(null);
    setPassSuccess(null);
    if (newPass.length < 6) {
      setPassError('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.');
      return;
    }
    if (newPass !== confirmPass) {
      setPassError('تأكيد كلمة المرور غير مطابق.');
      return;
    }
    setPassBusy(true);
    try {
      const result = await changeOwnPassword(hasLocalPassword ? curPass : '', newPass);
      if (result.created) {
        setHasLocalPassword(true);
        setPassSuccess(
          'تم إنشاء كلمة المرور بنجاح! تقدر الآن تسجّل دخول في تطبيق الأندرويد ببريدك الإلكتروني أو رقم التلفون وهذه الكلمة.'
        );
      } else {
        setPassSuccess('تم تغيير كلمة المرور بنجاح وتم تأمين حسابك وإغلاق الجلسات القديمة.');
      }
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
    } catch (err) {
      setPassError(err instanceof Error ? err.message : 'تعذر حفظ كلمة المرور.');
    } finally {
      setPassBusy(false);
    }
  };

  const handleLogout = async () => {
    await Promise.all([
      unsubscribeFromBackgroundPush().catch(() => {}),
      unregisterNativePushToken().catch(() => {}),
    ]);
    await logoutUser();
    pulseInitRef.current = false;
    seenNotifIdRef.current = null;
    setLiveToast(null);
    setPasswordModalOpen(false);
    setUser(null);
    setBootstrapAvailable(false);
    setOrders([]);
    setAddresses([]);
    setWallet(null);
    setWallets([]);
    setWalletTransactions([]);
    setPaymentTopups([]);
    setPaymentReturnNotice(null);
    setFlyerBatches([]);
    setFlyers([]);
    setAreas([]);
    setRoutes([]);
    setAllUsers([]);
    setTickets([]);
    setNotifications([]);
    setAuditLogs([]);
    setSelectedOrder(null);
  };

  const refresh = () => {
    if (user) void loadWorkspaceData(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F6F9]">
        <LoadingPanel label="جاري تحميل نظام دولابي..." />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} />
        <OfflineIndicator />
      </>
    );
  }

  if (user.role === 'customer' && !user.profileCompleted) {
    return (
      <>
        <CompleteProfileScreen
          user={user}
          bootstrapAvailable={bootstrapAvailable}
          bootstrapping={bootstrapping}
          onClaimSuperAdmin={() => void handleClaimSuperAdmin()}
          onCompleted={handleProfileCompleted}
          onLogout={() => void handleLogout()}
        />
        <OfflineIndicator />
      </>
    );
  }

  const customers = allUsers.filter((u) => u.role === 'customer');
  const staff = allUsers.filter((u) => u.role !== 'customer');

  return (
    <AppShell
      user={user}
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      notifications={notifications}
      onLogout={() => void handleLogout()}
      onOpenChangePassword={() => {
        setPassError(null);
        setPassSuccess(null);
        setCurPass('');
        setNewPass('');
        setConfirmPass('');
        setHasLocalPassword(true);
        setPasswordModalOpen(true);
        void fetchOwnPasswordStatus()
          .then((s) => setHasLocalPassword(s.hasPassword))
          .catch(() => {});
      }}
    >
      {liveToast && (
        <div className="fixed top-4 inset-x-4 mx-auto z-[60] max-w-md rounded-xl border border-[#0D9488] bg-[#0F2540] text-white shadow-xl p-3.5 flex items-start gap-3">
          <BellRing className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" />
          <button
            type="button"
            onClick={() => {
              const targetOrder = liveToast.orderId
                ? orders.find((o) => o.id === liveToast.orderId)
                : null;
              if (targetOrder) {
                setSelectedOrder(targetOrder);
              } else {
                setActiveSection('notifications');
              }
              setLiveToast(null);
            }}
            className="flex-1 text-start cursor-pointer min-w-0"
          >
            <p className="text-xs font-bold text-white truncate">{liveToast.title}</p>
            <p className="text-[11px] text-slate-200 mt-0.5 line-clamp-2">{liveToast.body}</p>
          </button>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="إغلاق التنبيه"
            className="text-slate-300 hover:text-white cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {bootstrapAvailable && user.role !== 'super_admin' && (
        <div className="mb-5 rounded-xl border border-[#0D9488]/40 bg-teal-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldCheck className="h-5 w-5 text-[#0D9488] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-[#0F2540]">
              <p className="font-bold">إعداد المدير العام (مرة واحدة فقط)</p>
              <p className="text-slate-600 mt-0.5">
                لا يوجد مدير عام مسجل بعد. اضغط لتفعيل حسابك كمدير عام للتحكم الكامل في دولابي.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={bootstrapping}
            onClick={() => void handleClaimSuperAdmin()}
            className="min-h-[40px] rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white hover:bg-[#163254] disabled:opacity-60 cursor-pointer"
          >
            {bootstrapping ? 'جاري التفعيل...' : 'تفعيل كمدير عام'}
          </button>
        </div>
      )}

      {loadError && (
        <div className="mb-4">
          <BannerNotice
            tone="warning"
            message={loadError}
            onDismiss={() => setLoadError(null)}
          />
        </div>
      )}

      {loadingData && orders.length === 0 && catalog.length === 0 ? (
        <LoadingPanel />
      ) : (
        <>
          {activeSection === 'customer_home' && (
            <CustomerHome
              user={user}
              orders={orders}
              wallet={wallet}
              currency={settings.currency}
              onNavigate={setActiveSection}
              onOpenOrder={setSelectedOrder}
            />
          )}

          {activeSection === 'new_order' && (
            <NewOrderWizard
              user={user}
              catalog={catalog}
              addresses={addresses}
              areas={areas}
              wallet={wallet}
              settings={settings}
              onGoToAddresses={() => setActiveSection('addresses')}
              onGoToWallet={() => setActiveSection('my_wallet')}
              onOrderCreated={(newOrder) => {
                refresh();
                setSelectedOrder(newOrder);
                setActiveSection('my_orders');
              }}
            />
          )}

          {activeSection === 'my_orders' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-[#0F2540]">طلباتي</h2>
                <button
                  type="button"
                  onClick={() => setActiveSection('new_order')}
                  className="min-h-[38px] rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  طلب جديد
                </button>
              </div>
              {orders.length === 0 ? (
                <EmptyState
                  title="لا توجد طلبات مسجلة بعد"
                  description="أنشئ أول طلب لك الآن باستخدام كود الفلاير."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {orders.map((order) => (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => setSelectedOrder(order)}
                      className="rounded-xl border border-slate-200 bg-white p-5 text-start hover:border-[#0D9488] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-bold text-[#0F2540]">
                          {order.orderNumber}
                        </span>
                        <OrderStatusBadge status={order.status} />
                      </div>
                      <p className="mt-2 text-xs text-slate-600">
                        {order.expectedQuantity} قطعة · {SERVICE_LABELS[order.serviceType]} · فلاير{' '}
                        <span className="font-mono">{order.flyerCode}</span>
                      </p>
                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className="font-medium text-[#0D9488]">
                          {order.approvedPrice
                            ? formatTokens(order.approvedPrice.finalTotal)
                            : order.paymentCollectedAmount && order.paymentCollectedAmount > 0
                              ? `مخصوم: ${formatTokens(order.paymentCollectedAmount)}`
                              : 'بانتظار الفحص'}
                        </span>
                        <span className="font-mono text-slate-400">
                          {formatDateTime(order.createdAt)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeSection === 'addresses' && (
            <CustomerAddresses user={user} addresses={addresses} onRefresh={refresh} />
          )}

          {activeSection === 'my_wallet' && (
            <CustomerWallet
              wallet={wallet}
              transactions={walletTransactions}
              paymentTopups={paymentTopups}
              paymentGateway={paymentGateway}
              settings={settings}
              currency={settings.currency}
              tokenUnitValue={settings.tokenUnitValue}
              returnNotice={paymentReturnNotice}
              onDismissReturnNotice={() => setPaymentReturnNotice(null)}
              onRefresh={refresh}
            />
          )}

          {activeSection === 'courier_portal' && (
            <CourierPortal
              user={user}
              orders={orders}
              routes={routes}
              areas={areas}
              settings={settings}
              onRefresh={refresh}
              onOpenOrder={setSelectedOrder}
            />
          )}

          {activeSection === 'dashboard' && (
            <AdminDashboard
              orders={orders}
              customersCount={customers.length}
              staff={staff}
              flyers={flyers}
              walletTransactions={walletTransactions}
              currency={settings.currency}
            />
          )}

          {activeSection === 'orders_mgmt' && (
            <OrdersManagement
              user={user}
              orders={orders}
              staff={staff}
              currency={settings.currency}
              onRefresh={refresh}
              onOpenOrder={setSelectedOrder}
            />
          )}

          {activeSection === 'operations' && (
            <OperationsCenter
              user={user}
              orders={orders}
              catalog={catalog}
              settings={settings}
              onRefresh={refresh}
              onOpenOrder={setSelectedOrder}
            />
          )}

          {activeSection === 'flyers' && (
            <FlyerInventory
              user={user}
              batches={flyerBatches}
              flyers={flyers}
              onRefresh={refresh}
            />
          )}

          {activeSection === 'catalog_pricing' && (
            <CatalogAndPricing
              user={user}
              catalog={catalog}
              pricingVersions={pricingVersions}
              settings={settings}
              onRefresh={refresh}
            />
          )}

          {activeSection === 'wallets_finance' && (
            <WalletAndFinance
              user={user}
              wallets={wallets}
              transactions={walletTransactions}
              paymentTopups={paymentTopups}
              paymentGateway={paymentGateway}
              currency={settings.currency}
              onRefresh={refresh}
            />
          )}

          {activeSection === 'routes_areas' && (
            <RoutesAndAreas
              user={user}
              areas={areas}
              routes={routes}
              staff={staff}
              orders={orders}
              currency={settings.currency}
              onRefresh={refresh}
            />
          )}

          {activeSection === 'customers' && (
            <CustomersDirectory
              customers={customers}
              orders={orders}
              wallets={wallets}
              currency={settings.currency}
              canResetPassword={hasPermission(user.role, 'staff:manage', user.customPermissions)}
            />
          )}

          {activeSection === 'staff_rbac' && (
            <StaffAndRbac user={user} allUsers={allUsers} onRefresh={refresh} />
          )}

          {activeSection === 'complaints' && (
            <ComplaintsModule
              user={user}
              tickets={tickets}
              orders={orders}
              onRefresh={refresh}
            />
          )}

          {activeSection === 'reports' && (
            <ReportsModule
              orders={orders}
              flyers={flyers}
              walletTransactions={walletTransactions}
              tickets={tickets}
              staff={staff}
              currency={settings.currency}
            />
          )}

          {activeSection === 'audit_logs' && <AuditLogsModule logs={auditLogs} />}

          {activeSection === 'notifications' && (
            <NotificationsModule
              notifications={notifications}
              settings={settings}
              canConfigure={hasPermission(user.role, 'notifications:configure', user.customPermissions)}
              onRefresh={refresh}
            />
          )}

          {activeSection === 'promo_video' && (
            <PromoVideoStudio settings={settings} />
          )}

          {activeSection === 'settings' && (
            <SystemSettingsModule user={user} settings={settings} onRefresh={refresh} />
          )}
        </>
      )}

      <OrderDetailDrawer
        order={selectedOrder}
        user={user}
        settings={settings}
        onClose={() => setSelectedOrder(null)}
        onOrderUpdated={refresh}
      />
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleChangeOwnPassword(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0F2540]">
                  {hasLocalPassword ? 'تغيير كلمة المرور' : 'إنشاء كلمة مرور للتطبيق'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {hasLocalPassword
                    ? 'لحماية حسابك، سيتم إغلاق أي جلسات قديمة على الأجهزة الأخرى.'
                    : 'حسابك مسجل عبر Google — أنشئ كلمة مرور لتسجيل الدخول مباشرة في تطبيق الأندرويد.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="text-slate-400 hover:text-[#0F2540] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {passError && (
              <BannerNotice tone="error" message={passError} onDismiss={() => setPassError(null)} />
            )}
            {passSuccess && (
              <BannerNotice
                tone="success"
                message={passSuccess}
                onDismiss={() => setPassSuccess(null)}
              />
            )}
            <div className="space-y-3 text-xs">
              {hasLocalPassword && (
                <div>
                  <label className="block font-semibold text-[#0F2540] mb-1">كلمة المرور الحالية</label>
                  <input
                    type="password"
                    required
                    value={curPass}
                    onChange={(e) => setCurPass(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-[#0F2540] mb-1">كلمة المرور الجديدة</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#0F2540] mb-1">تأكيد كلمة المرور الجديدة</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="min-h-[40px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                إغلاق
              </button>
              <button
                type="submit"
                disabled={passBusy}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-5 text-xs font-bold text-white disabled:opacity-60 cursor-pointer"
              >
                {passBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>حفظ كلمة المرور</span>
              </button>
            </div>
          </form>
        </div>
      )}
      <OfflineIndicator />
    </AppShell>
  );
}
