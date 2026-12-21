import { isLocationTrackingEnabled } from './geolocation';

const ASKED_KEY = 'hr:location-asked';

/** Where location stands on this device: off (an Admin switched tracking off - never asked), unsupported, default (not asked
 * yet), granted or denied. Used by the first-open setup screen. */
export const getLocationState = async () => {
  if (!(await isLocationTrackingEnabled())) return 'off';
  if (typeof navigator === 'undefined' || !navigator.geolocation) return 'unsupported';
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      if (status.state === 'prompt') return 'default';
      return status.state; // 'granted' | 'denied'
    }
  } catch { /* some browsers cannot answer: fall back to remembering that we asked */ }
  try { return localStorage.getItem(ASKED_KEY) ? 'denied' : 'default'; } catch { return 'default'; }
};

/** Triggers the browser's location prompt (only call from a button press). Resolves to the new state. */
export const askForLocation = () =>
  new Promise((resolve) => {
    if (!navigator.geolocation) { resolve('unsupported'); return; }
    navigator.geolocation.getCurrentPosition(
      () => { try { localStorage.setItem(ASKED_KEY, '1'); } catch { /* ignore */ } resolve('granted'); },
      (err) => { try { localStorage.setItem(ASKED_KEY, '1'); } catch { /* ignore */ } resolve(err?.code === 1 ? 'denied' : 'granted'); /* timeout / unavailable is not a refusal */ },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
    );
  });
