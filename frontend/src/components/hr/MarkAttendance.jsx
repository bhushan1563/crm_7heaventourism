import React, { useCallback, useEffect, useState } from 'react';
import { LogIn, LogOut } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { currentLocationIfEnabled } from '../../utils/geolocation';
import { todayIso } from '../../utils/calendarGrid';
import { formatLongDate } from '../../utils/dateHelper';
import PageLoader from '../PageLoader';

const formatTime = (iso) => (iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—');

/** The self check-in/check-out card: used on both the Attendance page and the HR Dashboard so "check in" is one
 * tap away from wherever an employee lands, not buried behind a navigation step. */
export const MarkAttendance = ({ compact = false }) => {
  const { showToast } = useToast();
  const [today, setToday] = useState(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [locationNote, setLocationNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await hrService.getTodayAttendance();
      if (res.success) setToday(res.data);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (which) => {
    setWorking(true);
    setLocationNote('');
    try {
      const loc = await currentLocationIfEnabled();
      if (!loc) setLocationNote('Could not get your location (permission denied or unavailable) - recorded without it.');
      const res = await (which === 'in' ? hrService.checkIn(loc) : hrService.checkOut(loc));
      if (res.success) {
        showToast(res.message || 'Saved.', 'success');
        setToday(res.data);
      } else {
        showToast(res.message || 'Could not record it.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not record it.'), 'error');
    } finally {
      setWorking(false);
    }
  };

  if (loading) return compact ? null : <PageLoader label="Loading today's attendance…" />;

  const checkedIn = Boolean(today?.checkIn?.time);
  const checkedOut = Boolean(today?.checkOut?.time);

  return (
    <div className="hr-status-card">
      <h3>{compact ? 'Today' : `Mark attendance - ${formatLongDate(todayIso())}`}</h3>
      {!checkedIn && <p>You have not checked in yet today.</p>}
      {checkedIn && !checkedOut && <p>Checked in at <strong>{formatTime(today.checkIn.time)}</strong>.</p>}
      {checkedIn && checkedOut && (
        <p>Checked in at <strong>{formatTime(today.checkIn.time)}</strong>, checked out at <strong>{formatTime(today.checkOut.time)}</strong>.</p>
      )}
      {locationNote && <p className="field-error" role="alert">{locationNote}</p>}
      <div className="page-actions">
        <button type="button" className="btn btn-primary" disabled={working || checkedIn} onClick={() => act('in')}>
          <LogIn size={15} /> Check In
        </button>
        <button type="button" className="btn btn-outline" disabled={working || !checkedIn || checkedOut} onClick={() => act('out')}>
          <LogOut size={15} /> Check Out
        </button>
      </div>
    </div>
  );
};

export default MarkAttendance;
