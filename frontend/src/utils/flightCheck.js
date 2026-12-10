/** Small formatting helpers shared by the Flight Check screens. Every price/time shown here is exactly what the
 * flight-check service returned - nothing here estimates or rounds a price. */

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

// These two mirror the flight-check service's own rules exactly (flight-service/app/search.py validate_date and
// flight-service/app/calendar.py _date_range), so a bad date is rejected here with the same message instead of a
// round trip to the service.
export const MAX_DAYS_AHEAD = 330;
export const MAX_CALENDAR_DAYS = 31;

/** Today, in the browser's own local calendar (not UTC) as YYYY-MM-DD. `Date#toISOString` always reports UTC, so
 * using it directly here would show yesterday's date for part of the day in every timezone ahead of UTC (e.g.
 * for the first 5.5 hours of the day in India) - both as the date inputs' own default/min and as the cutoff
 * "today" compared against below. */
export const todayStr = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};

/** Today + MAX_DAYS_AHEAD, as YYYY-MM-DD - for the date inputs' own `max` attribute. */
export const maxDateStr = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  d.setDate(d.getDate() + MAX_DAYS_AHEAD);
  return d.toISOString().slice(0, 10);
};

const toDate = (s) => {
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** '' if `dateStr` (YYYY-MM-DD) is a real date that is today or later and at most MAX_DAYS_AHEAD days ahead;
 * otherwise the message to show. */
export const dateRangeError = (dateStr, label = 'The date') => {
  const d = toDate(dateStr);
  if (!d) return `${label} must be a real date.`;
  const today = toDate(todayStr());
  const days = Math.round((d - today) / 86400000);
  if (days < 0) return `${label} is in the past.`;
  if (days > MAX_DAYS_AHEAD) return `${label} is more than ${MAX_DAYS_AHEAD} days ahead.`;
  return '';
};

/** '' if `start`..`end` is a real, non-reversed range of at most MAX_CALENDAR_DAYS days; otherwise the message to show. */
export const calendarRangeError = (start, end) => {
  const s = toDate(start);
  const e = toDate(end);
  if (!s || !e) return 'Pick a start and end date.';
  const days = Math.round((e - s) / 86400000);
  if (days < 0) return 'The end date must not be before the start date.';
  if (days + 1 > MAX_CALENDAR_DAYS) return `A calendar scan covers at most ${MAX_CALENDAR_DAYS} days (asked for ${days + 1}).`;
  return '';
};
