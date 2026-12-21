import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

let app;
let employee;

const api = (path = '', opts = {}) => app.call(`/api/hr/notifications${path}`, opts);

before(async () => {
  app = await startDbApp();
  employee = await app.makeUser('Sales', { hrStatus: 'verified' });
});
after(async () => {
  await app.close();
});

test('nobody signed out can read or change notifications', async () => {
  assert.equal((await api('')).status, 401);
  assert.equal((await api('/x/read', { method: 'PATCH' })).status, 401);
});

test('a brand new account has no notifications', async () => {
  const empty = (await api('', { token: employee.token })).body;
  assert.equal(empty.success, true, empty.message);
  assert.deepEqual(empty.data.notifications, []);
  assert.equal(empty.data.unreadCount, 0);
});

test('an announcement notifies every other active employee, and marking it read clears the unread count', async () => {
  const admin = await app.makeUser('Admin');
  const posted = (await app.call('/api/hr/announcements', { method: 'POST', token: admin.token, json: { title: 'Holiday', body: 'Office closed.' } })).body;
  assert.equal(posted.success, true, posted.message);

  // notifications are created just after the response, so wait for it instead of assuming it is already there
  let mine = (await api('', { token: employee.token })).body;
  for (let i = 0; i < 100 && mine.data.notifications.length < 1; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    mine = (await api('', { token: employee.token })).body;
  }
  assert.equal(mine.data.notifications.length, 1);
  assert.equal(mine.data.notifications[0].type, 'announcement');
  assert.equal(mine.data.unreadCount, 1);

  const notificationId = mine.data.notifications[0]._id;
  const marked = (await api(`/${notificationId}/read`, { method: 'PATCH', token: employee.token })).body;
  assert.equal(marked.success, true, marked.message);

  const after = (await api('', { token: employee.token })).body;
  assert.equal(after.data.unreadCount, 0);
});

test('mark-all-read clears every unread notification', async () => {
  const admin = await app.makeUser('Admin');
  await app.call('/api/hr/announcements', { method: 'POST', token: admin.token, json: { title: 'Second', body: 'Another one.' } });
  await app.call('/api/hr/announcements', { method: 'POST', token: admin.token, json: { title: 'Third', body: 'Yet another.' } });

  let before2 = (await api('', { token: employee.token })).body;
  for (let i = 0; i < 100 && before2.data.unreadCount < 2; i++) { // both are created just after their responses
    await new Promise((resolve) => setTimeout(resolve, 50));
    before2 = (await api('', { token: employee.token })).body;
  }
  assert.ok(before2.data.unreadCount >= 2);

  const all = (await api('/read-all', { method: 'PATCH', token: employee.token })).body;
  assert.equal(all.success, true, all.message);

  const after2 = (await api('', { token: employee.token })).body;
  assert.equal(after2.data.unreadCount, 0);
});

test('an incomplete push subscription is refused, a complete one is saved and can be removed', async () => {
  const bad = (await api('/push-subscribe', { method: 'POST', token: employee.token, json: { subscription: { endpoint: 'x' } } })).body;
  assert.equal(bad.success, false);
  assert.match(bad.message, /incomplete/);

  const good = (await api('/push-subscribe', {
    method: 'POST',
    token: employee.token,
    json: { subscription: { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } } }
  })).body;
  assert.equal(good.success, true, good.message);

  const removed = (await api('/push-subscribe', { method: 'DELETE', token: employee.token, json: { endpoint: 'https://push.example/abc' } })).body;
  assert.equal(removed.success, true, removed.message);
});

test('hostile bodies never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, { subscription: { $gt: '' } }]) {
    const r = await app.call('/api/hr/notifications/push-subscribe', { method: 'POST', token: employee.token, json });
    assert.ok(r.status < 500, `${JSON.stringify(json)} -> ${r.status}`);
  }
});

test('checking a notification removes it for good, and only the owner can; clear-all empties the bell', async () => {
  const { default: NotificationModel } = await import('../../src/models/Notification.js');
  const mine = await NotificationModel.create({ user: employee.user._id, type: 'announcement', title: 'Mine' });
  const other = await app.makeUser('Ops', { hrStatus: 'verified' });
  const theirs = await NotificationModel.create({ user: other.user._id, type: 'announcement', title: 'Theirs' });

  await app.call(`/api/hr/notifications/${theirs._id}`, { method: 'DELETE', token: employee.token });
  assert.ok(await NotificationModel.findById(theirs._id), "someone else's notification is untouched");

  assert.equal((await app.call(`/api/hr/notifications/${mine._id}`, { method: 'DELETE', token: employee.token })).body.success, true);
  assert.equal(await NotificationModel.findById(mine._id), null);

  await NotificationModel.create({ user: employee.user._id, type: 'announcement', title: 'Another' });
  assert.equal((await app.call('/api/hr/notifications', { method: 'DELETE', token: employee.token })).body.success, true);
  assert.equal(await NotificationModel.countDocuments({ user: employee.user._id }), 0);
  assert.ok(await NotificationModel.findById(theirs._id), 'clearing is only for the caller');
});

test('a push device belongs to one person at a time: signing in on it as someone else detaches it from the previous person', async () => {
  const { default: UserModel } = await import('../../src/models/User.js');
  const first = await app.makeUser('Sales', { hrStatus: 'verified' });
  const second = await app.makeUser('Ops', { hrStatus: 'verified' });
  const subscription = { endpoint: 'https://push.example.test/device-1', keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(10) } };

  assert.equal((await app.call('/api/hr/notifications/push-subscribe', { method: 'POST', token: first.token, json: { subscription } })).body.success, true);
  assert.equal((await UserModel.findById(first.user._id)).pushSubscriptions.length, 1);

  assert.equal((await app.call('/api/hr/notifications/push-subscribe', { method: 'POST', token: second.token, json: { subscription } })).body.success, true);
  assert.equal((await UserModel.findById(first.user._id)).pushSubscriptions.length, 0, 'the previous person no longer receives on this device');
  assert.equal((await UserModel.findById(second.user._id)).pushSubscriptions.length, 1);

  // subscribing twice does not duplicate
  await app.call('/api/hr/notifications/push-subscribe', { method: 'POST', token: second.token, json: { subscription } });
  assert.equal((await UserModel.findById(second.user._id)).pushSubscriptions.length, 1);
});

test('notification settings: read, hide message previews, and the test button explains itself when push is not set up', async () => {
  const me = await app.makeUser('Sales', { hrStatus: 'verified' });
  const read = (await app.call('/api/hr/notifications/prefs', { token: me.token })).body;
  assert.equal(read.success, true);
  assert.equal(read.data.hidePreview, false);
  assert.equal(read.data.devices, 0);

  assert.equal((await app.call('/api/hr/notifications/prefs', { method: 'PATCH', token: me.token, json: { hidePreview: true } })).body.success, true);
  assert.equal((await app.call('/api/hr/notifications/prefs', { token: me.token })).body.data.hidePreview, true);
  assert.equal((await app.call('/api/hr/notifications/prefs', { method: 'PATCH', token: me.token, json: { hidePreview: 'yes' } })).body.success, false, 'only true/false is accepted');

  const test = (await app.call('/api/hr/notifications/push-test', { method: 'POST', token: me.token })).body;
  assert.equal(test.success, false);
  assert.match(test.message, /not set up|No device/);
  assert.equal((await app.call('/api/hr/notifications/prefs')).status, 401, 'signed-out people cannot use it');
});

test('opening the page a notification points to clears every notification for that page - only the opener\'s own', async () => {
  const { default: NotificationModel } = await import('../../src/models/Notification.js');
  const me = await app.makeUser('Sales', { hrStatus: 'verified' });
  const other = await app.makeUser('Ops', { hrStatus: 'verified' });
  await NotificationModel.create([
    { user: me.user._id, type: 'announcement', title: 'A', link: '/hr/announcements' },
    { user: me.user._id, type: 'announcement', title: 'B', link: '/hr/announcements' },
    { user: me.user._id, type: 'leave_decided', title: 'C', link: '/hr/leave' },
    { user: other.user._id, type: 'announcement', title: 'D', link: '/hr/announcements' }
  ]);

  assert.equal((await app.call('/api/hr/notifications/seen', { method: 'POST', token: me.token, json: { link: '/hr/announcements' } })).body.success, true);
  assert.equal(await NotificationModel.countDocuments({ user: me.user._id, link: '/hr/announcements' }), 0, 'both announcement notifications are gone');
  assert.equal(await NotificationModel.countDocuments({ user: me.user._id, link: '/hr/leave' }), 1, 'other pages are untouched');
  assert.equal(await NotificationModel.countDocuments({ user: other.user._id, link: '/hr/announcements' }), 1, "someone else's are untouched");

  assert.equal((await app.call('/api/hr/notifications/seen', { method: 'POST', token: me.token, json: { link: 'https://evil.example' } })).body.success, false);
  assert.equal((await app.call('/api/hr/notifications/seen', { method: 'POST', token: me.token, json: { link: { $ne: '' } } })).body.success, false);
  assert.equal((await app.call('/api/hr/notifications/seen', { method: 'POST', json: { link: '/hr' } })).status, 401);
});
