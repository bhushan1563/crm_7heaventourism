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
