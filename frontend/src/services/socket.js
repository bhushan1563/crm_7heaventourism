import { API_ORIGIN } from './api';
import { socketOptions } from './socketOptions';

// One socket per session, connected lazily the first time something needs it (the notification bell, the chat
// page, the sidebar badge...). The socket.io-client library itself is dynamically imported so it never bloats the
// main bundle every page on every device pays for (it's only ~20 KB gzipped, but the WebView APK runs on low-end
// phones where that still matters). Not available on a serverless deployment (no persistent connection there) -
// every caller here already treats "no live push yet" as normal (the bell still works by polling).
//
// Several components ask for the socket at the same moment when a page opens. They must all get the SAME socket:
// handing each one a fresh connection (and closing the previous, still-connecting one) left every component but
// the last listening on a dead socket, so nothing arrived live.
let socket = null;
let socketToken = '';
let ioFactoryPromise = null;
let lastError = '';
let warned = false;

const loadIOFactory = () => {
  ioFactoryPromise = ioFactoryPromise || import('socket.io-client').then((mod) => mod.io);
  return ioFactoryPromise;
};

/** Resolves to the shared socket for this token, or null (never rejects) when there is none to connect to.
 * socket.io reconnects by itself after a drop, so an existing socket is reused whether or not it is connected right now. */
export const getSocket = async (token) => {
  if (!token) return null;
  if (socket && socketToken === token) return socket;
  if (socket) { socket.disconnect(); socket = null; }
  socketToken = token;
  try {
    const io = await loadIOFactory();
    // Another caller may have created it while the library was loading.
    if (socket && socketToken === token) return socket;
    socket = io(API_ORIGIN || undefined, socketOptions(token));
    lastError = '';
    // Diagnostics only (never the token or any message): why the live connection is not up, in the browser console.
    socket.on('connect_error', (err) => {
      lastError = err?.message || 'connection error';
      if (!warned) { warned = true; console.warn(`[7Heaven] Live updates could not connect: ${lastError}`); }
    });
    socket.on('connect', () => { lastError = ''; warned = false; });
    return socket;
  } catch {
    socketToken = '';
    return null;
  }
};

/** For the notification settings panel: is the live connection up, how, and the last reason it was not. */
export const getSocketState = () => ({
  connected: Boolean(socket?.connected),
  transport: socket?.connected ? socket.io?.engine?.transport?.name || '' : '',
  error: lastError
});

export const disconnectSocket = () => {
  if (socket) socket.disconnect();
  socket = null;
  socketToken = '';
};
