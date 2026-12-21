// How the app's live connection is made. Kept free of imports so a test (and the server's own tests) can use the very
// same settings.
//
// Transport order matters. The connection starts as ordinary HTTP long-polling - which every proxy, firewall and
// phone network lets through - and then upgrades itself to a WebSocket when the path allows it. Starting with
// "websocket" only looks faster: socket.io does NOT fall back to polling when that first attempt is refused, so behind a
// reverse proxy that does not forward WebSocket upgrades (nginx without the Upgrade/Connection headers) the connection
// never opened at all and no message ever arrived live.
export const socketOptions = (token) => ({
  auth: { token },
  autoConnect: true,
  transports: ['polling', 'websocket'],
  tryAllTransports: true,
  upgrade: true,
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000
});
