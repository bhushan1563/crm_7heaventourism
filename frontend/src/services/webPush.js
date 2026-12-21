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

const isIos = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
const isStandalone = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true);

/** iPhone/iPad only deliver web push to a site that was added to the Home Screen (iOS/iPadOS 16.4+); an ordinary
 * Safari tab cannot, and has no notification support at all. */
export const needsIosInstall = () => isIos() && !isStandalone();

/** One word for the settings panel: unsupported | install (iOS Home Screen first) | blocked | off | inactive | on. */
export const getPushState = async () => {
  if (needsIosInstall()) return { state: 'install', permission: 'default', subscribed: false, pushCapable: false };
  if (!isNotificationSupported()) return { state: 'unsupported', permission: 'denied', subscribed: false, pushCapable: false };
  const permission = Notification.permission;
  let subscribed = false;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    subscribed = Boolean(registration && (await registration.pushManager?.getSubscription()));
  } catch { /* treat as not subscribed */ }
  const pushCapable = isPushSupported();
  if (permission === 'denied') return { state: 'blocked', permission, subscribed, pushCapable };
  if (permission === 'default') return { state: 'off', permission, subscribed, pushCapable };
  // Allowed: with push keys the device must also hold a live subscription, otherwise it is "inactive" (expired).
  if (pushCapable && !subscribed) return { state: 'inactive', permission, subscribed, pushCapable };
  return { state: 'on', permission, subscribed, pushCapable };
};

/** Asks for notification permission (only call this from a button press), registers the service worker and - when
 * the server has push keys - a Web Push subscription for this device. Resolves to true when notifications are
 * allowed (never throws). A refused permission is never asked for again here. */
export const enableBrowserPush = async () => {
  if (!isNotificationSupported() || needsIosInstall()) return false;
  try {
    if (Notification.permission === 'denied') return false;
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') return false;

    const registration = await navigator.serviceWorker.register('/sw.js');
    if (isPushSupported()) {
      await navigator.serviceWorker.ready;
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

/** Stops this device receiving pushes: drops the subscription here and on the server. The browser permission itself
 * can only be changed by the person in their browser settings. Never throws. */
export const disableBrowserPush = async () => {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      const { endpoint } = subscription;
      await subscription.unsubscribe();
      await notificationService.unsubscribePush(endpoint).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
};

/** Used when signing out: detach this device from the account on the server (so private messages stop reaching a
 * shared phone/computer) and drop the local subscription. Best-effort; must never block signing out. */
export const detachThisDevice = async () => {
  if (!isNotificationSupported()) return;
  await disableBrowserPush();
};

/** A system popup for an event that arrived over the live connection while the app is in the background (a
 * mobile browser tab that is switched away from, a minimised window). Uses the service worker, the only way
 * Android Chrome shows notifications. Does nothing while the app is in front - the in-app popup covers that. */
export const showSystemNotification = async ({ title, body = '', link = '/hr', _id, tag }) => {
  if (notificationPermission() !== 'granted' || document.visibilityState === 'visible') return false;
  try {
    const registration = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('/sw.js'));
    await registration.showNotification(title, {
      body, icon: '/icon-v2-192.png', badge: '/icon-v2-192.png', data: { link, notificationId: _id || '' }, tag: tag || link, renotify: true,
      timestamp: Date.now(), vibrate: [120, 60, 120], actions: [{ action: 'open', title: 'Open' }]
    });
    return true;
  } catch {
    return false;
  }
};
