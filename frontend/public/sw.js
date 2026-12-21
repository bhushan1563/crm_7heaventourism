// Web Push service worker: shows a system notification for an HR event (new chat message, leave decision,
// payslip ready, announcement) when the tab isn't focused. The in-app bell (NotificationBell.jsx) handles the
// same events while the tab is open; this only covers the "tab is backgrounded/closed but the browser is open" case.

self.addEventListener('push', (event) => {
  let payload = { title: '7Heaven HR', body: '' };
  try { payload = { ...payload, ...event.data.json() }; } catch { /* a push with no/odd payload still shows something */ }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/favicon.webp',
      data: { link: payload.link || '/hr' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = event.notification.data?.link || '/hr';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((c) => 'focus' in c);
      if (existing) {
        existing.navigate(link);
        return existing.focus();
      }
      return self.clients.openWindow(link);
    })
  );
});
