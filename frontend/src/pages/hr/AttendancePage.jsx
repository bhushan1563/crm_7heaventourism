import React, { useCallback, useEffect, useState } from 'react';
import { formatMinutes } from '../../utils/duration';
import { AlertCircle, CalendarDays, Clock, RefreshCw, Table2, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { getSocket } from '../../services/socket';
import { addMonths, todayIso } from '../../utils/calendarGrid';
import { formatLongDate } from '../../utils/dateHelper';
import HrMonthCalendar from '../../components/hr/HrMonthCalendar';
import MarkAttendance from '../../components/hr/MarkAttendance';
import ConfirmDialog from '../../components/ConfirmDialog';
import PageLoader from '../../components/PageLoader';
import LoginActivity from '../../components/hr/LoginActivity';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

const STATUS_LABEL = { present: 'Present', half_day: 'Half day', absent: 'Absent', on_leave: 'On leave', weekly_off: 'Weekly off', holiday: 'Holiday' };

// "Late" plus how late: "Late by 1h 25m" (counted from the shift start). Older records without the figure just say "Late".
const LateBadge = ({ minutes }) => <span className="hr-cal-tag high" style={{ marginLeft: 6 }}>{minutes > 0 ? `Late by ${formatMinutes(minutes)}` : 'Late'}</span>;
const formatTime = (iso) => (iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—');

const MyAttendance = () => {
  const [view, setView] = useState('calendar');
  const [anchor, setAnchor] = useState(todayIso());
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async (month) => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.getMyAttendance(month);
      if (res.success) setRecords(res.data);
      else setLoadError(res.message || 'Your attendance could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Your attendance could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(anchor.slice(0, 7)); }, [anchor, load]);

  // The person's leave (approved, and still-pending requests) so it shows on the calendar - including days in the future, which
  // have no attendance record yet. Refreshed the moment a decision arrives.
  const { token } = useAuth();
  const [leaves, setLeaves] = useState([]);
  const loadLeaves = useCallback(async () => {
    try {
      const res = await hrService.getMyLeave();
      if (res?.success) setLeaves(res.data);
    } catch { /* the calendar just shows attendance without it */ }
  }, []);
  useEffect(() => { loadLeaves(); }, [loadLeaves]);
  useEffect(() => {
    let active = true;
    let socket = null;
    const onNotification = (n) => { if (n?.type === 'leave_decided') loadLeaves(); };
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('notification', onNotification);
    });
    return () => { active = false; socket?.off('notification', onNotification); };
  }, [token, loadLeaves]);
  const leaveOn = (iso) => leaves.find((l) => l.fromDate <= iso && l.toDate >= iso && (l.status === 'approved' || l.status === 'pending'));

  const byDate = Object.fromEntries(records.map((r) => [r.date, r]));
  const isSunday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;

  return (
    <section className="glass-panel edit-section">
      <div className="edit-section-head">
        <h3>My attendance</h3>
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
            const record = byDate[iso];
            if (record) return <span className={`hr-cal-tag ${record.status}`}>{STATUS_LABEL[record.status]}</span>;
            if (isSunday(iso)) return <span className="hr-cal-tag weekly_off">Weekly off</span>;
            const leave = leaveOn(iso);
            if (leave) {
              const approved = leave.status === 'approved';
              return <span className={`hr-cal-tag ${approved ? 'on_leave' : 'pending'}`} title={`${leave.type} leave - ${approved ? 'approved' : 'waiting for approval'}`}>{approved ? 'On leave' : 'Leave pending'}</span>;
            }
            return null;
          }}
        />
      ) : records.length === 0 ? (
        <div className="hr-empty-center"><p className="hr-soon-tag">No records this month</p></div>
      ) : (
        <div className="table-container">
          <table className="luxury-table">
            <thead><tr><th>Date</th><th>Check in</th><th>Check out</th><th>Status</th></tr></thead>
            <tbody>
              {records.map((r) => (
                <tr key={r._id}>
                  <td>{formatLongDate(r.date)}</td>
                  <td>
                    {formatTime(r.checkIn?.time)}
                    {r.isLate && <LateBadge minutes={r.lateByMinutes} />}
                  </td>
                  <td>{formatTime(r.checkOut?.time)}</td>
                  <td><span className={`hr-cal-tag ${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

const AdminReport = () => {
  const { showToast } = useToast();
  const [from, setFrom] = useState(() => addMonths(todayIso(), -1));
  const [to, setTo] = useState(todayIso());
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState(null);
  const [status, setStatus] = useState('present');
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.getAttendanceReport({ from, to });
      if (res.success) setRows(res.data);
      else setLoadError(res.message || 'The report could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'The report could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const save = async (row) => {
    try {
      const res = await hrService.correctAttendance(row._id, { status, correctionNote: note });
      if (res.success) {
        showToast('Attendance record updated.', 'success');
        setRows((list) => list.map((r) => (r._id === row._id ? res.data : r)));
        setEditing(null);
      } else {
        showToast(res.message || 'Could not update the record.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not update the record.'), 'error');
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      const res = await hrService.deleteAttendance(confirmDelete._id);
      if (res.success) {
        showToast('Attendance record deleted.', 'success');
        setRows((list) => list.filter((r) => r._id !== confirmDelete._id));
        if (editing === confirmDelete._id) setEditing(null);
        setConfirmDelete(null);
      } else {
        showToast(res.message || 'Could not delete the record.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not delete the record.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="glass-panel edit-section">
      <div className="edit-section-head">
        <h3>Team attendance report</h3>
        <div className="edit-section-tools">
          <input type="date" className="form-input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
          <input type="date" className="form-input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
          <button type="button" className="btn btn-outline btn-sm" onClick={load}><RefreshCw size={14} /> Load</button>
        </div>
      </div>

      {loading ? (
        <PageLoader label="Loading the report…" />
      ) : loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : (
        <div className="table-container">
          <table className="luxury-table">
            <thead><tr><th>Date</th><th>Employee</th><th>Check in</th><th>Check out</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r._id}>
                  <td>{formatLongDate(r.date)}</td>
                  <td>{r.user ? `${r.user.firstName} ${r.user.lastName}` : '—'}</td>
                  <td>
                    {formatTime(r.checkIn?.time)}
                    {r.isLate && <LateBadge minutes={r.lateByMinutes} />}
                    {r.checkIn?.place && <span className="hr-att-place">{r.checkIn.place}</span>}
                  </td>
                  <td>
                    {formatTime(r.checkOut?.time)}
                    {r.checkOut?.place && <span className="hr-att-place">{r.checkOut.place}</span>}
                  </td>
                  <td>
                    {editing === r._id ? (
                      <select className="form-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
                        {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    ) : (
                      <span className={`hr-cal-tag ${r.status}`}>{STATUS_LABEL[r.status]}</span>
                    )}
                  </td>
                  <td>
                    {editing === r._id ? (
                      <div className="hr-att-row-actions">
                        <input className="form-input" placeholder="Reason for correction" value={note} onChange={(e) => setNote(e.target.value)} />
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => save(r)}>Save</button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    ) : (
                      <div className="hr-att-row-actions">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => { setEditing(r._id); setStatus(r.status); setNote(''); }}>Correct</button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm hr-audit-delete"
                          onClick={() => setConfirmDelete(r)}
                          aria-label={`Delete attendance for ${r.user ? `${r.user.firstName} ${r.user.lastName}` : 'employee'} on ${formatLongDate(r.date)}`}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        isOpen={Boolean(confirmDelete)}
        onClose={() => { if (!deleting) setConfirmDelete(null); }}
        onConfirm={remove}
        title="Delete attendance record?"
        message={confirmDelete
          ? `Remove the attendance record for ${confirmDelete.user ? `${confirmDelete.user.firstName} ${confirmDelete.user.lastName}` : 'this user'} on ${formatLongDate(confirmDelete.date)}? This cannot be undone.`
          : ''}
        confirmText="Delete"
        isDanger
        isLoading={deleting}
      />
    </section>
  );
};

/** Mark Attendance + a personal table/calendar view; Admins also get a team-wide report with manual corrections. */
export const AttendancePage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Attendance</h2>
          <p className="page-subtitle">Mark your attendance and see your record for the month.</p>
        </div>
      </div>
      {!isAdmin && (
        <>
          <MarkAttendance />
          <MyAttendance />
        </>
      )}
      {isAdmin && <AdminReport />}
      {isAdmin && <LoginActivity />}
    </div>
  );
};

export default AttendancePage;
