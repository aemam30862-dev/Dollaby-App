/* DOLABY Background Web Push Service Worker Handler */
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {
    title: 'دولابي | DOLABY',
    body: 'لديك إشعار جديد في دولابي.',
    url: '/',
    orderId: null,
    tag: 'dolaby-notification',
  };

  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object') {
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
        orderId: typeof parsed.orderId === 'string' ? parsed.orderId : null,
        tag: typeof parsed.tag === 'string' ? parsed.tag : payload.tag,
      };
    }
  } catch {
    const text = event.data.text();
    if (text) payload.body = text;
  }

  const options = {
    body: payload.body,
    dir: 'rtl',
    lang: 'ar',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag,
    renotify: true,
    vibrate: [200, 100, 200],
    data: {
      url: payload.url,
      orderId: payload.orderId,
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';
  const orderId = typeof data.orderId === 'string' ? data.orderId : null;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.postMessage({
              type: 'DOLABY_NOTIFICATION_CLICK',
              orderId,
              url: targetUrl,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          const openPath = orderId
            ? `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}open_order=${encodeURIComponent(orderId)}`
            : targetUrl;
          return self.clients.openWindow(openPath);
        }
        return undefined;
      })
  );
});
