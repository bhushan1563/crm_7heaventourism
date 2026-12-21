import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import hrService from '../services/hrService';
import { getSocket } from '../services/socket';

/** Fired by the verification queue after an Admin approves/rejects someone, so the sidebar badge drops at once. */
export const ONBOARDING_CHANGED = 'hr:onboarding-changed';

/** Whether a live notification is about someone's onboarding (a new submission, or a decision on one). */
export const isOnboardingNotification = (n) => typeof n?.type === 'string' && n.type.startsWith('onboarding_');

/** Calls `onChange` whenever the pending-verification list may have changed: a live onboarding notification
 * arrives over the socket, or the queue itself reports a decision. Does nothing when `enabled` is false. */
export const useOnboardingChanges = (onChange, enabled = true) => {
  const { token } = useAuth();
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    let socket = null;
    const onNotification = (n) => { if (isOnboardingNotification(n)) onChange(); };
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('notification', onNotification);
    });
    window.addEventListener(ONBOARDING_CHANGED, onChange);
    return () => {
      active = false;
      socket?.off('notification', onNotification);
      window.removeEventListener(ONBOARDING_CHANGED, onChange);
    };
  }, [token, onChange, enabled]);
};

/** How many people are waiting for an Admin to verify their HR onboarding (0 for everyone who is not an Admin).
 * Refreshes live, when the tab regains focus, and every minute as a fallback where no socket is available. */
export const usePendingOnboardingCount = (enabled) => {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await hrService.listPendingOnboarding();
      if (res?.success && Array.isArray(res.data)) setCount(res.data.length);
    } catch {
      // a stale badge is not worth an error
    }
  }, [enabled]);

  useEffect(() => { refresh(); }, [refresh]);
  useOnboardingChanges(refresh, enabled);
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(refresh, 60000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [enabled, refresh]);

  return count;
};
