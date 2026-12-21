import { useCallback, useEffect, useRef, useState } from 'react';
import { getSocket, getSocketState } from '../services/socket';

const DOWN_AFTER_MS = 6000;

/** Is the live connection up? `down` turns true only after it has been unavailable for a few seconds (so a normal
 * reconnect never flashes a warning), together with the reason; `retry` reconnects right away. */
export const useLiveStatus = (token) => {
  const [state, setState] = useState({ down: false, error: '' });
  const downSince = useRef(0);

  useEffect(() => {
    const tick = () => {
      const s = getSocketState();
      if (s.connected) {
        downSince.current = 0;
        setState((prev) => (prev.down || prev.error ? { down: false, error: '' } : prev));
        return;
      }
      if (!downSince.current) downSince.current = Date.now();
      if (Date.now() - downSince.current >= DOWN_AFTER_MS) setState((prev) => (prev.down && prev.error === s.error ? prev : { down: true, error: s.error }));
    };
    tick();
    const timer = setInterval(tick, 2000);
    return () => clearInterval(timer);
  }, []);

  const retry = useCallback(() => {
    Promise.resolve(getSocket(token)).then((s) => { if (s && !s.connected) s.connect(); });
  }, [token]);

  return { ...state, retry };
};

export default useLiveStatus;
