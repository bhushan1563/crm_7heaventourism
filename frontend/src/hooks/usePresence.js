import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { getSocket } from '../services/socket';

/** Who else is currently connected (any open tab counts), as a Set of user ids - used to show the small green
 * online dot on avatars. Never available without a live socket (serverless deploys, a dropped connection): callers
 * just see an empty set then, the same "no realtime yet" fallback every other socket consumer already treats as normal. */
export const usePresence = () => {
  const { token } = useAuth();
  const [online, setOnline] = useState(() => new Set());

  useEffect(() => {
    let active = true;
    let socket = null;
    const onSnapshot = ({ userIds }) => active && setOnline(new Set(userIds));
    const onOnline = ({ userId }) => active && setOnline((set) => new Set(set).add(userId));
    const onOffline = ({ userId }) => {
      if (!active) return;
      setOnline((set) => {
        if (!set.has(userId)) return set;
        const next = new Set(set);
        next.delete(userId);
        return next;
      });
    };
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('presence:snapshot', onSnapshot);
      socket.on('presence:online', onOnline);
      socket.on('presence:offline', onOffline);
    });
    return () => {
      active = false;
      socket?.off('presence:snapshot', onSnapshot);
      socket?.off('presence:online', onOnline);
      socket?.off('presence:offline', onOffline);
    };
  }, [token]);

  return online;
};

export default usePresence;
