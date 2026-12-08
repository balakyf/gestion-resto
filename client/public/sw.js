// Phone notifications for the waiter tablet (sent by server/src/push.ts).
// The phone shows them even when the screen is locked. This script caches nothing: the app always loads fresh.
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Au Village', {
    body: d.body || '',
    tag: d.tag || 'av',
    renotify: true, // a second call from the same table rings again
    requireInteraction: true, // stays on screen until the waiter taps it
    vibrate: [500, 200, 500, 200, 500],
    icon: '/icon-192.png',
    data: { url: d.url || '/tablette' },
  }));
});

// a tap opens the tablet screen, or brings it to the front if it is already open
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/tablette';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (new URL(c.url).pathname === url && 'focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
