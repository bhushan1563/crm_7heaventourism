/** Small formatting helpers shared by the Flight Check screens. Every price/time shown here is exactly what the
 * flight-check service returned - nothing here estimates or rounds a price. */

export const IATA_RE = /^[A-Za-z]{3}$/;

export const isValidIata = (code) => IATA_RE.test(String(code || '').trim());

export const formatDuration = (minutes) => {
  if (minutes === null || minutes === undefined) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
};

export const formatClockTime = (isoLocal) => {
  if (!isoLocal) return '—';
  const [, time] = isoLocal.split('T');
  if (!time) return isoLocal;
  const [h, m] = time.split(':');
  const hour = Number(h);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const hour12 = ((hour + 11) % 12) + 1;
  return `${hour12}:${m} ${suffix}`;
};

export const formatPrice = (price, currency) => {
  if (price === null || price === undefined) return 'Price unavailable';
  return `${currency || ''} ${Number(price).toLocaleString('en-IN')}`.trim();
};

export const formatAgeSeconds = (seconds) => {
  if (seconds === null || seconds === undefined) return '';
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} hr ago`;
};

export const stopsLabel = (stops) => (stops === 0 ? 'Nonstop' : stops === 1 ? '1 stop' : `${stops} stops`);
