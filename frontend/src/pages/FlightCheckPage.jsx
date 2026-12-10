import React, { useEffect, useState } from 'react';
import { AlertCircle, Bell, Loader2, Lock, Plane, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import flightCheckService from '../services/flightCheckService';
import { getErrorMessage } from '../services/api';
import { formatAgeSeconds, formatPrice, isValidIata } from '../utils/flightCheck';
import FlightResultCard from '../components/flightCheck/FlightResultCard';
import './itineraries.css';
import '../components/flightCheck/flightCheck.css';

const TABS = [
  { key: 'search', label: 'Search' },
  { key: 'compare', label: 'Compare places' },
  { key: 'calendar', label: 'Flexible dates' },
  { key: 'alerts', label: 'Price alerts' }
];

const todayStr = () => new Date().toISOString().slice(0, 10);

const legsFrom = ({ from, to, date, returnDate, trip }) => {
  const legs = [{ date, from_airport: from.toUpperCase(), to_airport: to.toUpperCase() }];
  if (trip === 'round-trip') legs.push({ date: returnDate, from_airport: to.toUpperCase(), to_airport: from.toUpperCase() });
  return legs;
};

/** Finds and compares real Google Flights fares through the separate flight-check service (see flight-service/README.md).
 * Every price shown carries its own currency, fetch time and a "verify on Google Flights" link - nothing here is estimated. */
export const FlightCheckPage = () => {
  const { can } = useAuth();
  const { showToast } = useToast();
  const canRead = can('flight_check', 'canRead');
  const canCreate = can('flight_check', 'canCreate');
  const [tab, setTab] = useState('search');

  // --- Search ---
  const [sFrom, setSFrom] = useState('');
  const [sTo, setSTo] = useState('');
  const [sDate, setSDate] = useState(todayStr());
  const [sReturnDate, setSReturnDate] = useState('');
  const [sTrip, setSTrip] = useState('one-way');
  const [sMaxStops, setSMaxStops] = useState('');
  const [sSort, setSSort] = useState('cheapest');
  const [sLoading, setSLoading] = useState(false);
  const [sError, setSError] = useState('');
  const [sResult, setSResult] = useState(null);

  const runSearch = async (e) => {
    e?.preventDefault();
    if (!isValidIata(sFrom) || !isValidIata(sTo)) { setSError('Enter real 3-letter airport codes, e.g. DEL, BOM.'); return; }
    if (sFrom.toUpperCase() === sTo.toUpperCase()) { setSError('Origin and destination cannot be the same airport.'); return; }
    if (!sDate) { setSError('Pick a departure date.'); return; }
    if (sTrip === 'round-trip' && !sReturnDate) { setSError('Pick a return date.'); return; }
    setSError('');
    setSLoading(true);
    setSResult(null);
    try {
      const res = await flightCheckService.search({
        trip: sTrip,
        legs: legsFrom({ from: sFrom, to: sTo, date: sDate, returnDate: sReturnDate, trip: sTrip }),
        filters: sMaxStops === '' ? {} : { max_stops: Number(sMaxStops) },
        sort: sSort
      });
      if (res.success) setSResult(res.data);
      else setSError(res.message || 'The search could not be completed.');
    } catch (err) {
      setSError(getErrorMessage(err, 'The search could not be completed. Please try again.'));
    } finally {
      setSLoading(false);
    }
  };

  // --- Compare places ---
  const [cOrigins, setCOrigins] = useState('');
  const [cDestinations, setCDestinations] = useState('');
  const [cDate, setCDate] = useState(todayStr());
  const [cLoading, setCLoading] = useState(false);
  const [cError, setCError] = useState('');
  const [cResult, setCResult] = useState(null);

  const runCompare = async (e) => {
    e?.preventDefault();
    const origins = cOrigins.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    const destinations = cDestinations.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (!origins.length || !origins.every(isValidIata)) { setCError('Enter one or more 3-letter origin codes, separated by commas.'); return; }
    if (!destinations.length || !destinations.every(isValidIata)) { setCError('Enter one or more 3-letter destination codes, separated by commas.'); return; }
    if (!cDate) { setCError('Pick a departure date.'); return; }
    setCError('');
    setCLoading(true);
    setCResult(null);
    try {
      const res = await flightCheckService.compare({ origins, destinations, date: cDate, trip: 'one-way' });
      if (res.success) setCResult(res.data);
      else setCError(res.message || 'The comparison could not be completed.');
    } catch (err) {
      setCError(getErrorMessage(err, 'The comparison could not be completed. Please try again.'));
    } finally {
      setCLoading(false);
    }
  };

  // --- Flexible dates (calendar) ---
  const [kFrom, setKFrom] = useState('');
  const [kTo, setKTo] = useState('');
  const [kStart, setKStart] = useState(todayStr());
  const [kEnd, setKEnd] = useState('');
  const [kLoading, setKLoading] = useState(false);
  const [kError, setKError] = useState('');
  const [kResult, setKResult] = useState(null);

  const runCalendar = async (e) => {
    e?.preventDefault();
    if (!isValidIata(kFrom) || !isValidIata(kTo)) { setKError('Enter real 3-letter airport codes, e.g. DEL, BOM.'); return; }
    if (!kStart || !kEnd) { setKError('Pick a start and end date (up to 31 days).'); return; }
    setKError('');
    setKLoading(true);
    setKResult(null);
    try {
      const res = await flightCheckService.calendar({ from_airport: kFrom.toUpperCase(), to_airport: kTo.toUpperCase(), start_date: kStart, end_date: kEnd });
      if (res.success) setKResult(res.data);
      else setKError(res.message || 'The date search could not be completed.');
    } catch (err) {
      setKError(getErrorMessage(err, 'The date search could not be completed. Please try again.'));
    } finally {
      setKLoading(false);
    }
  };

  // --- Alerts ---
  const [alerts, setAlerts] = useState(null);
  const [alertsError, setAlertsError] = useState('');
  const [aFrom, setAFrom] = useState('');
  const [aTo, setATo] = useState('');
  const [aDate, setADate] = useState(todayStr());
  const [aTarget, setATarget] = useState('');
  const [aCreating, setACreating] = useState(false);
  const [aError, setAError] = useState('');
  const [removing, setRemoving] = useState('');

  const loadAlerts = async () => {
    setAlertsError('');
    try {
      const res = await flightCheckService.listAlerts();
      if (res.success) setAlerts(res.data?.alerts || res.data || []);
      else setAlertsError(res.message || 'Price alerts could not be loaded.');
    } catch (err) {
      setAlertsError(getErrorMessage(err, 'Price alerts could not be loaded.'));
    }
  };

  useEffect(() => {
    if (tab === 'alerts' && canRead && alerts === null) loadAlerts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, canRead]);

  const createAlert = async (e) => {
    e?.preventDefault();
    if (!isValidIata(aFrom) || !isValidIata(aTo)) { setAError('Enter real 3-letter airport codes, e.g. DEL, BOM.'); return; }
    if (!aDate) { setAError('Pick a departure date.'); return; }
    const target = Number(aTarget);
    if (!target || target <= 0) { setAError('Enter the price to alert at.'); return; }
    setAError('');
    setACreating(true);
    try {
      const res = await flightCheckService.createAlert({ from_airport: aFrom.toUpperCase(), to_airport: aTo.toUpperCase(), depart_date: aDate, target_price: target });
      if (res.success) {
        showToast('Price alert created.', 'success');
        setAFrom(''); setATo(''); setATarget('');
        loadAlerts();
      } else setAError(res.message || 'The alert could not be created.');
    } catch (err) {
      setAError(getErrorMessage(err, 'The alert could not be created. Please try again.'));
    } finally {
      setACreating(false);
    }
  };

  const removeAlert = async (id) => {
    setRemoving(id);
    try {
      const res = await flightCheckService.removeAlert(id);
      if (res.success) setAlerts((prev) => (prev || []).filter((a) => a.id !== id));
      else showToast(res.message || 'The alert could not be removed.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'The alert could not be removed.'), 'error');
    } finally {
      setRemoving('');
    }
  };

  if (!canRead) {
    return (
      <div className="itin-page">
        <div className="itin-alert" role="status"><Lock size={16} aria-hidden="true" /><span>You do not have permission to use Flight Check. Ask an administrator.</span></div>
      </div>
    );
  }

  return (
    <div className="itin-page">
      <div className="page-header animate-fade-in">
        <div className="page-header-text">
          <div className="page-title-row"><h2 className="page-title"><Plane size={18} style={{ verticalAlign: '-3px' }} /> Flight Check</h2></div>
          <p className="page-subtitle">Real fares from Google Flights - search a route, compare places, scan flexible dates, or track a price. Every price shown carries the time it was fetched and a link to verify it.</p>
        </div>
      </div>

      <div className="itin-tabs" role="tablist" aria-label="Flight Check sections">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'is-active' : ''} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>

      {!canCreate && (
        <div className="itin-alert" role="status"><Lock size={16} aria-hidden="true" /><span>You can view saved alerts, but searching requires permission from an administrator.</span></div>
      )}

      {tab === 'search' && (
        <>
          <form className="glass-panel fc-box" onSubmit={runSearch} noValidate>
            <div className="fc-form-grid">
              <div>
                <label className="form-label" htmlFor="fc-s-from">From</label>
                <input id="fc-s-from" className="form-input" value={sFrom} onChange={(e) => setSFrom(e.target.value)} placeholder="DEL" maxLength={3} disabled={sLoading || !canCreate} autoComplete="off" />
              </div>
              <div>
                <label className="form-label" htmlFor="fc-s-to">To</label>
                <input id="fc-s-to" className="form-input" value={sTo} onChange={(e) => setSTo(e.target.value)} placeholder="BOM" maxLength={3} disabled={sLoading || !canCreate} autoComplete="off" />
              </div>
              <div>
                <label className="form-label" htmlFor="fc-s-trip">Trip</label>
                <select id="fc-s-trip" className="form-input form-select" value={sTrip} onChange={(e) => setSTrip(e.target.value)} disabled={sLoading || !canCreate}>
                  <option value="one-way">One-way</option>
                  <option value="round-trip">Round-trip</option>
                </select>
              </div>
              <div>
                <label className="form-label" htmlFor="fc-s-date">Departure date</label>
                <input id="fc-s-date" type="date" className="form-input" value={sDate} min={todayStr()} onChange={(e) => setSDate(e.target.value)} disabled={sLoading || !canCreate} />
              </div>
              {sTrip === 'round-trip' && (
                <div>
                  <label className="form-label" htmlFor="fc-s-return">Return date</label>
                  <input id="fc-s-return" type="date" className="form-input" value={sReturnDate} min={sDate || todayStr()} onChange={(e) => setSReturnDate(e.target.value)} disabled={sLoading || !canCreate} />
                </div>
              )}
              <div>
                <label className="form-label" htmlFor="fc-s-stops">Max stops</label>
                <select id="fc-s-stops" className="form-input form-select" value={sMaxStops} onChange={(e) => setSMaxStops(e.target.value)} disabled={sLoading || !canCreate}>
                  <option value="">Any</option>
                  <option value="0">Nonstop only</option>
                  <option value="1">1 stop or fewer</option>
                  <option value="2">2 stops or fewer</option>
                </select>
              </div>
              <div>
                <label className="form-label" htmlFor="fc-s-sort">Sort by</label>
                <select id="fc-s-sort" className="form-input form-select" value={sSort} onChange={(e) => setSSort(e.target.value)} disabled={sLoading || !canCreate}>
                  <option value="cheapest">Cheapest</option>
                  <option value="fastest">Fastest</option>
                  <option value="earliest">Earliest departure</option>
                  <option value="fewest_stops">Fewest stops</option>
                  <option value="lowest_co2">Lowest CO₂</option>
                </select>
              </div>
            </div>
            {sError && <p className="field-error" role="alert">{sError}</p>}
            <button type="submit" className="btn btn-primary" disabled={sLoading || !canCreate} style={{ marginTop: 10 }}>
              {sLoading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} <span>{sLoading ? 'Searching…' : 'Search flights'}</span>
            </button>
          </form>

          {sResult && (
            <div className="fc-results">
              <p className="fc-results-note">
                {sResult.count} {sResult.count === 1 ? 'flight' : 'flights'} found
                {sResult.cached ? ` · from cache, fetched ${formatAgeSeconds(sResult.cache_age_seconds)}` : ' · fetched just now'}
              </p>
              {sResult.nonstop_vs_connecting && (
                <p className="fc-results-note">
                  Nonstop costs {formatPrice(sResult.nonstop_vs_connecting.price_difference, sResult.cheapest?.currency)} more than the cheapest connecting flight
                  {sResult.nonstop_vs_connecting.minutes_saved_by_nonstop != null ? ` and saves ${sResult.nonstop_vs_connecting.minutes_saved_by_nonstop} minutes.` : '.'}
                </p>
              )}
              {sResult.itineraries.length === 0 && <p className="itin-state">No flights were found for this route and date.</p>}
              {sResult.itineraries.map((it, i) => <FlightResultCard key={i} itinerary={it} />)}
            </div>
          )}
        </>
      )}

      {tab === 'compare' && (
        <>
          <form className="glass-panel fc-box" onSubmit={runCompare} noValidate>
            <div className="fc-form-grid">
              <div>
                <label className="form-label" htmlFor="fc-c-origins">From (comma-separated)</label>
                <input id="fc-c-origins" className="form-input" value={cOrigins} onChange={(e) => setCOrigins(e.target.value)} placeholder="DEL, BOM" disabled={cLoading || !canCreate} />
              </div>
              <div>
                <label className="form-label" htmlFor="fc-c-destinations">To (comma-separated)</label>
                <input id="fc-c-destinations" className="form-input" value={cDestinations} onChange={(e) => setCDestinations(e.target.value)} placeholder="DXB, SIN" disabled={cLoading || !canCreate} />
              </div>
              <div>
                <label className="form-label" htmlFor="fc-c-date">Departure date</label>
                <input id="fc-c-date" type="date" className="form-input" value={cDate} min={todayStr()} onChange={(e) => setCDate(e.target.value)} disabled={cLoading || !canCreate} />
              </div>
            </div>
            {cError && <p className="field-error" role="alert">{cError}</p>}
            <button type="submit" className="btn btn-primary" disabled={cLoading || !canCreate} style={{ marginTop: 10 }}>
              {cLoading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} <span>{cLoading ? 'Comparing…' : 'Compare'}</span>
            </button>
          </form>

          {cResult && (
            <div className="glass-panel fc-box">
              <table className="luxury-table">
                <thead><tr><th>Route</th><th>Cheapest</th><th>Cheapest nonstop</th><th>Fastest</th></tr></thead>
                <tbody>
                  {cResult.ranked_by_cheapest.map((p, i) => (
                    <tr key={i}>
                      <td>{p.origin} → {p.destination}</td>
                      <td>{p.error ? <span className="fc-pair-error">{p.error}</span> : formatPrice(p.cheapest?.price, p.cheapest?.currency)}</td>
                      <td>{p.cheapest_nonstop ? formatPrice(p.cheapest_nonstop.price, p.cheapest_nonstop.currency) : '—'}</td>
                      <td>{p.fastest ? formatPrice(p.fastest.price, p.fastest.currency) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'calendar' && (
        <>
          <form className="glass-panel fc-box" onSubmit={runCalendar} noValidate>
            <div className="fc-form-grid">
              <div>
                <label className="form-label" htmlFor="fc-k-from">From</label>
                <input id="fc-k-from" className="form-input" value={kFrom} onChange={(e) => setKFrom(e.target.value)} placeholder="DEL" maxLength={3} disabled={kLoading || !canCreate} />
              </div>
              <div>
                <label className="form-label" htmlFor="fc-k-to">To</label>
                <input id="fc-k-to" className="form-input" value={kTo} onChange={(e) => setKTo(e.target.value)} placeholder="BOM" maxLength={3} disabled={kLoading || !canCreate} />
              </div>
              <div>
                <label className="form-label" htmlFor="fc-k-start">From date</label>
                <input id="fc-k-start" type="date" className="form-input" value={kStart} min={todayStr()} onChange={(e) => setKStart(e.target.value)} disabled={kLoading || !canCreate} />
              </div>
              <div>
                <label className="form-label" htmlFor="fc-k-end">To date (max 31 days)</label>
                <input id="fc-k-end" type="date" className="form-input" value={kEnd} min={kStart || todayStr()} onChange={(e) => setKEnd(e.target.value)} disabled={kLoading || !canCreate} />
              </div>
            </div>
            {kError && <p className="field-error" role="alert">{kError}</p>}
            <button type="submit" className="btn btn-primary" disabled={kLoading || !canCreate} style={{ marginTop: 10 }}>
              {kLoading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} <span>{kLoading ? 'Scanning…' : 'Scan dates'}</span>
            </button>
          </form>

          {kResult && (
            <div className="fc-calendar-grid">
              {kResult.days.map((d) => (
                <div key={d.date} className={`fc-calendar-day${kResult.cheapest_day && d.date === kResult.cheapest_day.date ? ' is-cheapest' : ''}`}>
                  <div className="fc-calendar-date">{d.date}</div>
                  <div className="fc-calendar-price">{d.error ? '—' : formatPrice(d.cheapest_price, d.currency)}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'alerts' && (
        <>
          {canCreate && (
            <form className="glass-panel fc-box" onSubmit={createAlert} noValidate>
              <div className="fc-form-grid">
                <div>
                  <label className="form-label" htmlFor="fc-a-from">From</label>
                  <input id="fc-a-from" className="form-input" value={aFrom} onChange={(e) => setAFrom(e.target.value)} placeholder="DEL" maxLength={3} disabled={aCreating} />
                </div>
                <div>
                  <label className="form-label" htmlFor="fc-a-to">To</label>
                  <input id="fc-a-to" className="form-input" value={aTo} onChange={(e) => setATo(e.target.value)} placeholder="BOM" maxLength={3} disabled={aCreating} />
                </div>
                <div>
                  <label className="form-label" htmlFor="fc-a-date">Departure date</label>
                  <input id="fc-a-date" type="date" className="form-input" value={aDate} min={todayStr()} onChange={(e) => setADate(e.target.value)} disabled={aCreating} />
                </div>
                <div>
                  <label className="form-label" htmlFor="fc-a-target">Alert me at or below</label>
                  <input id="fc-a-target" type="number" min="1" className="form-input" value={aTarget} onChange={(e) => setATarget(e.target.value)} placeholder="e.g. 5000" disabled={aCreating} />
                </div>
              </div>
              {aError && <p className="field-error" role="alert">{aError}</p>}
              <button type="submit" className="btn btn-primary" disabled={aCreating} style={{ marginTop: 10 }}>
                {aCreating ? <Loader2 size={16} className="animate-spin" /> : <Bell size={16} />} <span>{aCreating ? 'Creating…' : 'Create alert'}</span>
              </button>
              <p className="fc-hint">Checked automatically every few hours. See it update here - this app does not send emails or push notifications for it.</p>
            </form>
          )}

          <div className="glass-panel fc-box">
            <h3 style={{ margin: '0 0 10px' }}>Your price alerts</h3>
            {alertsError && <p className="itin-alert is-error" role="alert"><AlertCircle size={14} aria-hidden="true" /> {alertsError}</p>}
            {alerts === null && !alertsError && <p className="itin-state">Loading…</p>}
            {alerts && alerts.length === 0 && <p className="itin-state">No price alerts yet.</p>}
            {alerts && alerts.length > 0 && (
              <ul className="fc-alert-list">
                {alerts.map((a) => (
                  <li key={a.id} className="fc-alert-row">
                    <div>
                      <strong>{a.from_airport} → {a.to_airport}</strong>{' '}
                      <span className="fc-hint">on {a.depart_date}, alert at or below {formatPrice(a.target_price, a.currency)}</span>
                      {a.last_price != null && <span className="fc-hint"> · last checked price: {formatPrice(a.last_price, a.currency)}</span>}
                    </div>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => removeAlert(a.id)} disabled={removing === a.id}>
                      {removing === a.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default FlightCheckPage;
