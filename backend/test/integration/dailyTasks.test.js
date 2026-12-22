import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

let app;
let admin;
let employee;
let other;

const api = (path = '', opts = {}) => app.call(`/api/hr/tasks${path}`, opts);

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales');
  other = await app.makeUser('Ops');
});
after(async () => {
  await app.close();
});

test('nobody signed out can read, assign, change or remove a task', async () => {
  assert.equal((await api('/me')).status, 401);
  assert.equal((await api('/')).status, 401);
  assert.equal((await api('/', { method: 'POST', json: {} })).status, 401);
  assert.equal((await api('/x/status', { method: 'PATCH', json: {} })).status, 401);
});

test('a plain employee can read their own tasks but not the admin board', async () => {
  const mine = (await api('/me', { token: employee.token })).body;
  assert.equal(mine.success, true, mine.message);
  assert.deepEqual(mine.data, []);

  const board = (await api('/', { token: employee.token })).body;
  assert.equal(board.success, false);
  assert.match(board.message, /Permission Denied|Access Denied/);
});

test('an employee cannot assign a task to themselves or anyone else', async () => {
  const denied = (await api('/', { method: 'POST', token: employee.token, json: { assignedTo: String(other.user._id), title: 'Sneaky' } })).body;
  assert.equal(denied.success, false);
  assert.match(denied.message, /Permission Denied|Access Denied/);
});

test('an Admin assigns a task, and the person sees it on their own list', async () => {
  const created = (await api('/', { method: 'POST', token: admin.token, json: { assignedTo: String(employee.user._id), title: 'Call the vendor', dueDate: '2026-12-25', priority: 'high' } })).body;
  assert.equal(created.success, true, created.message);
  assert.equal(created.data.assignedByName, `${admin.user.firstName} ${admin.user.lastName}`.trim());
  assert.equal(created.data.status, 'pending');

  const mine = (await api('/me', { token: employee.token })).body.data;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].title, 'Call the vendor');
});

test('a missing title is refused, and assigning to nobody in particular is refused', async () => {
  const noTitle = (await api('/', { method: 'POST', token: admin.token, json: { assignedTo: String(employee.user._id), title: '  ' } })).body;
  assert.equal(noTitle.success, false);
  assert.match(noTitle.message, /title/);

  const noAssignee = (await api('/', { method: 'POST', token: admin.token, json: { title: 'Orphan task' } })).body;
  assert.equal(noAssignee.success, false);
  assert.match(noAssignee.message, /choose who/);
});

test('the assignee marks their own task done; someone else cannot touch it', async () => {
  const mine = (await api('/me', { token: employee.token })).body.data;
  const task = mine[0];

  const stolen = (await api(`/${task._id}/status`, { method: 'PATCH', token: other.token, json: { status: 'done' } })).body;
  assert.equal(stolen.success, false);
  assert.match(stolen.message, /not assigned to you/);

  const done = (await api(`/${task._id}/status`, { method: 'PATCH', token: employee.token, json: { status: 'done' } })).body;
  assert.equal(done.success, true, done.message);
  assert.equal(done.data.status, 'done');
  assert.ok(done.data.completedAt);
});

test('an Admin sees the whole board, can filter by person, edit a task, and remove it', async () => {
  const board = (await api('/', { token: admin.token })).body;
  assert.equal(board.success, true, board.message);
  assert.equal(board.data.length, 1);
  assert.equal(board.data[0].assignedTo.email, employee.user.email);

  const filtered = (await api(`/?assignedTo=${other.user._id}`, { token: admin.token })).body.data;
  assert.deepEqual(filtered, []);

  const task = board.data[0];
  const edited = (await api(`/${task._id}`, { method: 'PATCH', token: admin.token, json: { priority: 'low', title: 'Call the vendor (rescheduled)' } })).body;
  assert.equal(edited.success, true, edited.message);
  assert.equal(edited.data.priority, 'low');

  const removed = (await api(`/${task._id}`, { method: 'DELETE', token: admin.token })).body;
  assert.equal(removed.success, true, removed.message);

  const missing = (await api(`/${task._id}`, { method: 'PATCH', token: admin.token, json: { priority: 'high' } })).body;
  assert.equal(missing.success, false);
  assert.match(missing.message, /not found/);
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, { assignedTo: { $gt: '' }, title: 'x' }, { status: { $gt: '' } }]) {
    const r1 = await api('/', { method: 'POST', token: admin.token, json });
    assert.ok(r1.status < 500, `create ${JSON.stringify(json)} -> ${r1.status}`);
  }
});

test('a status change can carry a comment; it is kept in the task\'s history and the assigner is notified with it', async () => {
  const { default: NotificationModel } = await import('../../src/models/Notification.js');
  const waitFor = async (fn) => { for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 40)); } return null; };
  const task = (await api('', { method: 'POST', token: admin.token, json: { assignedTo: String(employee.user._id), title: 'Send the Bhutan visa list' } })).body.data;

  const done = (await api(`/${task._id}/status`, { method: 'PATCH', token: employee.token, json: { status: 'in_progress', comment: '  Waiting for two passports.  ' } })).body;
  assert.equal(done.success, true, done.message);
  assert.equal(done.data.status, 'in_progress');
  assert.equal(done.data.history.length, 1);
  assert.deepEqual({ from: done.data.history[0].fromStatus, to: done.data.history[0].toStatus, comment: done.data.history[0].comment }, { from: 'pending', to: 'in_progress', comment: 'Waiting for two passports.' });
  assert.match(done.data.history[0].byName, /Sales/);

  // notifications are made in the background, so look for this task's own (by its title), never "the newest"
  const note = await waitFor(() => NotificationModel.findOne({ user: admin.user._id, type: 'task_updated', title: /Send the Bhutan visa list/ }));
  assert.ok(note, 'the person who assigned the task was told');
  assert.match(note.title, /marked "Send the Bhutan visa list" as In progress/);
  assert.equal(note.body, 'Waiting for two passports.');
  assert.equal(note.link, '/hr/tasks');

  // a comment on its own, without changing the status
  const only = (await api(`/${task._id}/status`, { method: 'PATCH', token: employee.token, json: { status: 'in_progress', comment: 'Passports arrived.' } })).body;
  assert.equal(only.success, true);
  assert.equal(only.message, 'Comment added.');
  assert.equal(only.data.history.length, 2);
  assert.equal(only.data.history[1].fromStatus, 'in_progress');
  assert.equal(only.data.history[1].toStatus, 'in_progress');

  // no change and no comment is a quiet no-op (no history entry)
  const same = (await api(`/${task._id}/status`, { method: 'PATCH', token: employee.token, json: { status: 'in_progress' } })).body;
  assert.equal(same.success, true);
  assert.equal(same.data.history.length, 2);

  // the Admin replying on the task tells the employee
  await api(`/${task._id}/status`, { method: 'PATCH', token: admin.token, json: { status: 'in_progress', comment: 'Thanks, send it by 5.' } });
  const toEmployee = await waitFor(() => NotificationModel.findOne({ user: employee.user._id, type: 'task_updated', title: /commented on "Send the Bhutan visa list"/ }));
  assert.ok(toEmployee);
  assert.match(toEmployee.title, /commented on/);

  // it shows on the person's own list and on the Admin board
  assert.equal((await api('/me', { token: employee.token })).body.data.find((t) => String(t._id) === String(task._id)).history.length, 3);
  assert.equal((await api('', { token: admin.token })).body.data.find((t) => String(t._id) === String(task._id)).history.length, 3);
});

test('comments are limited and cleaned; a stranger cannot comment on someone else\'s task', async () => {
  const task = (await api('', { method: 'POST', token: admin.token, json: { assignedTo: String(employee.user._id), title: 'Limit test' } })).body.data;
  const long = (await api(`/${task._id}/status`, { method: 'PATCH', token: employee.token, json: { status: 'done', comment: `${'x'.repeat(900)}\u0000` } })).body;
  assert.equal(long.data.history[0].comment.length, 500);
  const refused = (await api(`/${task._id}/status`, { method: 'PATCH', token: other.token, json: { status: 'done', comment: 'hi' } })).body;
  assert.equal(refused.success, false);
  for (const hostile of [{ $ne: 1 }, ['a'], 5, null]) {
    const r = await api(`/${task._id}/status`, { method: 'PATCH', token: employee.token, json: { status: 'done', comment: hostile } });
    assert.ok(r.status < 500);
  }
});
