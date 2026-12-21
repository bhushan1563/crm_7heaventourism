// "Install this app" support shared by the install banner and the first-open setup screen. The browser fires
// `beforeinstallprompt` once, early - so it is captured here, as soon as the app loads, and handed to whichever screen
// wants to offer the install button.
let deferred = null;
const listeners = new Set();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event;
    listeners.forEach((fn) => fn(deferred));
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((fn) => fn(null));
  });
}

export const getInstallEvent = () => deferred;
export const onInstallEvent = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Asks the browser to show its install dialog. Resolves to true when the person installed the app. */
export const promptInstall = async () => {
  if (!deferred) return false;
  const event = deferred;
  deferred = null;
  listeners.forEach((fn) => fn(null));
  try {
    event.prompt();
    const { outcome } = await event.userChoice;
    return outcome === 'accepted';
  } catch {
    return false;
  }
};

export const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
export const isAndroid = () => typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
export const isInstalledApp = () =>
  typeof window !== 'undefined' && (Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) || window.navigator.standalone === true);

/** A phone or tablet (the devices the first-open setup screen is for). */
export const isMobileDevice = () => {
  if (typeof navigator === 'undefined') return false;
  if (/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)) return true;
  return (navigator.maxTouchPoints || 0) > 1 && typeof window !== 'undefined' && window.innerWidth <= 1024; // iPadOS reports as a Mac
};
