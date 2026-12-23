import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ExternalLink, LogIn, LogOut, MapPin, RefreshCw, Trash2 } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import ConfirmDialog from '../ConfirmDialog';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { addMonths, todayIso } from '../../utils/calendarGrid';
import PageLoader from '../PageLoader';
import './hrShell.css';

const when = (iso) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const mapUrl = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;

/** Admin: every sign-in and sign-out with where it happened - the place name and the exact coordinates (a link opens the spot on a map). */
export const LoginActivity = () => {
  const { showToast } = useToast();
  const [selected, setSelected] = useState(() => new Set());
  const [confirm, setConfirm] = useState(null); // 'selected' | 'all'
  const [deleting, setDeleting] = useState(false);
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
      if (res.success) { setEvents(res.data); setSelected(new Set()); }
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

  const allShownSelected = shown.length > 0 && shown.every((e) => selected.has(e._id));
  const toggleOne = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSelected(allShownSelected ? new Set() : new Set(shown.map((e) => e._id)));
  // "Delete all" means everything in the chosen dates - or, while a search is narrowing the list, exactly the rows shown
  const searching = Boolean(search.trim());
  const allCount = searching ? shown.length : events.length;

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      const payload = confirm === 'selected'
        ? { ids: [...selected] }
        : searching ? { ids: shown.map((e) => e._id) } : { all: true, from, to };
      const res = await hrService.deleteLoginActivity(payload);
      if (!res.success) { showToast(res.message || 'Could not delete the records.', 'error'); return; }
      showToast(res.message || 'Deleted.', 'success');
      setConfirm(null);
      await load();
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not delete the records.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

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
      {!loading && !loadError && events.length > 0 && (
        <div className="hr-login-bulk" role="toolbar" aria-label="Delete sign-in records">
          <span className="hr-queue-meta">{selected.size ? `${selected.size} selected` : 'Tick rows to delete them, or delete everything shown.'}</span>
          <button type="button" className="btn btn-outline btn-sm hr-audit-delete" disabled={selected.size === 0} onClick={() => setConfirm('selected')}><Trash2 size={13} /> Delete selected ({selected.size})</button>
          <button type="button" className="btn btn-outline btn-sm hr-audit-delete" disabled={allCount === 0} onClick={() => setConfirm('all')}><Trash2 size={13} /> Delete all ({allCount})</button>
        </div>
      )}
      {loading ? (
        <PageLoader label="Loading sign-in activity…" />
      ) : loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : shown.length === 0 ? (
        <div className="hr-empty-center"><p className="hr-soon-tag">No sign-ins or sign-outs in this range.</p></div>
      ) : (
        <div className="table-container">
          <table className="luxury-table hr-login-table">
            <thead><tr>
              <th className="hr-login-check"><input type="checkbox" aria-label="Select all shown" checked={allShownSelected} onChange={toggleAll} /></th>
              <th>When</th><th>Employee</th><th>Event</th><th>Place</th><th>Coordinates</th>
            </tr></thead>
            <tbody>
              {shown.map((e) => {
                const hasPoint = e.lat != null && e.lng != null;
                return (
                  <tr key={e._id} className={selected.has(e._id) ? 'is-selected' : undefined}>
                    <td className="hr-login-check"><input type="checkbox" aria-label={`Select the ${e.type === 'login' ? 'sign-in' : 'sign-out'} of ${e.user ? `${e.user.firstName} ${e.user.lastName}` : 'a deleted user'} at ${when(e.at)}`} checked={selected.has(e._id)} onChange={() => toggleOne(e._id)} /></td>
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
      <ConfirmDialog
        isOpen={Boolean(confirm)}
        onClose={() => !deleting && setConfirm(null)}
        onConfirm={confirmDelete}
        isLoading={deleting}
        isDanger
        title={confirm === 'selected' ? 'Delete selected records' : 'Delete all records'}
        message={confirm === 'selected'
          ? `Permanently delete the ${selected.size} selected sign-in / sign-out record${selected.size === 1 ? '' : 's'}? This cannot be undone.`
          : searching
            ? `Permanently delete the ${shown.length} record${shown.length === 1 ? '' : 's'} matching your search? This cannot be undone.`
            : `Permanently delete every sign-in and sign-out record from ${from} to ${to}? This cannot be undone.`}
        confirmText="Yes, delete"
      />
    </section>
  );
};

export default LoginActivity;
