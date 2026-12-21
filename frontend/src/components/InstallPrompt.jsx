import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { API_ORIGIN } from '../services/api';
import { getInstallEvent, isAndroid, isInstalledApp, isIos, isMobileDevice, onInstallEvent, promptInstall } from '../utils/installPrompt';

const FIRST_MS = 3000; // a moment after the app opens in a phone's browser
const SECOND_MS = 10000; // and once more, 10 seconds after "Not now"
const SHOWN_KEY = 'install-sheet-shown';

const shownCount = () => { try { return Number(sessionStorage.getItem(SHOWN_KEY)) || 0; } catch { return 0; } };
const bump = () => { try { sessionStorage.setItem(SHOWN_KEY, String(shownCount() + 1)); } catch { /* ignore */ } };

/**
 * "Install the app", offered to people using the website in a phone's browser: a sheet slides up 3 seconds after the app opens,
 * and - if they choose "Not now" - once more 10 seconds later, then leaves them alone until the next time the app is opened.
 * Android Chrome gets the real Install button (or the Android app file when the browser will not offer one); iPhone gets the
 * Add to Home Screen steps. Never shown in the installed app, on a laptop, or on top of the setup screen / an open chat.
 */
export const InstallPrompt = () => {
  const [open, setOpen] = useState(false);
  const [installEvent, setInstallEvent] = useState(getInstallEvent());
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);
  const eligible = isMobileDevice() && !isInstalledApp();

  const schedule = useCallback((ms) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(function show() {
      // Not while the setup screen or a full-screen conversation is up (typing a message): try again in a few seconds.
      if (document.querySelector('.setup-gate') || document.documentElement.classList.contains('hr-chat-fullscreen')) {
        timer.current = setTimeout(show, 3000);
        return;
      }
      bump();
      setOpen(true);
    }, ms);
  }, []);

  useEffect(() => {
    if (!eligible || shownCount() >= 2) return undefined;
    const off = onInstallEvent(setInstallEvent);
    schedule(shownCount() === 0 ? FIRST_MS : SECOND_MS);
    const onInstalled = () => { clearTimeout(timer.current); setOpen(false); };
    window.addEventListener('appinstalled', onInstalled);
    return () => { clearTimeout(timer.current); off(); window.removeEventListener('appinstalled', onInstalled); };
  }, [eligible, schedule]);

  const notNow = () => {
    setOpen(false);
    if (shownCount() < 2) schedule(SECOND_MS); // the second (and last) time this visit
  };
  const install = async () => {
    setBusy(true);
    const accepted = await promptInstall();
    setBusy(false);
    if (accepted) { setOpen(false); clearTimeout(timer.current); }
  };

  if (!open) return null;
  const ios = isIos();
  return (
    <div className="install-sheet" role="dialog" aria-label="Install the app">
      <button type="button" className="install-sheet-close" onClick={notNow} aria-label="Not now"><X size={16} /></button>
      <div className="install-sheet-head">
        <img src="/icon-v2-192.png" alt="" width="44" height="44" />
        <div>
          <strong>Install 7Heaven</strong>
          <span>Opens like an app, full screen - and gives you message notifications.</span>
        </div>
      </div>
      {ios ? (
        <p className="install-sheet-text"><Share size={14} aria-hidden="true" /> Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>
      ) : installEvent ? (
        <button type="button" className="btn btn-primary install-sheet-btn" onClick={install} disabled={busy}><Download size={16} /> Install the app</button>
      ) : isAndroid() ? (
        <>
          <p className="install-sheet-text">Open your browser menu (⋮) and choose <strong>Install app</strong>, or get the app file:</p>
          <a className="btn btn-primary install-sheet-btn" href={`${API_ORIGIN}/static/7heaven.apk`}><Download size={16} /> Download the Android app</a>
        </>
      ) : (
        <p className="install-sheet-text">Open your browser menu and choose <strong>Add to Home screen</strong>.</p>
      )}
      <button type="button" className="install-sheet-later" onClick={notNow}>Not now</button>
    </div>
  );
};

export default InstallPrompt;
