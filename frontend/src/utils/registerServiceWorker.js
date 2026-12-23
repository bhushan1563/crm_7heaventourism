/** Registers the app's service worker for everybody when the page has loaded (not only for people who switch on push
 * notifications). A site with a service worker is a proper installable app: Android's "Install app" then makes a real
 * app that keeps its own icon and opening screen up to date. Without one, "Add to Home screen" only makes a plain shortcut
 * that keeps whatever icon it saved that day, for ever. Never throws: the app works without it. */
export const registerServiceWorker = (env = import.meta.env) => {
  if (!env?.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  const register = () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
  return true;
};

export default registerServiceWorker;
