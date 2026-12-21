import React, { useCallback, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, ShieldAlert } from 'lucide-react';
import notificationService from '../../services/notificationService';
import { getPushState, enableBrowserPush, disableBrowserPush } from '../../services/webPush';
import { getSocketState } from '../../services/socket';
import { presenceAlertsEnabled, setPresenceAlerts } from '../../utils/presenceAlerts';
import './hrShell.css';

const IOS_STEPS = [
  'Open this website in Safari.',
  'Tap the Share button, then "Add to Home Screen".',
  'Open the app from your Home Screen (not from Safari).',
  'Come back to this panel and tap "Turn on notifications".'
];

/** The person's own notification settings: whether this device gets system notifications (with the right guidance
 * for every state), a test button, and the choice to hide message text on lock screens. Permission is requested only
 * from the button, never automatically. */
export const NotificationSettings = () => {
  const [push, setPush] = useState(null); // { state, ... } from getPushState
  const [prefs, setPrefs] = useState({ pushAvailable: true, hidePreview: false, devices: 0 });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [live, setLive] = useState(getSocketState());
  const [onlineAlerts, setOnlineAlerts] = useState(presenceAlertsEnabled());
  useEffect(() => {
    const timer = setInterval(() => setLive(getSocketState()), 1500);
    return () => clearInterval(timer);
  }, []);

  const refresh = useCallback(async () => {
    setPush(await getPushState());
    try {
      const res = await notificationService.getPrefs();
      if (res.success) setPrefs(res.data);
    } catch { /* settings still work without the server copy */ }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const turnOn = async () => {
    setBusy(true);
    setNote('');
    const ok = await enableBrowserPush();
    setNote(ok ? 'Notifications are on for this device.' : 'Notifications were not allowed. You can change this in your browser settings.');
    await refresh();
    setBusy(false);
  };
  const turnOff = async () => {
    setBusy(true);
    await disableBrowserPush();
    setNote('Notifications are off for this device. (The browser permission stays as you set it.)');
    await refresh();
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    try {
      const res = await notificationService.testPush();
      setNote(res.message || (res.success ? 'Test sent.' : 'The test could not be sent.'));
    } catch {
      setNote('The test could not be sent. Check your connection and try again.');
    }
    setBusy(false);
  };
  const toggleHide = async (hidePreview) => {
    setPrefs((p) => ({ ...p, hidePreview }));
    try { await notificationService.updatePrefs({ hidePreview }); } catch { setPrefs((p) => ({ ...p, hidePreview: !hidePreview })); }
  };

  if (!push) return <div className="hr-notif-settings"><p>Checking this device…</p></div>;

  const labels = {
    on: ['Notifications are on', 'is-on'],
    off: ['Notifications are off', ''],
    inactive: ['Needs turning on again (the device subscription expired)', 'is-bad'],
    blocked: ['Blocked in your browser', 'is-bad'],
    install: ['Install the app first (iPhone / iPad)', ''],
    unsupported: ['This browser cannot show notifications', 'is-bad']
  };
  const [label, tone] = labels[push.state] || labels.off;

  return (
    <div className="hr-notif-settings" aria-label="Notification settings">
      <span className={`hr-notif-state ${live.connected ? 'is-on' : 'is-bad'}`} data-testid="live-status">
        Live updates: {live.connected ? `connected${live.transport ? ` (${live.transport})` : ''}` : live.error ? `not connected - ${live.error}` : 'connecting…'}
      </span>
      <span className={`hr-notif-state ${tone}`}>{push.state === 'on' ? <CheckCircle2 size={15} /> : push.state === 'blocked' || push.state === 'unsupported' ? <ShieldAlert size={15} /> : <BellRing size={15} />} {label}</span>

      {push.state === 'install' && (
        <>
          <p>iPhone and iPad only send notifications to a website added to the Home Screen (iOS / iPadOS 16.4 or newer). A normal Safari tab cannot receive them.</p>
          <ol style={{ margin: 0, paddingLeft: 18 }}>{IOS_STEPS.map((s) => <li key={s}>{s}</li>)}</ol>
        </>
      )}
      {push.state === 'blocked' && (
        <p>Notifications are blocked for this site. Open your browser's site settings (the lock icon beside the address, or Settings → Site settings → Notifications), set this site to Allow, then reload.</p>
      )}
      {push.state === 'unsupported' && <p>Try a current version of Chrome, Edge, Firefox or Safari. Messages still appear in the app while it is open.</p>}
      {(push.state === 'off' || push.state === 'inactive') && (
        <p>Get a notification for new messages and updates even when this tab is in the background{push.pushCapable ? ' or closed' : ''}.</p>
      )}
      {push.state === 'on' && /android/i.test(navigator.userAgent) && (
        <p>Not getting alerts when the app is closed? Set battery use for Chrome (or 7Heaven) to <strong>Unrestricted</strong> in your phone's settings, and do not "force stop" it. Some phones (Xiaomi, Oppo, Vivo, Realme) stop background apps unless you allow this.</p>
      )}
      {!prefs.pushAvailable && push.state !== 'install' && push.state !== 'unsupported' && (
        <p>Background alerts when the app is closed are not switched on at the server yet; alerts while the app is open still work.</p>
      )}

      <div className="hr-notif-row">
        {(push.state === 'off' || push.state === 'inactive') && <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={turnOn}>Turn on notifications</button>}
        {push.state === 'on' && push.pushCapable && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={test}>Send test notification</button>}
        {push.state === 'on' && push.pushCapable && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={turnOff}>Turn off on this device</button>}
      </div>

      <label className="hr-notif-check">
        <input type="checkbox" aria-label="Hide who wrote and the message text" checked={prefs.hidePreview} onChange={(e) => toggleHide(e.target.checked)} />
        <span>Hide who wrote and the message text in system notifications (lock screen)</span>
      </label>

      <label className="hr-notif-check">
        <input type="checkbox" checked={onlineAlerts} onChange={(e) => { setOnlineAlerts(e.target.checked); setPresenceAlerts(e.target.checked); }} aria-label="Tell me when a colleague comes online" />
        <span>Tell me when a colleague I chat with comes online</span>
      </label>

      {note && <p role="status">{note}</p>}
    </div>
  );
};

export default NotificationSettings;
