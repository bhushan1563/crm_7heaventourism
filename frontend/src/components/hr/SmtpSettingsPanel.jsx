import React, { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, Mail, Save, XCircle } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import './hrShell.css';

const PROVIDERS = {
  gmail: { label: 'Gmail', host: 'smtp.gmail.com', port: 587, secure: false, passwordLabel: 'App password', hint: 'Not your normal Gmail password: a 16-letter App password. Google account → Security → 2-Step Verification → App passwords.' },
  outlook: { label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: false, passwordLabel: 'Password', hint: 'Your Microsoft 365 mailbox password (or an app password if your organisation requires one).' },
  other: { label: 'Other', host: '', port: 587, secure: false, passwordLabel: 'Password', hint: 'Ask your email provider for the SMTP host, port and password.' }
};
const providerOf = (host) => (host === PROVIDERS.gmail.host ? 'gmail' : host === PROVIDERS.outlook.host ? 'outlook' : 'other');

/** The email account the app sends from, kept as its own small card: pick a provider, type the address and password,
 * press one button. It saves first and then sends the test, so "Send test email" can never use stale settings. */
export const SmtpSettingsPanel = () => {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [smtp, setSmtp] = useState(null);
  const [provider, setProvider] = useState('gmail');
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(''); // '' | 'save' | 'test'
  const [result, setResult] = useState(null); // { ok, text }
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showLog, setShowLog] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await hrService.getHrSettings();
        if (!alive) return;
        if (res.success) {
          setSmtp({ ...res.data.smtp, pass: '' });
          setProvider(res.data.smtp.host ? providerOf(res.data.smtp.host) : 'gmail');
          setLog(res.data.smtpTestLog || []);
          if (!res.data.smtp.host) setSmtp((s) => ({ ...s, host: PROVIDERS.gmail.host, port: 587, secure: false }));
        }
      } catch { /* the main settings form already shows the load error */ } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  if (loading || !smtp) return null;

  const set = (patch) => { setSmtp((s) => ({ ...s, ...patch })); setResult(null); };
  const pick = (key) => {
    const p = PROVIDERS[key];
    setProvider(key);
    setResult(null);
    setSmtp((s) => ({ ...s, host: key === 'other' && providerOf(s.host) === 'other' ? s.host : p.host, port: p.port, secure: p.secure }));
    if (key === 'other') setShowAdvanced(true);
  };

  const readyToSend = Boolean(smtp.host.trim() && smtp.user.trim() && (smtp.pass || smtp.hasPassword));
  const lastOk = log[0]?.success;
  const status = !smtp.host || !smtp.user || !smtp.hasPassword ? ['pending', 'Not set up yet'] : log.length === 0 ? ['pending', 'Saved, not tested'] : lastOk ? ['verified', 'Working'] : ['pending', 'Last test failed'];

  const persist = async () => {
    const payload = { host: smtp.host.trim(), port: Number(smtp.port) || 587, secure: Boolean(smtp.secure), user: smtp.user.trim(), fromAddress: (smtp.fromAddress || smtp.user).trim(), fromName: smtp.fromName.trim() };
    if (smtp.pass) payload.pass = smtp.pass;
    const res = await hrService.updateHrSettings({ smtp: payload });
    if (!res.success) throw new Error(res.message || 'Could not save the email settings.');
    setSmtp({ ...res.data.smtp, pass: '' });
    return res;
  };

  const save = async () => {
    setBusy('save');
    setResult(null);
    try {
      await persist();
      setResult({ ok: true, text: 'Saved. Press "Save & send test email" to check it works.' });
      showToast('Email settings saved.', 'success');
    } catch (err) {
      setResult({ ok: false, text: getErrorMessage(err, 'Could not save the email settings.') });
    } finally {
      setBusy('');
    }
  };

  const saveAndTest = async () => {
    setBusy('test');
    setResult(null);
    try {
      await persist();
      const res = await hrService.sendTestEmail();
      if (res.data?.smtpTestLog) setLog(res.data.smtpTestLog);
      setResult({ ok: Boolean(res.success), text: res.message || (res.success ? 'Test email sent.' : 'The test email could not be sent.') });
      if (res.success) setShowLog(true);
    } catch (err) {
      setResult({ ok: false, text: getErrorMessage(err, 'Could not send the test email.') });
    } finally {
      setBusy('');
    }
  };

  const p = PROVIDERS[provider];

  return (
    <section className="glass-panel edit-section hr-smtp-card" aria-labelledby="smtp-title">
      <div className="edit-section-head">
        <h3 id="smtp-title"><Mail size={15} /> Email (SMTP)</h3>
        <span className={`hr-status-chip is-${status[0]}`}>{status[1]}</span>
      </div>
      <p className="hr-queue-meta">The email account the app sends from (payslips, approvals, reminders). Pick your provider, fill in two boxes and press one button.</p>

      <div className="hr-smtp-providers" role="radiogroup" aria-label="Email provider">
        {Object.entries(PROVIDERS).map(([key, v]) => (
          <button key={key} type="button" role="radio" aria-checked={provider === key} className={`hr-smtp-provider${provider === key ? ' is-active' : ''}`} onClick={() => pick(key)}>{v.label}</button>
        ))}
      </div>

      <div className="hr-onboard-grid">
        <div className="form-group">
          <label className="form-label" htmlFor="smtp-user">Email address</label>
          <input id="smtp-user" type="email" autoComplete="off" className="form-input" placeholder="you@company.com" value={smtp.user} onChange={(e) => set({ user: e.target.value })} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="smtp-pass">{p.passwordLabel}</label>
          <input id="smtp-pass" type="password" autoComplete="new-password" className="form-input" placeholder={smtp.hasPassword ? '•••••••• saved - leave blank to keep it' : p.passwordLabel} value={smtp.pass} onChange={(e) => set({ pass: e.target.value })} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="smtp-from-name">Sender name</label>
          <input id="smtp-from-name" className="form-input" value={smtp.fromName} onChange={(e) => set({ fromName: e.target.value })} />
        </div>
      </div>
      <p className="hr-queue-meta">{p.hint}</p>

      <button type="button" className="hr-smtp-adv-toggle" aria-expanded={showAdvanced} onClick={() => setShowAdvanced((v) => !v)}>
        <ChevronDown size={14} style={{ transform: showAdvanced ? 'rotate(180deg)' : 'none' }} /> Server details
      </button>
      {showAdvanced && (
        <div className="hr-onboard-grid">
          <div className="form-group">
            <label className="form-label" htmlFor="smtp-host">Host</label>
            <input id="smtp-host" className="form-input" value={smtp.host} onChange={(e) => { set({ host: e.target.value }); setProvider(providerOf(e.target.value.trim())); }} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="smtp-port">Port</label>
            <input id="smtp-port" type="number" className="form-input" value={smtp.port} onChange={(e) => set({ port: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="smtp-from-address">From address</label>
            <input id="smtp-from-address" type="email" className="form-input" placeholder="Same as the email address above" value={smtp.fromAddress} onChange={(e) => set({ fromAddress: e.target.value })} />
          </div>
          <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={Boolean(smtp.secure)} onChange={(e) => set({ secure: e.target.checked })} /> Use TLS (secure) - for port 465 only
          </label>
        </div>
      )}

      {result && (
        <div className={`hr-smtp-result ${result.ok ? 'is-ok' : 'is-fail'}`} role="status">
          {result.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
          <span>{result.text}</span>
        </div>
      )}

      <div className="page-actions">
        <button type="button" className="btn btn-primary" disabled={Boolean(busy) || !readyToSend} onClick={saveAndTest}>
          <Mail size={15} /> {busy === 'test' ? 'Sending…' : 'Save & send test email'}
        </button>
        <button type="button" className="btn btn-outline" disabled={Boolean(busy)} onClick={save}>
          <Save size={15} /> {busy === 'save' ? 'Saving…' : 'Save only'}
        </button>
      </div>
      {!readyToSend && <p className="hr-queue-meta">Fill in the email address and password to send a test.</p>}

      {log.length > 0 && (
        <div className="hr-smtp-log">
          <button type="button" className="hr-smtp-adv-toggle" aria-expanded={showLog} onClick={() => setShowLog((v) => !v)}>
            <ChevronDown size={14} style={{ transform: showLog ? 'rotate(180deg)' : 'none' }} /> Recent test emails ({log.length})
          </button>
          {showLog && (
            <ul>
              {log.map((entry, i) => (
                <li key={i} className={entry.success ? 'is-ok' : 'is-fail'}>
                  {entry.success ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                  <span>{new Date(entry.at).toLocaleString()} - {entry.to || 'unknown recipient'} - {entry.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};

export default SmtpSettingsPanel;
