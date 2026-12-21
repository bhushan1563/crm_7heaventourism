import { API_ORIGIN } from './api';

// One socket per session, connected lazily the first time something needs it (the notification bell, the chat
// page). The socket.io-client library itself is dynamically imported so it never bloats the main bundle every
// page on every device pays for (it's only ~20 KB gzipped, but the WebView APK runs on low-end phones where that
// still matters) - it loads in the background the moment someone is actually signed in. Not available on a
// serverless deployment (no persistent connection there) - every caller here already treats "no live push yet"
// as normal (the bell still works by polling; see NotificationBell.jsx).
let socket = null;
let ioFactoryPromise = null;

const loadIOFactory = () => {
  ioFactoryPromise = ioFactoryPromise || import('socket.io-client').then((mod) => mod.io);
  return ioFactoryPromise;
};

/** Resolves to the connected socket for this token, or null (never rejects) when there is none to connect to. */
export const getSocket = async (token) => {
  if (!token) return null;
  if (socket && socket.auth?.token === token && socket.connected) return socket;
  if (socket) socket.disconnect();
  try {
    const io = await loadIOFactory();
    socket = io(API_ORIGIN || undefined, { auth: { token }, autoConnect: true, transports: ['websocket', 'polling'] });
    return socket;
  } catch {
    return null;
  }
};

export const disconnectSocket = () => {
  if (socket) socket.disconnect();
  socket = null;
};
