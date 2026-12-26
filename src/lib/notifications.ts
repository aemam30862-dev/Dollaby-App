import { authFetch } from './firebase';

export interface NotificationPrefs {
  soundEnabled: boolean;
  browserEnabled: boolean;
}

export interface BackgroundPushState {
  supported: boolean;
  serviceWorkerReady: boolean;
  subscribedOnThisDevice: boolean;
  serverConfigured: boolean;
  deviceCount: number;
  isIOS: boolean;
  isStandalone: boolean;
}

const PREFS_KEY = 'dolaby_notification_prefs_v1';

const DEFAULT_PREFS: NotificationPrefs = {
  soundEnabled: true,
  browserEnabled: true,
};

export function getNotificationPrefs(): NotificationPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      soundEnabled: parsed.soundEnabled !== false,
      browserEnabled: parsed.browserEnabled !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setNotificationPrefs(next: NotificationPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isBackgroundPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getBrowserNotificationPermission():
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getActiveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (!existing) return null;
    if (existing.active) return existing;
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
    ]);
  } catch {
    return null;
  }
}

export async function getBackgroundPushState(): Promise<BackgroundPushState> {
  const supported = isBackgroundPushSupported();
  const isIOS = isIOSDevice();
  const isStandalone = isStandalonePWA();
  let serviceWorkerReady = false;
  let subscribedOnThisDevice = false;
  let serverConfigured = false;
  let deviceCount = 0;

  if (supported) {
    const reg = await getActiveServiceWorkerRegistration();
    if (reg) {
      serviceWorkerReady = true;
      try {
        const sub = await reg.pushManager.getSubscription();
        subscribedOnThisDevice = Boolean(sub);
      } catch {
        subscribedOnThisDevice = false;
      }
    }
  }

  try {
    const res = await authFetch('/api/push/status');
    if (res.ok) {
      const data = (await res.json()) as { configured?: boolean; deviceCount?: number };
      serverConfigured = Boolean(data.configured);
      deviceCount = Number(data.deviceCount ?? 0);
    }
  } catch {
    // Ignore transient network errors
  }

  return {
    supported,
    serviceWorkerReady,
    subscribedOnThisDevice,
    serverConfigured,
    deviceCount,
    isIOS,
    isStandalone,
  };
}

export async function subscribeToBackgroundPush(): Promise<{
  ok: boolean;
  deviceCount?: number;
  message: string;
}> {
  if (!isBackgroundPushSupported()) {
    if (isIOSDevice() && !isStandalonePWA()) {
      return {
        ok: false,
        message:
          'على iPhone، لازم تثبّت التطبيق أولاً: اضغط مشاركة (Share) ثم «إضافة إلى الشاشة الرئيسية»، وبعدها افتحه من الأيقونة وفعّل الإشعارات.',
      };
    }
    return {
      ok: false,
      message: 'هذا المتصفح لا يدعم إشعارات الخلفية. جرّب Chrome أو Edge أو تثبيت التطبيق.',
    };
  }

  if (Notification.permission !== 'granted') {
    const perm = await requestBrowserNotificationPermission();
    if (perm !== 'granted') {
      return {
        ok: false,
        message:
          perm === 'denied'
            ? 'تم رفض إذن الإشعارات من المتصفح. افتح إعدادات الموقع في المتصفح واسمح بالإشعارات.'
            : 'لم يتم منح إذن الإشعارات بعد.',
      };
    }
  }

  const reg = await getActiveServiceWorkerRegistration();
  if (!reg) {
    return {
      ok: false,
      message:
        'إشعارات الخلفية (والتطبيق مقفول) تتفعل تلقائياً على رابط التطبيق المنشور (Publish) بعد تثبيت عامل الخدمة. حالياً تم تفعيل الصوت والتنبيهات داخل التطبيق.',
    };
  }

  const keyRes = await authFetch('/api/push/vapid-public-key');
  const keyData = (await keyRes.json().catch(() => ({}))) as {
    publicKey?: string;
    error?: string;
  };
  if (!keyRes.ok || !keyData.publicKey) {
    return {
      ok: false,
      message: keyData.error || 'تعذر تجهيز مفاتيح إشعارات الخلفية من الخادم.',
    };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
    });
  }

  const subRes = await authFetch('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
  const subData = (await subRes.json().catch(() => ({}))) as {
    ok?: boolean;
    deviceCount?: number;
    error?: string;
  };
  if (!subRes.ok) {
    return {
      ok: false,
      message: subData.error || 'تعذر حفظ اشتراك هذا الجهاز على الخادم.',
    };
  }

  return {
    ok: true,
    deviceCount: Number(subData.deviceCount ?? 1),
    message: 'تم تفعيل إشعارات الخلفية بنجاح! ستصلك الطلبات الجديدة حتى لو التطبيق مقفول.',
  };
}

export async function unsubscribeFromBackgroundPush(): Promise<{
  ok: boolean;
  deviceCount?: number;
  message: string;
}> {
  const reg = await getActiveServiceWorkerRegistration();
  let endpoint = '';
  if (reg) {
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
    }
  }
  if (endpoint) {
    const res = await authFetch('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    });
    const data = (await res.json().catch(() => ({}))) as { deviceCount?: number };
    return {
      ok: true,
      deviceCount: Number(data.deviceCount ?? 0),
      message: 'تم إيقاف إشعارات الخلفية على هذا الجهاز.',
    };
  }
  return { ok: true, deviceCount: 0, message: 'إشعارات الخلفية غير مفعّلة على هذا الجهاز.' };
}

export async function syncExistingPushSubscriptionSilently(): Promise<void> {
  if (!isBackgroundPushSupported()) return;
  if (Notification.permission !== 'granted') return;
  const prefs = getNotificationPrefs();
  if (!prefs.browserEnabled) return;
  try {
    const reg = await getActiveServiceWorkerRegistration();
    if (!reg) return;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const keyRes = await authFetch('/api/push/vapid-public-key');
      if (!keyRes.ok) return;
      const keyData = (await keyRes.json().catch(() => ({}))) as { publicKey?: string };
      if (!keyData.publicKey) return;
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
      });
    }
    await authFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscription: sub.toJSON() }),
    });
  } catch {
    // Silent background sync must never interrupt app usage
  }
}

export async function sendBackgroundPushTest(): Promise<{ ok: boolean; message: string }> {
  const res = await authFetch('/api/push/test', { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    sent?: number;
    error?: string;
  };
  if (!res.ok) {
    return {
      ok: false,
      message: data.error || 'تعذر إرسال الإشعار التجريبي للخلفية.',
    };
  }
  return {
    ok: true,
    message: `تم إرسال إشعار خلفية تجريبي إلى ${data.sent ?? 1} جهاز! اقفل الشاشة أو صغّر التطبيق لتراه.`,
  };
}

export function playNotificationChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.11, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    // Gentle pleasant two-note chime
    playTone(587.33, 0, 0.22); // D5
    playTone(880, 0.14, 0.28); // A5

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 700);
  } catch {
    // Autoplay policies may block audio until first user gesture
  }
}

export function showBrowserNotification(
  title: string,
  body: string,
  onClick?: () => void
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const notif = new Notification(title, {
      body,
      dir: 'rtl',
      lang: 'ar',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
    });
    notif.onclick = () => {
      window.focus();
      onClick?.();
      notif.close();
    };
  } catch {
    // Some mobile browsers require ServiceWorkerRegistration.showNotification
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            dir: 'rtl',
            lang: 'ar',
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
          })
        )
        .catch(() => {});
    }
  }
}
