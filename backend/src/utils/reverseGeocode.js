// Turns coordinates into a readable place ("Alkapuri, Vadodara, Gujarat") for the sign-in / attendance location logs.
// It only ever ADDS a name: a failure, a timeout or an unknown place just leaves the name blank and the coordinates stay.
// Nominatim (OpenStreetMap) by default; REVERSE_GEOCODE_URL can point at another compatible service and
// REVERSE_GEOCODE=off turns the lookup off entirely (the tests do this so they never touch the network).

const cache = new Map(); // "lat,lng" rounded to ~100 m -> name; the same office is looked up once, not on every login
const MAX_CACHE = 500;

const short = (data) => {
  const a = data?.address || {};
  const local = a.neighbourhood || a.suburb || a.quarter || a.road || a.hamlet || '';
  const city = a.city || a.town || a.village || a.municipality || a.county || '';
  const parts = [local, city, a.state].filter(Boolean);
  const unique = parts.filter((p, i) => parts.indexOf(p) === i);
  if (unique.length) return unique.join(', ').slice(0, 160);
  return String(data?.display_name || '').slice(0, 160);
};

export const reverseGeocode = async (lat, lng, { timeoutMs = 4000 } = {}) => {
  if (process.env.REVERSE_GEOCODE === 'off') return '';
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) return '';
  const key = `${la.toFixed(3)},${ln.toFixed(3)}`;
  if (cache.has(key)) return cache.get(key);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const base = process.env.REVERSE_GEOCODE_URL || 'https://nominatim.openstreetmap.org/reverse';
    const res = await fetch(`${base}?format=jsonv2&zoom=17&addressdetails=1&lat=${la}&lon=${ln}`, {
      signal: controller.signal,
      headers: { 'User-Agent': '7Heaven-CRM/1.0', 'Accept-Language': 'en' }
    });
    if (!res.ok) return '';
    const name = short(await res.json());
    if (name) {
      if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
      cache.set(key, name);
    }
    return name;
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
};

/** Fire and forget: looks the place up and writes it onto the record at `path` ("place", "checkIn.place"). Never throws. */
export const attachPlace = (Model, id, path, lat, lng) => {
  if (lat == null || lng == null) return;
  reverseGeocode(lat, lng)
    .then((name) => (name ? Model.updateOne({ _id: id }, { $set: { [path]: name } }) : null))
    .catch(() => {});
};

export const clearGeocodeCache = () => cache.clear();
