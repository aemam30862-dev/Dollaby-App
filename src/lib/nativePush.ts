import { PushNotifications } from '@capacitor/push-notifications';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { authFetch } from './firebase';
import { getNativePlatform, isNativeApp } from './apiConfig';

let currentFcmToken: string | null = null;
let listenersBound = false;
let initializedChrome = false;
let registrationAttempted = false;
let pendingOpenOrderHandler: ((orderId: string | null) => void) | null = null;

/**
 * Native FCM registration on Android calls FirebaseMessaging.getInstance(),
 * which throws a fatal uncaught IllegalStateException if android/app/google-services.json
 * is not bundled inside the APK. Only enable native registration when the build
 * verified a valid google-services.json and set VITE_NATIVE_FCM_ENABLED=true.
 */
export function isNativeFcmEnabled(): boolean {
  return import.meta.env.VITE_NATIVE_FCM_ENABLED === 'true';
}

export async function initNativeAppChrome(): Promise<void> {
  if (!isNativeApp() || initializedChrome) return;
  initializedChrome = true;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#0F2540' });
  } catch {
    // Ignore on platforms where status bar styling is unsupported
  }
  try {
    await SplashScreen.hide();
  } catch {
    // Ignore splash screen errors
  }
}

export async function setupNativePushNotifications(
  onOpenOrder: (orderId: string | null) => void
): Promise<{ ok: boolean; message?: string }> {
  if (!isNativeApp()) return { ok: false };
  pendingOpenOrderHandler = onOpenOrder;

  if (!isNativeFcmEnabled()) {
    return {
      ok: false,
      message: 'إشعارات الخلفية غير مفعلة في نسخة التطبيق الحالية؛ ستعمل التنبيهات داخل التطبيق.',
    };
  }

  if (registrationAttempted) {
    return { ok: true };
  }
  registrationAttempted = true;

  try {
    const platform = getNativePlatform();
    if (platform === 'android') {
      await PushNotifications.createChannel({
        id: 'dolaby_orders',
        name: 'طلبات وإشعارات دولابي',
        description: 'إشعارات الطلبات الجديدة وتحديثات الحالة والشحن',
        importance: 5,
        sound: 'default',
        vibration: true,
        visibility: 1,
      }).catch(() => {});
    }

    if (!listenersBound) {
      listenersBound = true;

      await PushNotifications.addListener('registration', async (token) => {
        const value = token.value?.trim();
        if (!value) return;
        currentFcmToken = value;
        try {
          await authFetch('/api/push/fcm-register', {
            method: 'POST',
            body: JSON.stringify({ token: value, platform }),
          });
        } catch {
          // Silent retry on next login
        }
      });

      await PushNotifications.addListener('registrationError', (err) => {
        registrationAttempted = false;
        console.warn('Native FCM registration error:', err.error);
      });

      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const rawData = action.notification?.data as { orderId?: string } | undefined;
        const orderId = rawData?.orderId ? String(rawData.orderId) : null;
        pendingOpenOrderHandler?.(orderId);
      });
    }

    let permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive === 'prompt' || permStatus.receive === 'prompt-with-rationale') {
      permStatus = await PushNotifications.requestPermissions();
    }
    if (permStatus.receive !== 'granted') {
      registrationAttempted = false;
      return {
        ok: false,
        message: 'يرجى السماح بإذن الإشعارات من إعدادات الهاتف لتصلك الطلبات فوراً.',
      };
    }

    await PushNotifications.register();
    return { ok: true };
  } catch (err) {
    registrationAttempted = false;
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'تعذر تفعيل إشعارات الأندرويد حالياً.',
    };
  }
}

export async function unregisterNativePushToken(): Promise<void> {
  registrationAttempted = false;
  if (!isNativeApp() || !isNativeFcmEnabled() || !currentFcmToken) return;
  const tokenToRemove = currentFcmToken;
  currentFcmToken = null;
  try {
    await authFetch('/api/push/fcm-unregister', {
      method: 'POST',
      body: JSON.stringify({ token: tokenToRemove }),
    });
  } catch {
    // Ignore logout cleanup failures
  }
}
