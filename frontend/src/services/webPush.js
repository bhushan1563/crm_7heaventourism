import notificationService from './notificationService';

const VAPID_PUBLIC_KEY = String(process.env?.REACT_APP_VAPID_PUBLIC_KEY ?? '');

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export const isPushSupported = () => Boolean(VAPID_PUBLIC_KEY) && 'serviceWorker' in navigator && 'PushManager' in window;

/** Asks the browser for notification permission and registers a Web Push subscription for this device. Resolves
 * to false (never throws) if the browser refuses, or VAPID isn't configured for this build. */
export const enableBrowserPush = async () => {
  if (!isPushSupported()) return false;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return false;

    const registration = await navigator.serviceWorker.register('/sw.js');
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    });
    const res = await notificationService.subscribePush(subscription.toJSON());
    return Boolean(res.success);
  } catch {
    return false;
  }
};
