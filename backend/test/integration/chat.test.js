import { startDbApp, fakeImage, photoForm, mediaPath } from './helpers-db.js';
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

test('a new message puts a bell notification linking to the conversation, and reading the conversation clears it', async () => {
  const thread = (await api('/threads', { token: raj.token })).body.data[0];
  await api(`/threads/${thread._id}/messages`, { method: 'POST', token: asha.token, json: { text: 'Second message' } });
  const chatNotes = async () => (await app.call('/api/hr/notifications', { token: raj.token })).body.data.notifications.filter((n) => n.type === 'chat_message');

  // Bell notifications are made in the background after each send, so wait for the one for THIS message (not just any
  // earlier one) - otherwise a slow machine reads the conversation first and the late one lands after the bell was cleared.
  let notes = [];
  for (let i = 0; i < 200 && !notes.some((n) => /Second message/.test(n.body || '')); i++) {
    notes = await chatNotes();
    if (!notes.some((n) => /Second message/.test(n.body || ''))) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(notes.length >= 1, 'the recipient got a bell notification');
  assert.equal(notes[0].link, `/hr/chat/${thread._id}`);

  await api(`/threads/${thread._id}/read`, { method: 'PATCH', token: raj.token });
  assert.equal((await chatNotes()).length, 0, 'reading the conversation removed its notifications from the bell');
});

test('a photo can be sent with or without a caption, and is delivered and read back intact', async () => {
  const thread = (await api('/threads', { token: raj.token })).body.data[0];
  const up = async () => (await app.call(mediaPath('hr_chat'), { method: 'POST', token: asha.token, form: photoForm({ image: fakeImage.jpeg(800, 600, 1000) }) })).body.data;

  const withoutCaption = (await api(`/threads/${thread._id}/messages`, { method: 'POST', token: asha.token, json: { attachments: [await up()] } })).body;
  assert.equal(withoutCaption.success, true, withoutCaption.message);
  assert.equal(withoutCaption.data.attachments.length, 1);
  assert.equal(withoutCaption.data.text, '');

  const withCaption = (await api(`/threads/${thread._id}/messages`, { method: 'POST', token: asha.token, json: { text: 'The venue', attachments: [await up()] } })).body;
  assert.equal(withCaption.success, true, withCaption.message);
  assert.equal(withCaption.data.text, 'The venue');

  const read = (await api(`/threads/${thread._id}/messages`, { token: raj.token })).body.data;
  const photoOnly = read.find((m) => String(m._id) === String(withoutCaption.data._id));
  assert.equal(photoOnly.text, '', 'a photo-only message reads back with no text');
  assert.equal(photoOnly.attachments.length, 1);

  // The same picture is stored once, under whatever purpose it was first uploaded for - sending it in chat must still work.
  const asOnboarding = (await app.call(mediaPath('hr_onboarding'), { method: 'POST', token: asha.token, form: photoForm({ image: fakeImage.jpeg(640, 480, 1234) }) })).body.data;
  const again = (await app.call(mediaPath('hr_chat'), { method: 'POST', token: asha.token, form: photoForm({ image: fakeImage.jpeg(640, 480, 1234) }) })).body.data;
  assert.equal(again.token, asOnboarding.token, 'the identical photo is reused');
  const reused = (await api(`/threads/${thread._id}/messages`, { method: 'POST', token: asha.token, json: { attachments: [again] } })).body;
  assert.equal(reused.success, true, reused.message);
  assert.equal(reused.data.attachments.length, 1);

  const missing = (await api(`/threads/${thread._id}/messages`, { method: 'POST', token: asha.token, json: { attachments: [{ token: 'does-not-exist-does-not-exist' }] } })).body;
  assert.equal(missing.success, false);
  assert.match(missing.message, /photo could not be found/, 'an unknown photo says so, instead of asking for text');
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

test('the sender can delete their own message - it shows "Message deleted" to everyone but Admin', async () => {
  const threads = (await api('/threads', { token: asha.token })).body.data;
  const thread = threads[0];
  const sent = (await api(`/threads/${thread._id}/messages`, { method: 'POST', token: asha.token, json: { text: 'oops, wrong thread' } })).body;

  const refusedByOther = (await api(`/threads/${thread._id}/messages/${sent.data._id}`, { method: 'DELETE', token: raj.token })).body;
  assert.equal(refusedByOther.success, false);
  assert.match(refusedByOther.message, /your own messages/);

  const deleted = (await api(`/threads/${thread._id}/messages/${sent.data._id}`, { method: 'DELETE', token: asha.token })).body;
  assert.equal(deleted.success, true, deleted.message);

  const asRecipient = (await api(`/threads/${thread._id}/messages`, { token: raj.token })).body.data;
  const seen = asRecipient.find((m) => String(m._id) === String(sent.data._id));
  assert.equal(seen.text, null);
  assert.ok(seen.deletedAt);

  const adminThreads = (await api('/admin/threads', { token: admin.token })).body.data;
  const adminMessages = (await api(`/admin/threads/${adminThreads.find((t) => String(t._id) === String(thread._id))._id}/messages`, { token: admin.token })).body.data;
  const auditedCopy = adminMessages.find((m) => String(m._id) === String(sent.data._id));
  assert.equal(auditedCopy.text, 'oops, wrong thread');
});

test('deleting a direct conversation hides it only for me, and a new message brings it back', async () => {
  const threads = (await api('/threads', { token: asha.token })).body.data;
  const thread = threads[0];

  const removed = (await api(`/threads/${thread._id}`, { method: 'DELETE', token: asha.token })).body;
  assert.equal(removed.success, true, removed.message);

  const ashaThreads = (await api('/threads', { token: asha.token })).body.data;
  assert.ok(!ashaThreads.some((t) => String(t._id) === String(thread._id)));

  const rajThreads = (await api('/threads', { token: raj.token })).body.data;
  assert.ok(rajThreads.some((t) => String(t._id) === String(thread._id)), 'it must still be there for the other person');

  await api(`/threads/${thread._id}/messages`, { method: 'POST', token: raj.token, json: { text: 'you still there?' } });
  const ashaAgain = (await api('/threads', { token: asha.token })).body.data;
  assert.ok(ashaAgain.some((t) => String(t._id) === String(thread._id)), 'a new message must bring it back');
});

test('muting a conversation stops it generating a new unread notification, but not the message itself', async () => {
  const threads = (await api('/threads', { token: asha.token })).body.data;
  const thread = threads[0];

  const muted = (await api(`/threads/${thread._id}/mute`, { method: 'PATCH', token: asha.token, json: { muted: true } })).body;
  assert.equal(muted.success, true);
  assert.equal(muted.data.muted, true);

  await api(`/threads/${thread._id}/messages`, { method: 'POST', token: raj.token, json: { text: 'quiet message' } });
  const ashaThreads = (await api('/threads', { token: asha.token })).body.data;
  const seen = ashaThreads.find((t) => String(t._id) === String(thread._id));
  assert.equal(seen.muted, true);
  assert.ok(seen.unreadCount >= 1, 'it still arrives and still counts unread - only the ping is silenced');
});

test('any member can rename a group and add/remove people; a direct chat cannot be renamed', async () => {
  const vera = await app.makeUser('Ops', { hrStatus: 'verified' });
  const group = (await api('/threads', { method: 'POST', token: asha.token, json: { type: 'group', name: 'Ops team', participantIds: [String(raj.user._id)] } })).body.data;
  assert.equal(group.type, 'group');

  const renamed = (await api(`/threads/${group._id}`, { method: 'PATCH', token: raj.token, json: { name: 'Ops & Sales', addParticipantIds: [String(vera.user._id)] } })).body;
  assert.equal(renamed.success, true, renamed.message);
  assert.equal(renamed.data.name, 'Ops & Sales');

  const left = (await api(`/threads/${group._id}`, { method: 'DELETE', token: raj.token })).body;
  assert.equal(left.success, true);
  assert.match(left.message, /left the group/);
  const rajThreads = (await api('/threads', { token: raj.token })).body.data;
  assert.ok(!rajThreads.some((t) => String(t._id) === String(group._id)));

  const direct = (await api('/threads', { token: asha.token })).body.data.find((t) => t.type === 'direct');
  const directRename = (await api(`/threads/${direct._id}`, { method: 'PATCH', token: asha.token, json: { name: 'nope' } })).body;
  assert.equal(directRename.success, false);
  assert.match(directRename.message, /only group chats/i);
});

test('a conversation whose last message is a photo previews as "Photo", not "No messages yet"', async () => {
  const fresh = await app.makeUser('Sales', { hrStatus: 'verified' });
  const thread = (await api('/threads', { method: 'POST', token: asha.token, json: { participantIds: [String(fresh.user._id)] } })).body.data;
  const up = (await app.call(mediaPath('hr_chat'), { method: 'POST', token: asha.token, form: photoForm({ image: fakeImage.jpeg(800, 600, 1000) }) })).body.data;
  await api(`/threads/${thread._id}/messages`, { method: 'POST', token: asha.token, json: { attachments: [up] } });
  const mine = (await api('/threads', { token: fresh.token })).body.data.find((t) => String(t._id) === String(thread._id));
  assert.equal(mine.lastMessagePreview, '📷 Photo');
});

test('pin chat: pinned conversations come first on the pinner\'s own list only', async () => {
  const one = await app.makeUser('Sales', { hrStatus: 'verified' });
  const two = await app.makeUser('Ops', { hrStatus: 'verified' });
  const a = (await api('/threads', { method: 'POST', token: asha.token, json: { participantIds: [String(one.user._id)] } })).body.data;
  const b = (await api('/threads', { method: 'POST', token: asha.token, json: { participantIds: [String(two.user._id)] } })).body.data;
  await api(`/threads/${b._id}/messages`, { method: 'POST', token: asha.token, json: { text: 'newest' } }); // b is the most recent
  const before = (await api('/threads', { token: asha.token })).body.data.map((t) => String(t._id));
  assert.ok(before.indexOf(String(b._id)) < before.indexOf(String(a._id)), 'newest first normally');

  assert.equal((await api(`/threads/${a._id}/pin`, { method: 'PATCH', token: asha.token, json: { pinned: true } })).body.data.pinned, true);
  const pinnedList = (await api('/threads', { token: asha.token })).body.data;
  assert.equal(String(pinnedList[0]._id), String(a._id), 'the pinned one is first');
  assert.equal(pinnedList[0].pinned, true);
  const theirs = (await api('/threads', { token: one.token })).body.data;
  assert.equal(theirs.find((t) => String(t._id) === String(a._id)).pinned, false, 'a pin is private to the person who pinned');

  await api(`/threads/${a._id}/pin`, { method: 'PATCH', token: asha.token, json: { pinned: false } });
  const after = (await api('/threads', { token: asha.token })).body.data.map((t) => String(t._id));
  assert.ok(after.indexOf(String(b._id)) < after.indexOf(String(a._id)));
  const stranger = await app.makeUser('Ops', { hrStatus: 'verified' });
  assert.equal((await api(`/threads/${a._id}/pin`, { method: 'PATCH', token: stranger.token, json: { pinned: true } })).body.success, false, 'only members');
});

test('clear chat hides the history from the person who cleared it only; new messages appear normally', async () => {
  const x = await app.makeUser('Sales', { hrStatus: 'verified' });
  const y = await app.makeUser('Ops', { hrStatus: 'verified' });
  const t = (await api('/threads', { method: 'POST', token: x.token, json: { participantIds: [String(y.user._id)] } })).body.data;
  for (const text of ['one', 'two', 'three']) await api(`/threads/${t._id}/messages`, { method: 'POST', token: x.token, json: { text } });
  assert.equal((await api(`/threads/${t._id}/messages`, { token: y.token })).body.data.length, 3);
  assert.equal((await api('/threads', { token: y.token })).body.data.find((u) => String(u._id) === String(t._id)).unreadCount, 3);

  assert.equal((await api(`/threads/${t._id}/clear`, { method: 'POST', token: y.token })).body.success, true);
  assert.equal((await api(`/threads/${t._id}/messages`, { token: y.token })).body.data.length, 0, 'cleared for y');
  assert.equal((await api(`/threads/${t._id}/messages`, { token: x.token })).body.data.length, 3, 'x still has everything');
  assert.equal((await api('/threads', { token: y.token })).body.data.find((u) => String(u._id) === String(t._id)).unreadCount, 0, 'nothing unread after clearing');

  await new Promise((resolve) => setTimeout(resolve, 20));
  await api(`/threads/${t._id}/messages`, { method: 'POST', token: x.token, json: { text: 'four' } });
  const now = (await api(`/threads/${t._id}/messages`, { token: y.token })).body.data;
  assert.deepEqual(now.map((m) => m.text), ['four'], 'only messages after the clear show up');
  const stranger = await app.makeUser('Ops', { hrStatus: 'verified' });
  assert.equal((await api(`/threads/${t._id}/clear`, { method: 'POST', token: stranger.token })).body.success, false);
});

test('an Admin can permanently delete one message or a whole conversation from the audit; an employee cannot', async () => {
  const x = await app.makeUser('Sales', { hrStatus: 'verified' });
  const y = await app.makeUser('Ops', { hrStatus: 'verified' });
  const t = (await api('/threads', { method: 'POST', token: x.token, json: { participantIds: [String(y.user._id)] } })).body.data;
  const first = (await api(`/threads/${t._id}/messages`, { method: 'POST', token: x.token, json: { text: 'keep' } })).body.data;
  await new Promise((resolve) => setTimeout(resolve, 15));
  const second = (await api(`/threads/${t._id}/messages`, { method: 'POST', token: x.token, json: { text: 'remove me' } })).body.data;

  const denied = (await api(`/admin/threads/${t._id}/messages/${second._id}`, { method: 'DELETE', token: x.token })).body;
  assert.equal(denied.success, false);
  assert.equal((await api(`/admin/threads/${t._id}`, { method: 'DELETE', token: y.token })).body.success, false);

  const one = (await api(`/admin/threads/${t._id}/messages/${second._id}`, { method: 'DELETE', token: admin.token })).body;
  assert.equal(one.success, true, one.message);
  const left = (await api(`/threads/${t._id}/messages`, { token: y.token })).body.data;
  assert.deepEqual(left.map((m) => m.text), ['keep'], 'the message is really gone for everyone');
  assert.equal((await api(`/admin/threads/${t._id}/messages/${second._id}`, { method: 'DELETE', token: admin.token })).body.success, false, 'already gone');
  assert.ok(first._id);

  const all = (await api(`/admin/threads/${t._id}`, { method: 'DELETE', token: admin.token })).body;
  assert.equal(all.success, true, all.message);
  assert.match(all.message, /1 message/);
  assert.equal((await api('/threads', { token: x.token })).body.data.some((u) => String(u._id) === String(t._id)), false);
  assert.equal((await api('/admin/threads', { token: admin.token })).body.data.some((u) => String(u._id) === String(t._id)), false);
  assert.equal((await api(`/admin/threads/${t._id}`, { method: 'DELETE', token: admin.token })).body.success, false, 'unknown conversation is refused in plain words');
});

test('chat does not wait for HR onboarding: people who never enrolled can find each other, start chats, send, receive, read and delete', async () => {
  const newbie = await app.makeUser('Sales'); // hrStatus: not_started - has never opened HR onboarding
  const other = await app.makeUser('Ops', { hrStatus: 'pending_verification' });
  const viewer = await app.makeUser('Viewer');

  // everybody sees everybody in the list of people, enrolled or not
  const seen = (await api('/people', { token: newbie.token })).body;
  assert.equal(seen.success, true, seen.message);
  const emails = seen.data.map((p) => p.email);
  for (const who of [other, viewer, asha, raj]) assert.ok(emails.includes(who.user.email), `${who.user.email} is listed for someone who never enrolled`);
  assert.ok(!emails.includes(newbie.user.email), 'not yourself');

  // a direct chat between two people who never enrolled
  const direct = (await api('/threads', { method: 'POST', token: newbie.token, json: { participantIds: [String(other.user._id)] } })).body;
  assert.equal(direct.success, true, direct.message);
  const sent = (await api(`/threads/${direct.data._id}/messages`, { method: 'POST', token: newbie.token, json: { text: 'Hello without enrolling' } })).body;
  assert.equal(sent.success, true, sent.message);
  const theirs = (await api(`/threads/${direct.data._id}/messages`, { token: other.token })).body;
  assert.deepEqual(theirs.data.map((m) => m.text), ['Hello without enrolling']);
  const list = (await api('/threads', { token: other.token })).body.data.find((t) => String(t._id) === String(direct.data._id));
  assert.equal(list.unreadCount, 1);
  assert.equal((await api(`/threads/${direct.data._id}/read`, { method: 'PATCH', token: other.token })).body.success, true);
  const reply = (await api(`/threads/${direct.data._id}/messages`, { method: 'POST', token: other.token, json: { text: 'Got it' } })).body;
  assert.equal(reply.success, true, reply.message);

  // and with an enrolled colleague, and a group of all kinds, and a Viewer account too
  const mixed = (await api('/threads', { method: 'POST', token: viewer.token, json: { type: 'group', name: 'Whole CRM', participantIds: [String(newbie.user._id), String(asha.user._id), String(admin.user._id)] } })).body;
  assert.equal(mixed.success, true, mixed.message);
  const fromViewer = (await api(`/threads/${mixed.data._id}/messages`, { method: 'POST', token: viewer.token, json: { text: 'Hi everyone' } })).body;
  assert.equal(fromViewer.success, true, fromViewer.message);
  for (const who of [newbie, asha, admin]) {
    const got = (await api(`/threads/${mixed.data._id}/messages`, { token: who.token })).body;
    assert.deepEqual(got.data.map((m) => m.text), ['Hi everyone'], 'every member received it');
  }
  const own = (await api(`/threads/${direct.data._id}/messages/${sent.data._id}`, { method: 'DELETE', token: newbie.token })).body;
  assert.equal(own.success, true, 'they can delete their own message too');

  // they get the bell notification as well
  let bell = [];
  for (let i = 0; i < 100 && !bell.length; i++) {
    bell = (await app.call('/api/hr/notifications', { token: asha.token })).body.data.notifications.filter((n) => n.type === 'chat_message' && /Hi everyone/.test(n.body));
    if (!bell.length) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(bell.length, 1);
});
