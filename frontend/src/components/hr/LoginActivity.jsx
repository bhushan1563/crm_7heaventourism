import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ExternalLink, LogIn, LogOut, MapPin, RefreshCw } from 'lucide-react';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { addMonths, todayIso } from '../../utils/calendarGrid';
import PageLoader from '../PageLoader';
import './hrShell.css';

const when = (iso) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const mapUrl = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;

/** Admin: every sign-in and sign-out with where it happened - the place name and the exact coordinates (a link opens the spot on a map). */
export const LoginActivity = () => {
  const [from, setFrom] = useState(() => addMonths(todayIso(), -1));
  const [to, setTo] = useState(todayIso());
  const [events, setEvents] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.getLoginActivity({ from, to });
      if (res.success) setEvents(res.data);
      else setLoadError(res.message || 'The sign-in activity could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'The sign-in activity could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return events;
    return events.filter((e) => `${e.user?.firstName || ''} ${e.user?.lastName || ''} ${e.place || ''}`.toLowerCase().includes(q));
  }, [events, search]);

  return (
    <section className="glass-panel edit-section" aria-label="Sign-in and sign-out locations">
      <div className="edit-section-head">
        <h3><MapPin size={15} /> Sign-in &amp; sign-out locations</h3>
        <div className="edit-section-tools">
          <input type="search" className="form-input" placeholder="Search a person or place" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search sign-in activity" />
          <input type="date" className="form-input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Activity from date" />
          <input type="date" className="form-input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Activity to date" />
          <button type="button" className="btn btn-outline btn-sm" onClick={load}><RefreshCw size={14} /> Load</button>
        </div>
      </div>
      <p className="hr-queue-meta">Recorded each time someone signs in or out, while location tracking is on (HR Settings). The place name is looked up from the coordinates.</p>
      {loading ? (
        <PageLoader label="Loading sign-in activity…" />
      ) : loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : shown.length === 0 ? (
        <p className="hr-soon-tag">No sign-ins or sign-outs in this range.</p>
      ) : (
        <div className="table-container">
          <table className="luxury-table hr-login-table">
            <thead><tr><th>When</th><th>Employee</th><th>Event</th><th>Place</th><th>Coordinates</th></tr></thead>
            <tbody>
              {shown.map((e) => {
                const hasPoint = e.lat != null && e.lng != null;
                return (
                  <tr key={e._id}>
                    <td>{when(e.at)}</td>
                    <td>{e.user ? `${e.user.firstName} ${e.user.lastName}` : 'Deleted user'}</td>
                    <td><span className={`hr-login-chip is-${e.type}`}>{e.type === 'login' ? <LogIn size={12} /> : <LogOut size={12} />} {e.type === 'login' ? 'Signed in' : 'Signed out'}</span></td>
                    <td>{e.place || <span className="hr-queue-meta">{hasPoint ? 'Name not available' : 'No location shared'}</span>}</td>
                    <td>
                      {hasPoint ? (
                        <a href={mapUrl(e.lat, e.lng)} target="_blank" rel="noreferrer" className="hr-login-coords" aria-label={`Open ${e.lat}, ${e.lng} on a map`}>
                          {Number(e.lat).toFixed(5)}, {Number(e.lng).toFixed(5)} <ExternalLink size={11} />
                          {e.accuracy != null && <small> ±{Math.round(e.accuracy)} m</small>}
                        </a>
                      ) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export default LoginActivity;
