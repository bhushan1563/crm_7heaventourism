// Web Push service worker: shows a system notification for an HR event (a chat message, a leave decision, a payslip,
// an announcement...) when the person is NOT looking at the app - another tab, a minimised browser, a locked phone,
// or the site closed. It receives pushes on its own, independent of any open page.
//
// When a page of the app is open and in front, the page already got the event live over its socket connection (and
// shows its own in-app popup), so no system notification is shown then - otherwise every message would pop up twice.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Chrome offers "Install app" (a real app that updates its own icon and opening screen, instead of a plain home-screen shortcut
// frozen with the icon it saved that day) only for sites whose service worker handles fetches. This one deliberately does nothing
// with them - no respondWith, no cache - so every request goes to the network exactly as if there were no worker.
self.addEventListener('fetch', () => {});

self.addEventListener('push', (event) => {
  let payload = { title: '7Heaven HR', body: '' };
  try { payload = { ...payload, ...event.data.json() }; } catch { /* a push with no/odd payload still shows something */ }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const inFront = windows.some((w) => w.visibilityState === 'visible' && w.focused);
      if (inFront) {
        windows.forEach((w) => w.postMessage({ type: 'push-received', payload }));
        return undefined;
      }
      return self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: '/icon-v2-192.png',
        badge: '/icon-v2-192.png',
        tag: payload.tag || payload.notificationId || 'hr', // the same conversation replaces its earlier notification instead of stacking
        renotify: true,
        timestamp: Date.now(),
        vibrate: [120, 60, 120], // phones: a short double buzz
        actions: [{ action: 'open', title: 'Open' }],
        data: { link: payload.link || '/hr', notificationId: payload.notificationId || '' }
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = event.notification.data?.link || '/hr';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const existing = windows.find((w) => 'focus' in w);
      if (existing) {
        await existing.focus();
        // Tell the open app to move to the conversation (it keeps its login and its live connection).
        existing.postMessage({ type: 'navigate', link, notificationId: event.notification.data?.notificationId });
        return undefined;
      }
      // Closed: open the app at the link. The app checks the login itself, and sends the person to sign in
      // first - then back here - when the session has expired.
      return self.clients.openWindow(link);
    })
  );
});
