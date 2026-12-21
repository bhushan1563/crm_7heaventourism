// "Tell me when a colleague I chat with comes online" - a per-device choice (on by default), kept in this browser.
const KEY = 'hr:presence-alerts';
export const presenceAlertsEnabled = () => {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
};
export const setPresenceAlerts = (on) => {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode: the choice just will not stick */ }
};
