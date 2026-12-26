import { useCallback, useEffect, useState } from 'react';
import {
  BellOff,
  BellRing,
  CheckCheck,
  Loader2,
  Send,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { markAllNotificationsRead, markNotificationRead } from '../../lib/audit';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { formatDateTime } from '../../lib/format';
import {
  getBackgroundPushState,
  getBrowserNotificationPermission,
  getNotificationPrefs,
  playNotificationChime,
  sendBackgroundPushTest,
  setNotificationPrefs,
  subscribeToBackgroundPush,
  unsubscribeFromBackgroundPush,
  type BackgroundPushState,
} from '../../lib/notifications';
import { ROLE_LABELS } from '../../lib/rbac';
import type { AppNotification, AuditLog, SystemSettings } from '../../types/domain';

export function AuditLogsModule({ logs }: { logs: AuditLog[] }) {
  const [filter, setFilter] = useState('');
  const filtered = logs.filter((l) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return (
      l.action.toLowerCase().includes(q) ||
      l.userName.toLowerCase().includes(q) ||
      l.entityType.toLowerCase().includes(q) ||
      l.entityId.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0F2540]">سجل التدقيق الأمني (Audit Logs)</h2>
          <p className="text-xs text-slate-500">سجل غير قابل للتعديل أو الحذف لكل العمليات الحساسة داخل النظام.</p>
        </div>
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="تصفية بالعملية أو المستخدم..."
          className="min-h-[38px] w-full sm:w-64 rounded-lg border border-slate-300 bg-white px-3 text-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="لا توجد سجلات مطابقة" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-slate-200 bg-[#F4F6F9] text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">العملية</th>
                <th className="px-4 py-3 font-semibold">المستخدم</th>
                <th className="px-4 py-3 font-semibold">الكيان</th>
                <th className="px-4 py-3 font-semibold">التغيير / السبب</th>
                <th className="px-4 py-3 font-semibold">الوقت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3 font-mono font-semibold text-[#0F2540]">{l.action}</td>
                  <td className="px-4 py-3">
                    {l.userName} <span className="text-slate-400">({ROLE_LABELS[l.userRole]})</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600">
                    {l.entityType}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {l.newValue || l.reason || '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                    {formatDateTime(l.createdAt)}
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

export function NotificationsModule({
  notifications,
  settings,
  canConfigure,
  onRefresh,
}: {
  notifications: AppNotification[];
  settings: SystemSettings;
  canConfigure: boolean;
  onRefresh: () => void;
}) {
  const [prefs, setPrefs] = useState(() => getNotificationPrefs());
  const [permission, setPermission] = useState(() => getBrowserNotificationPermission());
  const [pushState, setPushState] = useState<BackgroundPushState | null>(null);
  const [busyAll, setBusyAll] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'info' | 'error'; message: string } | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const refreshPushState = useCallback(async () => {
    const state = await getBackgroundPushState();
    setPushState(state);
    setPermission(getBrowserNotificationPermission());
  }, []);

  useEffect(() => {
    void refreshPushState();
  }, [refreshPushState]);

  const markRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      onRefresh();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذر تحديث الإشعار.',
      });
    }
  };

  const handleMarkAll = async () => {
    setBusyAll(true);
    setNotice(null);
    try {
      await markAllNotificationsRead();
      setNotice({ tone: 'success', message: 'تم تحديد جميع الإشعارات كمقروءة.' });
      onRefresh();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذر تحديث الإشعارات.',
      });
    } finally {
      setBusyAll(false);
    }
  };

  const handleEnableBackgroundPush = async () => {
    setPushBusy(true);
    setNotice(null);
    try {
      const result = await subscribeToBackgroundPush();
      setPermission(getBrowserNotificationPermission());
      if (result.ok) {
        const next = { ...prefs, browserEnabled: true, soundEnabled: true };
        setPrefs(next);
        setNotificationPrefs(next);
        playNotificationChime();
        setNotice({ tone: 'success', message: result.message });
      } else {
        setNotice({ tone: 'info', message: result.message });
      }
      await refreshPushState();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذر تفعيل إشعارات الخلفية.',
      });
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableBackgroundPush = async () => {
    setPushBusy(true);
    setNotice(null);
    try {
      const result = await unsubscribeFromBackgroundPush();
      const next = { ...prefs, browserEnabled: false };
      setPrefs(next);
      setNotificationPrefs(next);
      setNotice({ tone: 'info', message: result.message });
      await refreshPushState();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذر إيقاف إشعارات الخلفية.',
      });
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendBackgroundTest = async () => {
    setTestBusy(true);
    setNotice(null);
    try {
      const result = await sendBackgroundPushTest();
      setNotice({ tone: result.ok ? 'success' : 'error', message: result.message });
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذر إرسال الإشعار التجريبي.',
      });
    } finally {
      setTestBusy(false);
    }
  };

  const toggleSound = () => {
    const next = { ...prefs, soundEnabled: !prefs.soundEnabled };
    setPrefs(next);
    setNotificationPrefs(next);
    if (next.soundEnabled) playNotificationChime();
  };

  const isBgActiveHere = Boolean(pushState?.subscribedOnThisDevice && permission === 'granted');

  return (
    <div className="space-y-5">
      {notice && (
        <BannerNotice tone={notice.tone} message={notice.message} onDismiss={() => setNotice(null)} />
      )}

      {/* Controls Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2540]">إشعارات الخلفية والتنبيهات الفورية</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              فعّل إشعارات الخلفية على كل موبايل أو جهاز لتصلك الطلبات الجديدة والتحويلات{' '}
              <strong>حتى لو التطبيق مقفول تماماً أو الشاشة مغلقة</strong>.
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              disabled={busyAll}
              onClick={() => void handleMarkAll()}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#0D9488] px-3.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-50 disabled:opacity-60 cursor-pointer"
            >
              <CheckCheck className="h-4 w-4" />
              <span>تحديد الكل كمقروء ({unreadCount})</span>
            </button>
          )}
        </div>

        {/* Status badge */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold ${
              isBgActiveHere
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>
              {isBgActiveHere
                ? `إشعارات الخلفية مفعّلة على هذا الجهاز (${pushState?.deviceCount ?? 1} جهاز مربوط بحسابك)`
                : pushState && !pushState.serviceWorkerReady && pushState.supported
                  ? 'اضغط التفعيل بعد فتح التطبيق من رابط النشر (Publish)'
                  : 'إشعارات الخلفية غير مفعّلة على هذا الجهاز بعد'}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {!isBgActiveHere ? (
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleEnableBackgroundPush()}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#0D9488] px-4 font-bold text-white hover:bg-[#0F766E] disabled:opacity-60 cursor-pointer"
            >
              {pushBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
              <span>تفعيل إشعارات الخلفية والصوت</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={testBusy}
                onClick={() => void handleSendBackgroundTest()}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#0F2540] px-4 font-bold text-white hover:bg-[#163254] disabled:opacity-60 cursor-pointer"
              >
                {testBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span>إرسال إشعار تجريبي للخلفية</span>
              </button>
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void handleDisableBackgroundPush()}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
              >
                <BellOff className="h-4 w-4" />
                <span>إيقاف على هذا الجهاز</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleSound}
            className={`min-h-[42px] inline-flex items-center gap-2 rounded-lg border px-4 font-semibold cursor-pointer ${
              prefs.soundEnabled
                ? 'border-[#0F2540]/20 bg-slate-50 text-[#0F2540]'
                : 'border-slate-300 bg-white text-slate-500'
            }`}
          >
            {prefs.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span>{prefs.soundEnabled ? 'صوت التنبيه: مفعّل' : 'صوت التنبيه: صامت'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playNotificationChime();
              setNotice({ tone: 'info', message: 'تم تشغيل نغمة التنبيه التجريبية.' });
            }}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            تجربة الصوت
          </button>
        </div>

        {/* iPhone Safari hint */}
        {pushState?.isIOS && !pushState.isStandalone && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
            <strong>ملاحظة لمستخدمي iPhone:</strong> علشان توصلك الإشعارات والتطبيق مقفول على iOS،
            افتح الموقع في Safari → اضغط زرار <strong>المشاركة (Share)</strong> → اختار{' '}
            <strong>إضافة إلى الشاشة الرئيسية</strong> → وبعدين افتح دولابي من الأيقونة واضغط «تفعيل
            إشعارات الخلفية والصوت».
          </div>
        )}

        {canConfigure && (
          <div className="border-t border-slate-100 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3">
              <p className="font-bold text-emerald-900">1. داخل التطبيق لحظياً</p>
              <p className="text-emerald-800 mt-1">
                مفعّلة تلقائياً (تحديث كل 15 ثانية + شريط إشعار عائم + نغمة صوتية).
              </p>
            </div>
            <div className="rounded-lg bg-teal-50 border border-teal-200 p-3">
              <p className="font-bold text-[#0F2540]">2. إشعارات الخلفية (والتطبيق مقفول)</p>
              <p className="text-slate-700 mt-1">
                {pushState?.serverConfigured
                  ? 'جاهزة ومجانية 100% عبر Web Push (VAPID) — تصلك الإشعارات حتى لو المتصفح أو التطبيق مغلق تماماً.'
                  : 'جاري تجهيز خدمة Web Push على الخادم...'}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="font-bold text-[#0F2540]">3. قنوات إضافية اختيارية</p>
              <p className="text-slate-600 mt-1">
                SMS: {settings.smsProviderConfigured ? 'مربوط' : 'اختياري'} · WhatsApp API:{' '}
                {settings.whatsappProviderConfigured ? 'مربوط' : 'اختياري (زرار واتساب المباشر شغال عند المندوب)'}.
              </p>
            </div>
          </div>
        )}
      </div>

      {notifications.length === 0 ? (
        <EmptyState title="لا توجد إشعارات حالياً" />
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border p-4 flex items-start justify-between gap-4 ${
                n.read ? 'border-slate-200 bg-white' : 'border-[#0D9488] bg-[#F0FDFA]/50'
              }`}
            >
              <div>
                <p className="text-sm font-semibold text-[#0F2540]">{n.title}</p>
                <p className="text-xs text-slate-600 mt-1 whitespace-pre-line">{n.body}</p>
                <p className="font-mono text-[11px] text-slate-400 mt-1.5">
                  {formatDateTime(n.createdAt)}
                </p>
              </div>
              {!n.read && (
                <button
                  type="button"
                  onClick={() => void markRead(n.id)}
                  className="text-xs font-medium text-[#0D9488] whitespace-nowrap cursor-pointer"
                >
                  تحديد كمقروء
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
