import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Mail, MapPin, ShieldAlert, Save, Settings, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import PageLoader from '../../components/PageLoader';
import DepartmentsPanel from '../../components/hr/DepartmentsPanel';
import PayslipSettingsPanel from '../../components/hr/payslip/PayslipSettingsPanel';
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
  const [testingEmail, setTestingEmail] = useState(false);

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
      const payload = { ...form, smtp: { ...form.smtp } };
      if (!payload.smtp.pass) delete payload.smtp.pass;
      const res = await hrService.updateHrSettings(payload);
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

  const sendTestEmail = async () => {
    setTestingEmail(true);
    try {
      const res = await hrService.sendTestEmail();
      showToast(res.message, res.success ? 'success' : 'error');
      if (res.data) setForm((f) => ({ ...f, smtpTestLog: res.data.smtpTestLog }));
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not send the test email.'), 'error');
    } finally {
      setTestingEmail(false);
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
          <p className="page-subtitle">Work week, shift hours, lateness grace, payslip draw day and the SMTP account used for HR email.</p>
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

          <div className="edit-section-head"><h3>App address</h3></div>
          <p className="hr-queue-meta">The address your team opens the app at. Emails (payslips, onboarding approvals, the test email) use it to add an "Open 7Heaven" link that goes straight to the right page.</p>
          <div className="form-group">
            <label className="form-label" htmlFor="app-url">App address</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input id="app-url" className="form-input" style={{ flex: '1 1 260px' }} placeholder="https://crm.yourcompany.in" value={form.appUrl || ''} onChange={(e) => setForm((f) => ({ ...f, appUrl: e.target.value }))} />
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm((f) => ({ ...f, appUrl: window.location.origin }))}>Use this site's address</button>
            </div>
          </div>

          <div className="edit-section-head">
            <h3>Email (SMTP)</h3>
            <span className={`hr-status-chip ${form.smtp.host && form.smtp.fromAddress ? 'is-verified' : 'is-pending'}`}>{form.smtp.host && form.smtp.fromAddress ? 'Set up' : 'Not set up yet'}</span>
          </div>
          <p className="hr-queue-meta">Fill in the account the app sends email from, then press <strong>Save</strong> and <strong>Send test email</strong> (it goes to your own address).</p>
          <div className="hr-notif-row" style={{ marginBottom: 6 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm((f) => ({ ...f, smtp: { ...f.smtp, host: 'smtp.gmail.com', port: 587, secure: false } }))}>Use Gmail</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm((f) => ({ ...f, smtp: { ...f.smtp, host: 'smtp.office365.com', port: 587, secure: false } }))}>Use Outlook / Microsoft 365</button>
          </div>
          <details className="hr-queue-meta">
            <summary>How to set up Gmail (App password)</summary>
            <ol style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>Press <strong>Use Gmail</strong> above.</li>
              <li>In your Google account, turn on <strong>2-Step Verification</strong>, then open <em>myaccount.google.com/apppasswords</em> and create an App password (16 letters).</li>
              <li>Username and From address: your full Gmail address. Password: the 16-letter App password (not your normal password).</li>
              <li>Leave <strong>Use TLS</strong> unticked for port 587 (tick it only for port 465).</li>
            </ol>
          </details>
          <div className="hr-onboard-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="smtp-host">Host</label>
              <input id="smtp-host" className="form-input" value={form.smtp.host} onChange={(e) => setForm((f) => ({ ...f, smtp: { ...f.smtp, host: e.target.value } }))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="smtp-port">Port</label>
              <input id="smtp-port" type="number" className="form-input" value={form.smtp.port} onChange={(e) => setForm((f) => ({ ...f, smtp: { ...f.smtp, port: Number(e.target.value) } }))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="smtp-user">Username</label>
              <input id="smtp-user" className="form-input" value={form.smtp.user} onChange={(e) => setForm((f) => ({ ...f, smtp: { ...f.smtp, user: e.target.value } }))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="smtp-pass">Password</label>
              <input id="smtp-pass" type="password" className="form-input" placeholder="Leave blank to keep the current password" value={form.smtp.pass} onChange={(e) => setForm((f) => ({ ...f, smtp: { ...f.smtp, pass: e.target.value } }))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="smtp-from-address">From address</label>
              <input id="smtp-from-address" type="email" className="form-input" value={form.smtp.fromAddress} onChange={(e) => setForm((f) => ({ ...f, smtp: { ...f.smtp, fromAddress: e.target.value } }))} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="smtp-from-name">From name</label>
              <input id="smtp-from-name" className="form-input" value={form.smtp.fromName} onChange={(e) => setForm((f) => ({ ...f, smtp: { ...f.smtp, fromName: e.target.value } }))} />
            </div>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={form.smtp.secure} onChange={(e) => setForm((f) => ({ ...f, smtp: { ...f.smtp, secure: e.target.checked } }))} /> Use TLS (secure)
            </label>
          </div>

          <div className="page-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}><Save size={15} /> {saving ? 'Saving…' : 'Save settings'}</button>
            <button type="button" className="btn btn-outline" disabled={testingEmail} onClick={sendTestEmail}>
              <Mail size={15} /> {testingEmail ? 'Sending…' : 'Send test email'}
            </button>
          </div>

          {form.smtpTestLog?.length > 0 && (
            <div className="hr-smtp-log">
              <h4>Recent test emails</h4>
              <ul>
                {form.smtpTestLog.map((entry, i) => (
                  <li key={i} className={entry.success ? 'is-ok' : 'is-fail'}>
                    {entry.success ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                    <span>{new Date(entry.at).toLocaleString()} - {entry.to || 'unknown recipient'} - {entry.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>
      )}

      <PayslipSettingsPanel />
      <DepartmentsPanel />
    </div>
  );
};

export default HrSettingsPage;
