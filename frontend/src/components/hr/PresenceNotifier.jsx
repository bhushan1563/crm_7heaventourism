import { useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getSocket } from '../../services/socket';
import { showSystemNotification } from '../../services/webPush';
import { presenceAlertsEnabled } from '../../utils/presenceAlerts';

const REPEAT_MS = 10 * 60 * 1000; // the same person coming online again within 10 minutes is not announced twice

/** Tells the person when someone they chat with comes online: a small toast while the app is in front, and a system
 * notification when it is in the background (needs notification permission). Only people from the person's own
 * conversations are announced, never from muted ones, never themselves, and it can be switched off in the bell's
 * notification settings. Renders nothing. */
export const PresenceNotifier = () => {
  const { token, user } = useAuth();
  const { showToast } = useToast();
  const people = useRef(new Map()); // user id -> display name
  const lastShown = useRef(new Map());

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await hrService.listThreads();
        if (!active || !res?.success) return;
        const next = new Map();
        for (const thread of res.data) {
          if (thread.muted) continue;
          for (const p of thread.participants || []) {
            if (String(p._id) !== String(user?._id)) next.set(String(p._id), `${p.firstName || ''} ${p.lastName || ''}`.trim() || 'A colleague');
          }
        }
        people.current = next;
      } catch { /* announcements just stay off until the list can be read */ }
    };
    load();
    const refresh = setInterval(load, 10 * 60 * 1000);
    return () => { active = false; clearInterval(refresh); };
  }, [user?._id]);

  useEffect(() => {
    let active = true;
    let socket = null;
    const onOnline = ({ userId }) => {
      if (!presenceAlertsEnabled()) return;
      const name = people.current.get(String(userId));
      if (!name) return;
      const now = Date.now();
      if (now - (lastShown.current.get(String(userId)) || 0) < REPEAT_MS) return;
      lastShown.current.set(String(userId), now);
      if (document.visibilityState === 'visible') showToast(`${name} is online`, 'info');
      else showSystemNotification({ title: `${name} is online`, body: 'Open the chat to say hello.', link: '/hr/chat', tag: `online-${userId}` });
    };
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('presence:online', onOnline);
    });
    return () => { active = false; socket?.off('presence:online', onOnline); };
  }, [token, showToast]);

  return null;
};

export default PresenceNotifier;
