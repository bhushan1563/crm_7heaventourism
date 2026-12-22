import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';

// Property-based ("hypothesis") tests of live delivery: whatever the sequence of senders and texts, over REAL socket.io
// connections - every other member gets every message exactly once, in order, intact; the sender and outsiders get none;
// unread counts always equal "messages from others"; a muted member still gets the message but no bell notification.

let app;
let members; // three people in the group
let outsider;
const sockets = [];

const connect = async (token) => {
  const { io } = await import('socket.io-client');
  // WebSocket straight away: the default (long-poll first, then upgrade) pauses delivery during the upgrade, which on a busy
  // machine can hold the first message back for several seconds - a test-only delay that is not what is being tested here.
  const socket = io(app.base, { auth: { token }, transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject); });
  return socket;
};
const settle = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await settle(25); } return false; };

before(async () => {
  app = await startDbApp();
  const { initIO } = await import('../../src/realtime/io.js');
  initIO(app.server);
  members = [];
  for (const role of ['Sales', 'Ops', 'Sales']) members.push(await app.makeUser(role, { hrStatus: 'verified' }));
  outsider = await app.makeUser('Ops', { hrStatus: 'verified' });
});
after(async () => {
  sockets.forEach((s) => s.close());
  const { getIO } = await import('../../src/realtime/io.js');
  await new Promise((resolve) => (getIO() ? getIO().close(() => resolve()) : resolve()));
  await app.close();
});

const text = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 .,!?'-]{0,60}$/).map((s) => s.trim()).filter((s) => s.length > 0);

test('property: every other member receives every message exactly once, in order and intact; outsiders and the sender get none; unread counts match', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(fc.record({ sender: fc.integer({ min: 0, max: 2 }), text }), { minLength: 1, maxLength: 7 }), async (plan) => {
      const group = (await app.call('/api/hr/chat/threads', { method: 'POST', token: members[0].token, json: { type: 'group', name: `g${Math.random()}`, participantIds: [String(members[1].user._id), String(members[2].user._id)] } })).body.data;
      const gid = String(group._id);
      const memberSockets = [];
      for (const m of members) memberSockets.push(await connect(m.token));
      const outsiderSocket = await connect(outsider.token);

      const heard = members.map(() => []);
      memberSockets.forEach((s, i) => s.on('chat:message', (msg) => { if (String(msg.thread) === gid) heard[i].push(msg.text); }));
      let outsiderHeard = 0;
      outsiderSocket.on('chat:message', (msg) => { if (String(msg.thread) === gid) outsiderHeard += 1; });

      for (const step of plan) {
        const sent = (await app.call(`/api/hr/chat/threads/${gid}/messages`, { method: 'POST', token: members[step.sender].token, json: { text: step.text } })).body;
        assert.equal(sent.success, true, sent.message);
      }

      for (let i = 0; i < members.length; i++) {
        const expected = plan.filter((p) => p.sender !== i).map((p) => p.text);
        assert.ok(await until(() => heard[i].length >= expected.length), `member ${i} got ${heard[i].length} of ${expected.length}`);
        await settle(100); // a duplicate would show up now
        assert.deepEqual(heard[i], expected, `member ${i}: exactly once, in order, intact`);

        const threads = (await app.call('/api/hr/chat/threads', { token: members[i].token })).body.data;
        assert.equal(threads.find((t) => String(t._id) === gid).unreadCount, expected.length, `member ${i}: unread count`);
      }
      assert.equal(outsiderHeard, 0, 'an outsider never hears a group they are not in');
      [...memberSockets, outsiderSocket].forEach((s) => s.close());
    }),
    { numRuns: 6 }
  );
});

test('property: a muted member still receives the message live, but never a bell notification for it', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(text, { minLength: 1, maxLength: 4 }), async (texts) => {
      const direct = (await app.call('/api/hr/chat/threads', { method: 'POST', token: members[0].token, json: { participantIds: [String(outsider.user._id)] } })).body.data;
      const id = String(direct._id);
      await app.call(`/api/hr/chat/threads/${id}/mute`, { method: 'PATCH', token: outsider.token, json: { muted: true } });
      const socket = await connect(outsider.token);
      let messages = 0;
      let notifications = 0;
      socket.on('chat:message', (m) => { if (String(m.thread) === id) messages += 1; });
      socket.on('notification', (n) => { if (n.link === `/hr/chat/${id}`) notifications += 1; });
      for (const t of texts) await app.call(`/api/hr/chat/threads/${id}/messages`, { method: 'POST', token: members[0].token, json: { text: t } });
      assert.ok(await until(() => messages >= texts.length));
      await settle(300);
      assert.equal(messages, texts.length);
      assert.equal(notifications, 0, 'muted: no bell/popup/push');
      socket.close();
    }),
    { numRuns: 4 }
  );
});

test('property: whatever text arrives, sending never causes a server error and what is delivered is exactly what was saved', async () => {
  const thread = (await app.call('/api/hr/chat/threads', { method: 'POST', token: members[1].token, json: { participantIds: [String(members[2].user._id)] } })).body.data;
  const listener = await connect(members[2].token);
  const got = [];
  listener.on('chat:message', (m) => got.push(m.text));
  await fc.assert(
    fc.asyncProperty(fc.oneof(fc.string({ maxLength: 300 }), fc.string({ unit: 'binary', maxLength: 80 }), fc.constantFrom('<script>alert(1)</script>', '${process.exit()}', '{"$gt":""}', '   ', '')), async (raw) => {
      const before = got.length;
      const r = await app.call(`/api/hr/chat/threads/${thread._id}/messages`, { method: 'POST', token: members[1].token, json: { text: raw } });
      assert.ok(r.status < 500, `status ${r.status} for ${JSON.stringify(raw).slice(0, 40)}`);
      if (raw.trim()) {
        assert.equal(r.body.success, true);
        assert.ok(await until(() => got.length > before));
        assert.equal(got[got.length - 1], raw.trim());
      } else {
        assert.equal(r.body.success, false, 'an empty message is refused');
        await settle(60);
        assert.equal(got.length, before, 'and nothing is delivered for it');
      }
    }),
    { numRuns: 30, verbose: 1 } // verbose: a failure prints the real assertion, not just the counterexample
  );
  listener.close();
});
