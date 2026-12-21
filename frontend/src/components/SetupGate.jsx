import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, Download, MapPin, ShieldAlert, Smartphone } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { API_ORIGIN } from '../services/api';
import { enableBrowserPush, getPushState, refreshBrowserPush } from '../services/webPush';
import { askForLocation, getLocationState } from '../utils/devicePermissions';
import { getInstallEvent, isAndroid, isInstalledApp, isIos, isMobileDevice, onInstallEvent, promptInstall } from '../utils/installPrompt';

const DONE_KEY = 'setup-gate-done';
const sessionDone = () => { try { return sessionStorage.getItem(DONE_KEY) === '1'; } catch { return false; } };

const Chip = ({ tone, children }) => <span className={`setup-chip is-${tone}`}>{children}</span>;

/**
 * The first screen on a phone or tablet (every time the app is opened, until it is sorted): install the app, then allow the two
 * permissions it works best with - notifications (message popups, even when the app is closed) and location (attendance).
 * The browser only shows a permission prompt in answer to a button press, so each has its own button here. A permission still
 * to be answered keeps the screen up with no "Continue" button; one that was refused (or cannot be given on this device) does
 * not block anyone - it shows how to change it and reveals "Continue" - and the screen is shown again next time the app is opened.
 */
export const SetupGate = () => {
  const { isAuthenticated } = useAuth();
  const [done, setDone] = useState(sessionDone);
  const [state, setState] = useState(null); // { push, loc }
  const [installEvent, setInstallEvent] = useState(getInstallEvent());
  const [busy, setBusy] = useState('');
  const mobile = isMobileDevice();
  const active = isAuthenticated && mobile && !done;

  const refresh = useCallback(async () => {
    const [push, loc] = await Promise.all([getPushState(), getLocationState()]);
    if (push.state === 'inactive') refreshBrowserPush().then(() => getPushState().then((p) => setState((s) => ({ ...s, push: p.state })))); // allowed, but the device subscription was lost: restore it quietly
    setState({ push: push.state === 'inactive' ? 'on' : push.state, loc });
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); }; // back from the phone's settings
    document.addEventListener('visibilitychange', onVisible);
    const off = onInstallEvent(setInstallEvent);
    return () => { document.removeEventListener('visibilitychange', onVisible); off(); };
  }, [active, refresh]);

  if (!active || !state) return null;

  const notifAsk = state.push === 'off';
  const locAsk = state.loc === 'default';
  const showLoc = state.loc !== 'off' && state.loc !== 'unsupported';
  const needsAttention = notifAsk || state.push === 'blocked' || state.push === 'install' || (showLoc && (locAsk || state.loc === 'denied'));
  if (!needsAttention) return null;

  const allowNotifications = async () => { setBusy('push'); await enableBrowserPush(); await refresh(); setBusy(''); };
  const allowLocation = async () => { setBusy('loc'); await askForLocation(); await refresh(); setBusy(''); };
  const install = async () => { setBusy('install'); await promptInstall(); setBusy(''); };
  const finish = () => { try { sessionStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ } setDone(true); };

  const installed = isInstalledApp();
  const canContinue = !notifAsk && !(showLoc && locAsk);

  return (
    <div className="setup-gate" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="setup-card">
        <img className="setup-logo" src="/icon-v2-192.png" alt="" />
        <h1 id="setup-title">Set up 7Heaven on your phone</h1>
        <p className="setup-lead">Two quick permissions, so you never miss a message and your attendance is recorded. You can change them any time in your phone's browser settings.</p>

        {!installed && (
          <section className="setup-step" aria-label="Install the app">
            <div className="setup-step-head"><Smartphone size={20} aria-hidden="true" /><strong>Install the app</strong><Chip tone="info">Recommended</Chip></div>
            {isIos() ? (
              <p>Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>, and open 7Heaven from your Home Screen. (iPhone only shows notifications for the installed app.)</p>
            ) : installEvent ? (
              <>
                <p>Add 7Heaven to your home screen: it opens like an app, full screen, and works with notifications.</p>
                <button type="button" className="btn btn-primary" onClick={install} disabled={busy === 'install'}><Download size={16} /> Install app</button>
              </>
            ) : (
              <p>Open your browser menu (⋮) and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
            )}
            {isAndroid() && <a className="setup-link" href={`${API_ORIGIN}/static/7heaven.apk`}>Prefer the Android app file (APK)?</a>}
          </section>
        )}

        <section className="setup-step" aria-label="Notifications">
          <div className="setup-step-head"><Bell size={20} aria-hidden="true" /><strong>Notifications</strong>
            {state.push === 'on' ? <Chip tone="ok"><CheckCircle2 size={13} /> Allowed</Chip> : state.push === 'blocked' ? <Chip tone="bad">Blocked</Chip> : <Chip tone="need">Needed</Chip>}
          </div>
          {state.push === 'on' && <p>You will get a popup for new messages and updates, even when the app is closed.</p>}
          {notifAsk && (<><p>Get a popup the moment someone messages you, even when the app is closed.</p><button type="button" className="btn btn-primary" onClick={allowNotifications} disabled={busy === 'push'}>Allow notifications</button></>)}
          {state.push === 'blocked' && <p>Notifications are blocked. Open your browser's <strong>Site settings</strong> (tap the lock icon by the address), set Notifications to <strong>Allow</strong>, then come back here.</p>}
          {state.push === 'install' && <p>On iPhone, notifications work once the app is on your Home Screen. Use the install step above, then open the app from there.</p>}
        </section>

        {showLoc && (
          <section className="setup-step" aria-label="Location">
            <div className="setup-step-head"><MapPin size={20} aria-hidden="true" /><strong>Location</strong>
              {state.loc === 'granted' ? <Chip tone="ok"><CheckCircle2 size={13} /> Allowed</Chip> : state.loc === 'denied' ? <Chip tone="bad">Blocked</Chip> : <Chip tone="need">Needed</Chip>}
            </div>
            {state.loc === 'granted' && <p>Your check-in and check-out will record where you were.</p>}
            {locAsk && (<><p>Used only for attendance: where you check in and out, and when you sign in.</p><button type="button" className="btn btn-primary" onClick={allowLocation} disabled={busy === 'loc'}>Allow location</button></>)}
            {state.loc === 'denied' && <p>Location is blocked. Open your browser's <strong>Site settings</strong>, set Location to <strong>Allow</strong>, then come back here.</p>}
          </section>
        )}

        {canContinue && (
          <>
            <button type="button" className="btn btn-primary setup-continue" onClick={finish} disabled={Boolean(busy)}>
              Continue
            </button>
            {(state.push === 'blocked' || state.push === 'install' || state.loc === 'denied') && (
              <p className="setup-foot"><ShieldAlert size={13} aria-hidden="true" /> We will ask again next time you open the app, until these are allowed.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default SetupGate;
