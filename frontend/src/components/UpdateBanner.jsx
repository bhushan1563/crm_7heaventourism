import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import './hr/hrShell.css';

// The id of the build this page is running (see vite.config.js); empty in tests / dev, where nothing is checked.
const CURRENT_BUILD = typeof __BUILD_ID__ !== 'undefined' ? String(__BUILD_ID__) : '';

/** A phone can keep an old copy of the app open for days (a tab that was never reloaded, a Home Screen app). When a new
 * version is deployed, this notices - on launch, whenever the app comes back to the front, and every few minutes - and
 * offers a one-tap reload, so nobody keeps running code that no longer matches the server. It never reloads by itself
 * (that could throw away a half-typed message). */
export const UpdateBanner = () => {
  const [stale, setStale] = useState(false);

  const check = useCallback(async () => {
    if (!CURRENT_BUILD) return;
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const { id } = await res.json();
      if (id && String(id) !== CURRENT_BUILD) setStale(true);
    } catch {
      // offline, or the dev server's HTML instead of JSON: nothing to report
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(check, 3000);
    const every = setInterval(check, 5 * 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(first); clearInterval(every); document.removeEventListener('visibilitychange', onVisible); };
  }, [check]);

  if (!stale) return null;
  return (
    <div className="hr-update-banner" role="status">
      <span>A new version of the app is available.</span>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}><RefreshCw size={14} /> Reload</button>
    </div>
  );
};

export default UpdateBanner;
