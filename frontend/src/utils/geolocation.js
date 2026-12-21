import { API_ORIGIN } from '../services/api';

/** Best-effort location for Mark Attendance: resolves to null (never rejects) when it is unavailable, denied, or slow. */
export const currentLocation = (timeout = 8000) =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout, maximumAge: 0 }
    );
  });

/** Whether an Admin has switched location tracking on (HR Settings). Checked before ever asking the browser for
 * a location - login, logout and attendance check-in/out all call this first, so a disabled toggle means no
 * permission prompt at all, not just a discarded reading. Fails open (true) so a lookup hiccup never blocks login. */
export const isLocationTrackingEnabled = async () => {
  try {
    const res = await fetch(`${API_ORIGIN}/api/hr/settings/location-enabled`);
    const data = await res.json();
    return data?.enabled !== false;
  } catch {
    return true;
  }
};

/** The two checks together: skips the permission prompt entirely when tracking is off. */
export const currentLocationIfEnabled = async (timeout = 8000) => ((await isLocationTrackingEnabled()) ? currentLocation(timeout) : null);

export default currentLocation;
