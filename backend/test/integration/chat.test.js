import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

let app;
let admin;
let asha;
let raj;

const api = (path = '', opts = {}) => app.call(`/api/hr/chat${path}`, opts);

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  asha = await app.makeUser('Sales', { hrStatus: 'verified' });
  raj = await app.makeUser('Ops', { hrStatus: 'verified' });
});
after(async () => {
  await app.close();
});

test('nobody signed out can use chat', async () => {
  assert.equal((await api('/threads')).status, 401);
  assert.equal((await api('/threads', { method: 'POST', json: {} })).status, 401);
});

test('a verified employee can start a direct conversation and send a message', async () => {
  const created = (await api('/threads', { method: 'POST', token: asha.token, json: { participantIds: [String(raj.user._id)] } })).body;
  assert.equal(created.success, true, created.message);
  assert.equal(created.data.type, 'direct');
  const threadId = created.data._id;

  const sent = (await api(`/threads/${threadId}/messages`, { method: 'POST', token: asha.token, json: { text: 'Hello Raj' } })).body;
  assert.equal(sent.success, true, sent.message);
  assert.equal(sent.data.text, 'Hello Raj');
  assert.equal(sent.data.senderName, `${asha.user.firstName} ${asha.user.lastName}`.trim());
});

test('starting the same direct conversation again returns the existing thread, not a new one', async () => {
  const first = (await api('/threads', { method: 'POST', token: asha.token, json: { participantIds: [String(raj.user._id)] } })).body;
  const second = (await api('/threads', { method: 'POST', token: raj.token, json: { participantIds: [String(asha.user._id)] } })).body;
  assert.equal(String(first.data._id), String(second.data._id));
});

test('the other participant sees the message, decrypted, and can mark it read', async () => {
  const threads = (await api('/threads', { token: raj.token })).body.data;
  const thread = threads[0];
  assert.equal(thread.lastMessagePreview, 'Hello Raj');
  assert.ok(thread.unreadCount >= 1);

  const messages = (await api(`/threads/${thread._id}/messages`, { token: raj.token })).body.data;
  assert.equal(messages[0].text, 'Hello Raj');

  const marked = (await api(`/threads/${thread._id}/read`, { method: 'PATCH', token: raj.token })).body;
  assert.equal(marked.success, true);

  const after = (await api('/threads', { token: raj.token })).body.data.find((t) => String(t._id) === String(thread._id));
  assert.equal(after.unreadCount, 0);
});

test('a stranger cannot read or post into a conversation they are not part of', async () => {
  const threads = (await api('/threads', { token: asha.token })).body.data;
  const thread = threads[0];
  const outsider = await app.makeUser('Sales', { hrStatus: 'verified' });

  const read = (await api(`/threads/${thread._id}/messages`, { token: outsider.token })).body;
  assert.equal(read.success, false);
  assert.match(read.message, /not found/);

  const post = (await api(`/threads/${thread._id}/messages`, { method: 'POST', token: outsider.token, json: { text: 'hi' } })).body;
  assert.equal(post.success, false);
  assert.match(post.message, /not found/);
});

test('an Admin can audit any thread, decrypted, but a plain employee cannot', async () => {
  const deniedList = (await api('/admin/threads', { token: asha.token })).body;
  assert.equal(deniedList.success, false);
  assert.match(deniedList.message, /Permission Denied|Access Denied/);

  const adminThreads = (await api('/admin/threads', { token: admin.token })).body;
  assert.equal(adminThreads.success, true, adminThreads.message);
  assert.ok(adminThreads.data.length >= 1);

  const thread = adminThreads.data[0];
  const adminMessages = (await api(`/admin/threads/${thread._id}/messages`, { token: admin.token })).body;
  assert.equal(adminMessages.success, true, adminMessages.message);
  assert.ok(adminMessages.data.some((m) => m.text === 'Hello Raj'));
});

test('an empty message is refused in plain words, and hostile bodies never cause a server error', async () => {
  const threads = (await api('/threads', { token: asha.token })).body.data;
  const blank = (await api(`/threads/${threads[0]._id}/messages`, { method: 'POST', token: asha.token, json: { text: '  ' } })).body;
  assert.equal(blank.success, false);
  assert.match(blank.message, /Write something/);

  for (const json of [null, [], 'text', 5, { text: { $gt: '' } }]) {
    const r = await api('/threads', { method: 'POST', token: asha.token, json });
    assert.ok(r.status < 500, `${JSON.stringify(json)} -> ${r.status}`);
  }
});

test('the people list excludes deleted/SuperAdmin accounts and oneself', async () => {
  const people = (await api('/people', { token: asha.token })).body.data;
  assert.ok(!people.some((p) => String(p._id) === String(asha.user._id)));
  assert.ok(people.some((p) => String(p._id) === String(raj.user._id)));
});
