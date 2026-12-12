// Service worker: offline app shell + background display of FCM web push.
// Kept free of the Firebase SDK; FCM web push arrives as a normal Push API event.
const SHELL = 'shell-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/index.html', '/favicon.svg', '/manifest.webmanifest'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== SHELL).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

// Network first for pages and built assets, falling back to cache when offline.
// Firestore, map tiles and other cross-origin requests are left alone.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(SHELL).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(req)) || (req.mode === 'navigate' ? caches.match('/index.html') : Response.error())),
  );
});

async function rememberReceipt(alertId, receivedAt) {
  const cache = await caches.open('receipts');
  const prev = await cache.match('/__receipts');
  const list = prev ? await prev.json() : [];
  list.push({ alertId, receivedAt });
  await cache.put('/__receipts', new Response(JSON.stringify(list.slice(-50))));
}

self.addEventListener('push', (event) => {
  const receivedAt = Date.now();
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const data = payload.data || {};
  const n = payload.notification || {};
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const visible = clients.some((c) => c.visibilityState === 'visible');
      if (data.alertId) {
        if (clients.length) clients.forEach((c) => c.postMessage({ type: 'alert-received', alertId: data.alertId, receivedAt }));
        else await rememberReceipt(data.alertId, receivedAt);
      }
      // The open page shows its own banner; otherwise show a system notification.
      if (!visible) {
        await self.registration.showNotification(n.title || 'Flood alert', {
          body: n.body || '',
          icon: '/favicon.svg',
          tag: data.alertId ? `alert-${data.alertId}` : undefined,
          requireInteraction: data.severity === 'evacuate',
          data: { url: data.alertId ? `/?alert=${data.alertId}` : '/' },
        });
      }
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const open = clients.find((c) => 'focus' in c);
      if (open) {
        open.navigate(url);
        return open.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
