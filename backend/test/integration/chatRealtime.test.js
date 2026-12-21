import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// A message sent over HTTP must reach the other person's open browser within moments, over a real socket.io
// connection - and the bell notification that goes with it must arrive live too.

let app;
let asha;
let raj;
const sockets = [];

const connect = async (token) => {
  const { io } = await import('socket.io-client');
  const socket = io(app.base, { auth: { token }, transports: ['websocket', 'polling'], reconnection: false });
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  return socket;
};
const waitFor = (socket, event, ms = 10000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no "${event}" within ${ms}ms`)), ms);
    socket.once(event, (payload) => { clearTimeout(timer); resolve(payload); });
  });

before(async () => {
  app = await startDbApp();
  const { initIO } = await import('../../src/realtime/io.js');
  initIO(app.server);
  asha = await app.makeUser('Sales', { hrStatus: 'verified' });
  raj = await app.makeUser('Ops', { hrStatus: 'verified' });
});
after(async () => {
  sockets.forEach((s) => s.close());
  const { getIO } = await import('../../src/realtime/io.js');
  await new Promise((resolve) => (getIO() ? getIO().close(() => resolve()) : resolve())); // also closes the http server
  await app.close();
});

test('a sent message reaches the other person at once, with its bell notification, and reading it clears the bell', async () => {
  const rajSocket = await connect(raj.token);
  const created = (await app.call('/api/hr/chat/threads', { method: 'POST', token: asha.token, json: { participantIds: [String(raj.user._id)] } })).body;
  const threadId = created.data._id;

  const gotMessage = waitFor(rajSocket, 'chat:message');
  const gotNotification = waitFor(rajSocket, 'notification');
  const started = Date.now();
  await app.call(`/api/hr/chat/threads/${threadId}/messages`, { method: 'POST', token: asha.token, json: { text: 'live!' } });

  const message = await gotMessage;
  assert.equal(message.text, 'live!');
  assert.equal(String(message.thread), String(threadId));
  assert.ok(Date.now() - started < 8000, 'delivered promptly');

  const note = await gotNotification;
  assert.equal(note.type, 'chat_message');
  assert.equal(note.link, `/hr/chat/${threadId}`);

  const gotRemoved = waitFor(rajSocket, 'notification:removed');
  await app.call(`/api/hr/chat/threads/${threadId}/read`, { method: 'PATCH', token: raj.token });
  assert.equal((await gotRemoved).link, `/hr/chat/${threadId}`);
});

test('an onboarding submission reaches an Admin live', async () => {
  const admin = await app.makeUser('Admin');
  const adminSocket = await connect(admin.token);
  const { default: UserModel } = await import('../../src/models/User.js');
  assert.ok(await UserModel.findById(admin.user._id));
  const got = waitFor(adminSocket, 'notification');
  const { notifyUser } = await import('../../src/utils/notify.js');
  await notifyUser(admin.user._id, { type: 'onboarding_submitted', title: 'New HR onboarding to verify', link: '/hr/onboarding' });
  assert.equal((await got).type, 'onboarding_submitted');
});

test('typing hints reach only the other members; read receipts arrive live; an outsider cannot spy on or fake a conversation', async () => {
  const lena = await app.makeUser('Sales', { hrStatus: 'verified' });
  const outsider = await app.makeUser('Ops', { hrStatus: 'verified' });
  const lenaSocket = await connect(lena.token);
  const outsiderSocket = await connect(outsider.token);
  const ashaSocket = await connect(asha.token);

  const created = (await app.call('/api/hr/chat/threads', { method: 'POST', token: asha.token, json: { participantIds: [String(lena.user._id)] } })).body;
  const threadId = created.data._id;

  let outsiderHeard = false;
  outsiderSocket.on('chat:typing', () => { outsiderHeard = true; });
  const lenaHears = waitFor(lenaSocket, 'chat:typing');
  ashaSocket.emit('chat:typing', { thread: threadId, typing: true });
  const typing = await lenaHears;
  assert.equal(typing.userId, String(asha.user._id));
  assert.equal(typing.typing, true);

  // someone who is not in the conversation cannot make people see "typing…"
  let lenaHeardFake = false;
  lenaSocket.on('chat:typing', (e) => { if (e.userId === String(outsider.user._id)) lenaHeardFake = true; });
  outsiderSocket.emit('chat:typing', { thread: threadId, typing: true });
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(outsiderHeard, false, 'an outsider never hears the conversation');
  assert.equal(lenaHeardFake, false, 'an outsider cannot fake typing in it');

  // a message from Asha, then Lena reads it: Asha is told live
  await app.call(`/api/hr/chat/threads/${threadId}/messages`, { method: 'POST', token: asha.token, json: { text: 'ping' } });
  const gotRead = waitFor(ashaSocket, 'chat:read');
  await app.call(`/api/hr/chat/threads/${threadId}/read`, { method: 'PATCH', token: lena.token });
  const read = await gotRead;
  assert.equal(String(read.thread), String(threadId));
  assert.equal(read.userId, String(lena.user._id));
});

test('live updates still connect and arrive behind a proxy that does not forward WebSocket upgrades (the production failure)', async () => {
  const http = await import('node:http');
  const { socketOptions } = await import('../../../frontend/src/services/socketOptions.js');
  const { io } = await import('socket.io-client');
  const target = new URL(app.base);

  // Behaves like nginx WITHOUT `proxy_set_header Upgrade/Connection`: those hop-by-hop headers are dropped, so a
  // WebSocket handshake never completes; ordinary HTTP (long-polling) passes through.
  const proxy = http.createServer((req, res) => {
    const headers = { ...req.headers };
    delete headers.upgrade;
    delete headers.connection;
    const up = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  proxy.on('upgrade', (req, socket) => socket.destroy());
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));

  const ben = await app.makeUser('Sales', { hrStatus: 'verified' });
  const cara = await app.makeUser('Ops', { hrStatus: 'verified' });
  const socket = io(`http://127.0.0.1:${proxy.address().port}`, socketOptions(cara.token)); // the app's own settings
  sockets.push(socket);
  try {
    await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject); });
    const created = (await app.call('/api/hr/chat/threads', { method: 'POST', token: ben.token, json: { participantIds: [String(cara.user._id)] } })).body;
    const got = waitFor(socket, 'chat:message');
    await app.call(`/api/hr/chat/threads/${created.data._id}/messages`, { method: 'POST', token: ben.token, json: { text: 'through the proxy' } });
    assert.equal((await got).text, 'through the proxy');
  } finally {
    socket.close();
    proxy.closeAllConnections?.();
    await new Promise((resolve) => proxy.close(resolve));
  }
});
