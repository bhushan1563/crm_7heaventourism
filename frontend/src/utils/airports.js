import airports from '../data/airports.json';

// The IATA airport/city dataset (same data the flight-check service itself validates codes against - see
// flight-service/app/airports.py), trimmed to code/name/city/country and bundled with this page only.
const ALL = Object.values(airports);

const norm = (s) => String(s || '').toLowerCase();

/** The airport for an exact 3-letter IATA code, or null if it is not a real one. */
export const airportByCode = (code) => airports[String(code || '').toUpperCase()] || null;

export const airportLabel = (a) => (a ? `${a.city ? `${a.city} ` : ''}(${a.code})` : '');

/** Searches by code, city or airport name; best match first. Typing "del", "delhi" or "indira gandhi" all find DEL. */
export const searchAirports = (query, limit = 8) => {
  const q = norm(query).trim();
  if (!q) return [];
  const scored = [];
  for (const a of ALL) {
    const code = norm(a.code);
    const city = norm(a.city);
    const name = norm(a.name);
    let score = -1;
    if (code === q) score = 0;
    else if (code.startsWith(q)) score = 1;
    else if (city.startsWith(q)) score = 2;
    else if (name.startsWith(q)) score = 3;
    else if (city.includes(q) || name.includes(q)) score = 4;
    if (score >= 0) scored.push([score, a]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].city.localeCompare(b[1].city));
  return scored.slice(0, limit).map(([, a]) => a);
};

export default { airportByCode, airportLabel, searchAirports };
