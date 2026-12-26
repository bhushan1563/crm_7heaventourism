import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, MapPin, ShieldAlert, Save, Settings } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import PageLoader from '../../components/PageLoader';
import DepartmentsPanel from '../../components/hr/DepartmentsPanel';
import PayslipSettingsPanel from '../../components/hr/payslip/PayslipSettingsPanel';
import SmtpSettingsPanel from '../../components/hr/SmtpSettingsPanel';
import DataExportPanel from '../../components/hr/DataExportPanel';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Admin-only: the HR policy knobs (work week, shift hours, lateness grace, payslip draw day) and the SMTP account
 * every HR email is sent from - none of this has a code-level default once an Admin sets it here. */
export const HrSettingsPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  const { showToast } = useToast();
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!isAdmin) { setLoading(false); return; }
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.getHrSettings();
      if (res.success) setForm({ ...res.data, smtp: { ...res.data.smtp, pass: '' } });
      else setLoadError(res.message || 'HR settings could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'HR settings could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggleWeeklyOff = (day) => {
    setForm((f) => {
      const has = f.weeklyOffDays.includes(day);
      return { ...f, weeklyOffDays: has ? f.weeklyOffDays.filter((d) => d !== day) : [...f.weeklyOffDays, day].sort() };
    });
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      // Email settings have their own card; the app address (for the "Open 7Heaven" link in emails) is simply this site's.
      const { smtp, smtpTestLog, payslip, ...policy } = form;
      const res = await hrService.updateHrSettings({ ...policy, appUrl: form.appUrl || window.location.origin });
      if (res.success) {
        showToast('HR settings saved.', 'success');
        setForm({ ...res.data, smtp: { ...res.data.smtp, pass: '' } });
      } else {
        showToast(res.message || 'Could not save HR settings.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not save HR settings.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="hr-soon" role="alert">
        <AlertCircle size={28} />
        <p>HR Settings is for administrators only.</p>
      </div>
    );
  }

  if (loading) return <PageLoader label="Loading HR settings…" />;

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title"><Settings size={18} /> HR Settings</h2>
          <p className="page-subtitle">Work week, shift hours, lateness grace, payslip draw day and the email account used for HR email.</p>
        </div>
        <div className="page-actions">
          <Link to="/hr/chat-audit" className="btn btn-outline btn-sm"><ShieldAlert size={14} /> Chat audit</Link>
        </div>
      </div>

      {loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : (
        <form onSubmit={save} className="glass-panel edit-section">
          <div className="edit-section-head"><h3>Work week &amp; shift</h3></div>
          <div className="form-group">
            <span className="form-label">Weekly off days</span>
            <div className="page-actions">
              {WEEKDAYS.map((label, day) => (
                <label key={label} className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={form.weeklyOffDays.includes(day)} onChange={() => toggleWeeklyOff(day)} /> {label}
                </label>
              ))}
            </div>
          </div>
          <div className="hr-onboard-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="shift-start">Shift start</label>
              <input id="shift-start" type="time" className="form-input" value={form.shiftStart} onChange={(e) => setForm((f) => ({ ...f, shiftStart: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="shift-end">Shift end</label>
              <input id="shift-end" type="time" className="form-input" value={form.shiftEnd} onChange={(e) => setForm((f) => ({ ...f, shiftEnd: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="late-grace">Late grace (minutes)</label>
              <input id="late-grace" type="number" min="0" className="form-input" value={form.lateGraceMinutes} onChange={(e) => setForm((f) => ({ ...f, lateGraceMinutes: Number(e.target.value) }))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="draw-day">Payslip draw day</label>
              <input id="draw-day" type="number" min="1" max="28" className="form-input" value={form.payslipDrawDay} onChange={(e) => setForm((f) => ({ ...f, payslipDrawDay: Number(e.target.value) }))} />
            </div>
          </div>

          <div className="edit-section-head"><h3><MapPin size={15} /> Location tracking</h3></div>
          <div className="form-group">
            <label className="hr-settings-toggle">
              <input
                type="checkbox"
                checked={form.locationTrackingEnabled}
                onChange={(e) => setForm((f) => ({ ...f, locationTrackingEnabled: e.target.checked }))}
              />
              <span>
                <strong>Capture location on login, logout and attendance check-in/out</strong>
                <small>When off, the browser is never asked for a location at all - not just that it's discarded afterwards.</small>
              </span>
            </label>
          </div>

          <div className="page-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}><Save size={15} /> {saving ? 'Saving…' : 'Save settings'}</button>
          </div>
        </form>
      )}

      {!loadError && <SmtpSettingsPanel />}
      <PayslipSettingsPanel />
      <DepartmentsPanel />
      <DataExportPanel />
    </div>
  );
};

export default HrSettingsPage;
