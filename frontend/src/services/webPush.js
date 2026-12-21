import notificationService from './notificationService';

const VAPID_PUBLIC_KEY = String(process.env?.REACT_APP_VAPID_PUBLIC_KEY ?? '');

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

/** Can this browser show system notifications at all? (Needs no server keys: covers an open-but-backgrounded app.) */
export const isNotificationSupported = () =>
  typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;

/** Can this browser also receive pushes while the app is closed? Needs the server's VAPID keys in this build. */
export const isPushSupported = () => Boolean(VAPID_PUBLIC_KEY) && isNotificationSupported() && 'PushManager' in window;

export const notificationPermission = () => (isNotificationSupported() ? Notification.permission : 'denied');

/** Asks for notification permission, registers the service worker and - when the server has push keys - a Web Push
 * subscription for this device. Resolves to true when notifications are allowed (never throws). */
export const enableBrowserPush = async () => {
  if (!isNotificationSupported()) return false;
  try {
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') return false;

    const registration = await navigator.serviceWorker.register('/sw.js');
    if (isPushSupported()) {
      const subscription =
        (await registration.pushManager.getSubscription()) ||
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) }));
      await notificationService.subscribePush(subscription.toJSON());
    }
    return true;
  } catch {
    return false;
  }
};

/** Re-registers an already-granted subscription quietly (a pushed endpoint can be dropped by the browser). */
export const refreshBrowserPush = async () => {
  if (notificationPermission() !== 'granted') return false;
  return enableBrowserPush();
};

/** A system popup for an event that arrived over the live connection while the app is in the background (a
 * mobile browser tab that is switched away from, a minimised window). Uses the service worker, the only way
 * Android Chrome shows notifications. Does nothing while the app is in front - the in-app toast covers that. */
export const showSystemNotification = async ({ title, body = '', link = '/hr' }) => {
  if (notificationPermission() !== 'granted' || document.visibilityState === 'visible') return false;
  try {
    const registration = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('/sw.js'));
    await registration.showNotification(title, { body, icon: '/favicon.webp', data: { link }, tag: link, renotify: true });
    return true;
  } catch {
    return false;
  }
};
