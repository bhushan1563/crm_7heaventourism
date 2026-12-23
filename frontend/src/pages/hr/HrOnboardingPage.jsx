import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Loader2, RefreshCw, Upload, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { mediaUrl, uploadPhoto } from '../../services/mediaService';
import { photoProblem } from '../../utils/photos';
import { digitsOnly, aadhaarProblem, panProblem, mobileProblem, bloodGroupProblem, emailProblem, bareMobile, BLOOD_GROUPS } from '../../utils/hrValidators';
import PageLoader from '../../components/PageLoader';
import { timeAgo } from '../../utils/timeAgo';
import { ONBOARDING_CHANGED, useOnboardingChanges } from '../../hooks/usePendingOnboarding';
import HrDashboardPage from './HrDashboardPage';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

// Restricts what can even be typed (digitsOnly, upper-cased letters+digits, ...) and caps length to the real
// format, so a person finds out "that's not a valid Aadhaar number" by simply not being able to type junk into
// it, rather than only after submitting and getting a server error back.
const FIELDS = [
  ['aadharNumber', 'Aadhar Number', { filter: digitsOnly, maxLength: 12, inputMode: 'numeric', problem: aadhaarProblem }],
  ['panNumber', 'PAN Number', { filter: (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''), maxLength: 10, problem: panProblem }],
  ['personalEmail', 'Personal Email', { type: 'email', problem: emailProblem }],
  ['mobile', 'Mobile Number', { filter: (v) => v.replace(/[^\d+]/g, ''), maxLength: 13, inputMode: 'tel', problem: (v) => mobileProblem(v, 'Mobile number') }],
  ['parentsMobile', "Parent's Mobile Number", { filter: (v) => v.replace(/[^\d+]/g, ''), maxLength: 13, inputMode: 'tel', problem: (v) => mobileProblem(v, "Parent's mobile number") }],
  ['bloodGroup', 'Blood Group', { type: 'select', problem: bloodGroupProblem }],
  ['currentAddress', 'Current Address', { type: 'textarea', problem: (v) => (String(v || '').trim().length < 10 ? 'Please enter your full current address.' : null) }]
];

// Optional - collected once here so the dashboard can surface birthdays and work anniversaries without anyone
// having to re-enter them later.
const DATE_FIELDS = [
  ['dateOfBirth', 'Date of Birth (optional)'],
  ['dateOfJoining', 'Date of Joining (optional)']
];

const DOCS = [
  ['aadharDocToken', 'Aadhar Card'],
  ['panDocToken', 'PAN Card'],
  ['educationDocToken', 'Last Education Copy']
];

const STATUS_LABEL = { not_started: 'Not started', pending_verification: 'Pending verification', verified: 'Verified', rejected: 'Rejected' };
const STATUS_CLASS = { pending_verification: 'is-pending', verified: 'is-verified', rejected: 'is-rejected' };

/** One document tile: picks a file, shrinks + uploads it (purpose: hr_onboarding), and shows a preview once it has a token. */
const DocUpload = ({ label, token, onChange, disabled, selfie = false }) => {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const pick = async (file) => {
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) { setError(problem); return; }
    setError('');
    setUploading(true);
    try {
      const uploaded = await uploadPhoto(file, 'hr_onboarding');
      onChange(uploaded.token);
    } catch (err) {
      setError(err.message || 'The document could not be uploaded.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className={`hr-doc-upload${token ? ' is-done' : ''}`}>
      <strong>{label}</strong>
      {token && <img className="hr-doc-thumb" src={mediaUrl(token)} alt={`${label} uploaded`} />}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        {...(selfie ? { capture: 'user' } : {})} /* on a phone the front camera opens straight away for a selfie */
        style={{ display: 'none' }}
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <button type="button" className="btn btn-outline btn-sm" disabled={disabled || uploading} onClick={() => inputRef.current?.click()}>
        {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
        <span>{selfie ? (token ? 'Retake / replace photo' : 'Take or upload a photo') : (token ? 'Replace photo' : 'Upload photo')}</span>
      </button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
};

const emptyForm = () => ({
  aadharNumber: '', panNumber: '', personalEmail: '', mobile: '', parentsMobile: '', bloodGroup: '', currentAddress: '',
  dateOfBirth: '', dateOfJoining: '',
  aadharDocToken: '', panDocToken: '', educationDocToken: '', photoToken: ''
});

const EmployeeOnboarding = () => {
  const { showToast } = useToast();
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(emptyForm());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.getMyOnboarding();
      if (res.success) {
        setMe(res.data);
        const p = res.data.hrProfile || {};
        const picked = Object.fromEntries(
          Object.entries(p)
            .filter(([k]) => k in emptyForm())
            .map(([k, v]) => [k, (k === 'dateOfBirth' || k === 'dateOfJoining') && v ? String(v).slice(0, 10) : v])
        );
        setForm({ ...emptyForm(), ...picked });
      } else {
        setLoadError(res.message || 'Your HR onboarding status could not be loaded.');
      }
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Your HR onboarding status could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const setField = (key, value, filter) => {
    setForm((f) => ({ ...f, [key]: filter ? filter(value) : value }));
    setFieldErrors((errs) => (errs[key] ? { ...errs, [key]: undefined } : errs));
  };

  const submit = async (e) => {
    e.preventDefault();
    setFormError('');

    const errors = {};
    for (const [key, , cfg] of FIELDS) {
      const problem = cfg.problem(form[key]);
      if (problem) errors[key] = problem;
    }
    if (!errors.mobile && !errors.parentsMobile && bareMobile(form.mobile) === bareMobile(form.parentsMobile)) {
      errors.parentsMobile = "Parent's mobile number must be different from your own.";
    }
    if (!form.photoToken) errors.photoToken = 'Please add your photo.';
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      setFormError('Please fix the highlighted fields before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await hrService.submitOnboarding(form);
      if (res.success) {
        showToast(res.message || 'Submitted.', 'success');
        setMe(res.data);
      } else {
        setFormError(res.message || 'Could not submit your details.');
      }
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not submit your details. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <PageLoader label="Loading your HR onboarding status…" />;
  if (loadError) {
    return (
      <div className="hr-soon" role="alert">
        <AlertCircle size={32} aria-hidden="true" />
        <h3>Could not load your HR onboarding status</h3>
        <p>{loadError}</p>
        <button type="button" className="btn btn-outline" onClick={load}><RefreshCw size={14} /> Try again</button>
      </div>
    );
  }

  if (me.hrStatus === 'verified') return <HrDashboardPage me={me} />;

  if (me.hrStatus === 'pending_verification') {
    return (
      <div className="hr-page">
        <div className="hr-status-card">
          <span className={`hr-status-chip ${STATUS_CLASS.pending_verification}`}><Clock size={14} /> {STATUS_LABEL.pending_verification}</span>
          <h3>Your details have been submitted</h3>
          <p>An administrator will verify your Aadhar, PAN and education documents shortly. You will be able to use the rest of HR Management once they do.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Complete your HR onboarding</h2>
          <p className="page-subtitle">Fill in your details and upload your documents. An administrator will verify them before you can use HR Management.</p>
        </div>
      </div>

      {me.hrStatus === 'rejected' && (
        <div className="itin-alert is-error" role="alert">
          <XCircle size={16} />
          <span>Your previous submission was rejected{me.hrProfile?.rejectionReason ? `: ${me.hrProfile.rejectionReason}` : '.'} Please correct it and submit again.</span>
        </div>
      )}

      <form onSubmit={submit} className="hr-page">
        <section className="glass-panel edit-section">
          <h3>Your details</h3>
          <div className="hr-onboard-grid">
            {FIELDS.map(([key, label, cfg]) => (
              <div className="form-group" key={key}>
                <label className="form-label" htmlFor={`hr-${key}`}>{label}</label>
                {cfg.type === 'textarea' ? (
                  <textarea id={`hr-${key}`} className="form-textarea" value={form[key]} onChange={(e) => setField(key, e.target.value)} />
                ) : cfg.type === 'select' ? (
                  <select id={`hr-${key}`} className="form-input" value={form[key]} onChange={(e) => setField(key, e.target.value)}>
                    <option value="">Select…</option>
                    {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                ) : (
                  <input
                    id={`hr-${key}`}
                    type={cfg.type || 'text'}
                    className="form-input"
                    inputMode={cfg.inputMode}
                    maxLength={cfg.maxLength}
                    value={form[key]}
                    onChange={(e) => setField(key, e.target.value, cfg.filter)}
                  />
                )}
                {fieldErrors[key] && <p className="field-error" role="alert">{fieldErrors[key]}</p>}
              </div>
            ))}
            {DATE_FIELDS.map(([key, label]) => (
              <div className="form-group" key={key}>
                <label className="form-label" htmlFor={`hr-${key}`}>{label}</label>
                <input id={`hr-${key}`} type="date" className="form-input" value={form[key]} onChange={(e) => setField(key, e.target.value)} />
              </div>
            ))}
          </div>
        </section>

        <section className="glass-panel edit-section">
          <h3>Your photo</h3>
          <p className="hr-queue-meta">A clear picture of your face (a selfie is fine), no sunglasses. It is shown to the administrator who verifies you, and becomes your profile picture.</p>
          <div className="hr-onboard-docs">
            <DocUpload selfie label="Your photo" token={form.photoToken} disabled={submitting} onChange={(token) => setField('photoToken', token)} />
          </div>
          {fieldErrors.photoToken && <p className="field-error" role="alert">{fieldErrors.photoToken}</p>}
        </section>

        <section className="glass-panel edit-section">
          <h3>Your documents</h3>
          <div className="hr-onboard-docs">
            {DOCS.map(([key, label]) => (
              <DocUpload key={key} label={label} token={form[key]} disabled={submitting} onChange={(token) => setField(key, token)} />
            ))}
          </div>
        </section>

        {formError && <p className="field-error" role="alert">{formError}</p>}

        <div className="page-actions">
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Submitting…' : 'Submit for verification'}
          </button>
        </div>
      </form>
    </div>
  );
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** A submission from the last 24 hours is flagged "New" so an Admin can spot what arrived since they last looked. */
const isNew = (row) => {
  const at = row.hrProfile?.submittedAt ? new Date(row.hrProfile.submittedAt).getTime() : 0;
  return at > 0 && Date.now() - at < DAY_MS;
};

export const AdminQueue = () => {
  const { showToast } = useToast();
  const [rows, setRows] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reasons, setReasons] = useState({});
  const [chosenDept, setChosenDept] = useState({});
  const [deciding, setDeciding] = useState('');

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) { setLoading(true); setLoadError(''); }
    try {
      const [pending, depts] = await Promise.all([hrService.listPendingOnboarding(), hrService.listDepartments()]);
      if (pending.success) setRows(pending.data);
      else if (!silent) setLoadError(pending.message || 'The pending verification queue could not be loaded.');
      if (depts.success) setDepartments(depts.data);
    } catch (err) {
      if (!silent) setLoadError(getErrorMessage(err, 'The pending verification queue could not be loaded.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // A new submission arrives while this page is open: it appears at once, without a loading flash. The same
  // background refresh covers a phone that missed the live event, whenever the tab becomes visible again.
  const refreshQuietly = useCallback(() => { load({ silent: true }); }, [load]);
  useOnboardingChanges(refreshQuietly);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') refreshQuietly(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshQuietly]);

  const decide = async (row, decision) => {
    setDeciding(row._id);
    try {
      const res = await hrService.decideOnboarding(row._id, {
        decision,
        reason: reasons[row._id] || '',
        departmentId: chosenDept[row._id] || undefined
      });
      if (res.success) {
        showToast(res.message || 'Saved.', 'success');
        setRows((list) => list.filter((r) => r._id !== row._id));
        window.dispatchEvent(new Event(ONBOARDING_CHANGED));
      } else {
        showToast(res.message || 'Could not record the decision.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not record the decision.'), 'error');
    } finally {
      setDeciding('');
    }
  };

  if (loading) return <PageLoader label="Loading the pending verification queue…" />;
  if (loadError) {
    return (
      <div className="hr-soon" role="alert">
        <AlertCircle size={32} aria-hidden="true" />
        <h3>Could not load the pending verification queue</h3>
        <p>{loadError}</p>
        <button type="button" className="btn btn-outline" onClick={load}><RefreshCw size={14} /> Try again</button>
      </div>
    );
  }

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">HR Onboarding - pending verification</h2>
          <p className="page-subtitle">New employees who have submitted their details and documents, waiting for you to verify them.</p>
        </div>
        <div className="page-actions">
          <span className={`hr-status-chip ${rows.length ? 'is-pending' : 'is-verified'}`}>{rows.length} waiting</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => load({ silent: true })}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="hr-soon">
          <CheckCircle2 size={32} aria-hidden="true" />
          <h3>Nothing to verify right now</h3>
          <p>New submissions will show up here.</p>
        </div>
      ) : (
        <div className="hr-queue">
          {rows.map((row) => (
            <div className="hr-queue-row" key={row._id}>
              <div className="hr-queue-info">
                {row.hrProfile?.photoToken && (
                  <a className="hr-queue-photo" href={mediaUrl(row.hrProfile.photoToken)} target="_blank" rel="noreferrer" aria-label={`Photo of ${row.firstName} ${row.lastName}`}>
                    <img src={mediaUrl(row.hrProfile.photoToken, 'thumb')} alt={`${row.firstName} ${row.lastName}`} />
                  </a>
                )}
                <span className="hr-queue-name">
                  {row.firstName} {row.lastName} <span className="hr-queue-meta">({row.role})</span>
                  {isNew(row) && <span className="hr-new-chip">New</span>}
                </span>
                {row.hrProfile?.submittedAt && <span className="hr-queue-meta">Submitted {timeAgo(row.hrProfile.submittedAt)}</span>}
                <span className="hr-queue-meta">{row.email}</span>
                <span className="hr-queue-meta">Aadhar: {row.hrProfile?.aadharNumber} · PAN: {row.hrProfile?.panNumber}</span>
                <span className="hr-queue-meta">Mobile: {row.hrProfile?.mobile} · Parent's: {row.hrProfile?.parentsMobile} · Blood group: {row.hrProfile?.bloodGroup}</span>
                <span className="hr-queue-meta">{row.hrProfile?.currentAddress}</span>
                <div className="hr-queue-docs">
                  <a href={mediaUrl(row.hrProfile?.aadharDocToken)} target="_blank" rel="noreferrer">Aadhar photo</a>
                  <a href={mediaUrl(row.hrProfile?.panDocToken)} target="_blank" rel="noreferrer">PAN photo</a>
                  <a href={mediaUrl(row.hrProfile?.educationDocToken)} target="_blank" rel="noreferrer">Education copy</a>
                </div>
              </div>
              <div className="hr-queue-actions">
                <select
                  className="form-select"
                  aria-label={`Department for ${row.firstName} ${row.lastName}`}
                  value={chosenDept[row._id] || ''}
                  onChange={(e) => setChosenDept((m) => ({ ...m, [row._id]: e.target.value }))}
                >
                  <option value="">No department yet</option>
                  {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                </select>
                <button type="button" className="btn btn-primary btn-sm" disabled={deciding === row._id} onClick={() => decide(row, 'approved')}>
                  Approve
                </button>
                <input
                  className="form-input"
                  placeholder="Reason for rejecting (optional)"
                  aria-label={`Rejection reason for ${row.firstName} ${row.lastName}`}
                  value={reasons[row._id] || ''}
                  onChange={(e) => setReasons((m) => ({ ...m, [row._id]: e.target.value }))}
                />
                <button type="button" className="btn btn-outline btn-sm" disabled={deciding === row._id} onClick={() => decide(row, 'rejected')}>
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** The HR Management landing page. A new employee sees the onboarding form (and their verification status) until
 * verified, then their dashboard; an Admin goes straight to the team dashboard - they are never required to onboard
 * themselves (see the HR plan). The pending-verification queue (`AdminQueue`, above) lives at its own route,
 * /hr/onboarding, linked from the dashboard, rather than being what "Dashboard" shows an Admin. */
export const HrOnboardingPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  return isAdmin ? <HrDashboardPage me={user} /> : <EmployeeOnboarding />;
};

export default HrOnboardingPage;
