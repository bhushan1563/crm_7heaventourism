import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarDays, CheckCircle2, Table2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getSocket } from '../../services/socket';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { addMonths, todayIso } from '../../utils/calendarGrid';
import { formatLongDate } from '../../utils/dateHelper';
import HrMonthCalendar from '../../components/hr/HrMonthCalendar';
import PageLoader from '../../components/PageLoader';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

// 'earned' is no longer offered for new requests but is still named here, so leave that was saved as Earned keeps showing correctly.
const TYPE_LABEL = { casual: 'Casual', sick: 'Sick', earned: 'Earned', unpaid: 'Unpaid', other: 'Other' };
const REQUEST_TYPES = ['casual', 'sick', 'unpaid', 'other'];
const STATUS_LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };

const RequestLeave = ({ onSubmitted }) => {
  const { showToast } = useToast();
  const [type, setType] = useState('casual');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await hrService.createLeave({ type, fromDate, toDate, reason });
      if (res.success) {
        showToast(res.message || 'Leave request submitted.', 'success');
        setFromDate(''); setToDate(''); setReason('');
        onSubmitted();
      } else {
        setError(res.message || 'Could not submit the leave request.');
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Could not submit the leave request.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="glass-panel edit-section" onSubmit={submit}>
      <h3>Request leave</h3>
      <div className="basics-grid">
        <div className="form-group">
          <label className="form-label" htmlFor="leave-type">Type</label>
          <select id="leave-type" className="form-select" value={type} onChange={(e) => setType(e.target.value)}>
            {REQUEST_TYPES.map((k) => <option key={k} value={k}>{TYPE_LABEL[k]}</option>)}
          </select>
        </div>
        <div />
        <div className="form-group">
          <label className="form-label" htmlFor="leave-from">From date</label>
          <input id="leave-from" type="date" className="form-input" value={fromDate} onChange={(e) => setFromDate(e.target.value)} required />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="leave-to">To date</label>
          <input id="leave-to" type="date" className="form-input" value={toDate} onChange={(e) => setToDate(e.target.value)} required />
        </div>
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="leave-reason">Reason</label>
        <textarea id="leave-reason" className="form-textarea" value={reason} onChange={(e) => setReason(e.target.value)} required />
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="page-actions">
        <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Submitting…' : 'Submit request'}</button>
      </div>
    </form>
  );
};

const MyLeave = ({ reloadToken }) => {
  const [view, setView] = useState('table');
  const [anchor, setAnchor] = useState(todayIso());
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.getMyLeave();
      if (res.success) setLeaves(res.data);
      else setLoadError(res.message || 'Your leave requests could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Your leave requests could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load, reloadToken]);

  const onDay = (iso) => leaves.find((l) => l.fromDate <= iso && l.toDate >= iso && l.status !== 'rejected');

  return (
    <section className="glass-panel edit-section">
      <div className="edit-section-head">
        <h3>My leave requests</h3>
        <div className="itin-tabs">
          <button type="button" className={view === 'calendar' ? 'is-active' : ''} onClick={() => setView('calendar')}><CalendarDays size={14} /> Calendar</button>
          <button type="button" className={view === 'table' ? 'is-active' : ''} onClick={() => setView('table')}><Table2 size={14} /> Table</button>
        </div>
      </div>

      {loading ? (
        <PageLoader label="Loading…" />
      ) : loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : view === 'calendar' ? (
        <HrMonthCalendar
          anchor={anchor}
          onPrev={() => setAnchor((a) => addMonths(a, -1))}
          onNext={() => setAnchor((a) => addMonths(a, 1))}
          renderDay={(iso) => {
            const leave = onDay(iso);
            return leave ? <span className={`hr-cal-tag ${leave.status}`}>{TYPE_LABEL[leave.type]}</span> : null;
          }}
        />
      ) : leaves.length === 0 ? (
        <div className="hr-empty-center"><p className="hr-soon-tag">No leave requests yet</p></div>
      ) : (
        <div className="table-container">
          <table className="luxury-table">
            <thead><tr><th>Type</th><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>Note</th></tr></thead>
            <tbody>
              {leaves.map((l) => (
                <tr key={l._id}>
                  <td>{TYPE_LABEL[l.type]}</td>
                  <td>{formatLongDate(l.fromDate)}</td>
                  <td>{formatLongDate(l.toDate)}</td>
                  <td>{l.reason}</td>
                  <td><span className={`hr-cal-tag ${l.status}`}>{STATUS_LABEL[l.status]}</span></td>
                  <td>{l.approverNote || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

const ApprovalQueue = () => {
  const { showToast } = useToast();
  const [rows, setRows] = useState(null); // null = not available to this person
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState({});
  const [deciding, setDeciding] = useState('');

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await hrService.getLeaveForApproval();
      setRows(res.success ? res.data : null);
    } catch {
      if (!silent) setRows(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // A new leave request arrives while the approver has this page open: it appears at once (no refresh, no loading flash).
  const { token } = useAuth();
  useEffect(() => {
    let active = true;
    let socket = null;
    const onNotification = (n) => { if (n?.type === 'leave_requested') load({ silent: true }); };
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('notification', onNotification);
    });
    return () => { active = false; socket?.off('notification', onNotification); };
  }, [token, load]);

  const decide = async (row, decision) => {
    setDeciding(row._id);
    try {
      const res = await hrService.decideLeave(row._id, { decision, note: notes[row._id] || '' });
      if (res.success) {
        showToast(res.message || 'Saved.', 'success');
        setRows((list) => list.filter((r) => r._id !== row._id));
      } else {
        showToast(res.message || 'Could not record the decision.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not record the decision.'), 'error');
    } finally {
      setDeciding('');
    }
  };

  if (loading) return <PageLoader label="Loading the approval queue…" />;
  if (!rows) return null; // this person manages no department and is not an Admin

  return (
    <section className="glass-panel edit-section">
      <h3>Leave requests awaiting your approval</h3>
      {rows.length === 0 ? (
        <div className="hr-soon"><CheckCircle2 size={28} /><p>Nothing pending right now.</p></div>
      ) : (
        <div className="hr-queue">
          {rows.map((row) => (
            <div className="hr-queue-row" key={row._id}>
              <div className="hr-queue-info">
                <span className="hr-queue-name">{row.user?.firstName} {row.user?.lastName}</span>
                <span className="hr-queue-meta">{TYPE_LABEL[row.type]} leave · {formatLongDate(row.fromDate)} – {formatLongDate(row.toDate)}</span>
                <span className="hr-queue-meta">{row.reason}</span>
              </div>
              <div className="hr-queue-actions">
                <input className="form-input" placeholder="Note (optional)" value={notes[row._id] || ''} onChange={(e) => setNotes((m) => ({ ...m, [row._id]: e.target.value }))} />
                <div className="hr-queue-actions-row">
                  <button type="button" className="btn btn-primary btn-sm" disabled={deciding === row._id} onClick={() => decide(row, 'approved')}>Approve</button>
                  <button type="button" className="btn btn-outline btn-sm" disabled={deciding === row._id} onClick={() => decide(row, 'rejected')}>Reject</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

/** Request leave, see your own requests (table + calendar), and - for an Admin or a department manager - decide the ones waiting on you. */
export const LeaveManagementPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  const [reloadToken, setReloadToken] = useState(0);

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Leave Management</h2>
          <p className="page-subtitle">Request leave and track its status.</p>
        </div>
      </div>
      {!isAdmin && <RequestLeave onSubmitted={() => setReloadToken((n) => n + 1)} />}
      {!isAdmin && <MyLeave reloadToken={reloadToken} />}
      <ApprovalQueue />
    </div>
  );
};

export default LeaveManagementPage;
