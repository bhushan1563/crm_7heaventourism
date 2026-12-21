import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Leave requests: created by a verified employee, decided by whoever manages their department, or an Admin -
// never a plain role-based right (see leaveController.js).

let app;
let admin;
let manager;
let employee; // in manager's department
let outsider; // verified, but in no department (or a department with no manager)
let DepartmentModel;

const api = (path = '', opts = {}) => app.call(`/api/hr/leave${path}`, opts);
const request = (over = {}) => ({ type: 'casual', fromDate: '2026-12-24', toDate: '2026-12-26', reason: 'Family function.', ...over });

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  manager = await app.makeUser('Ops', { hrStatus: 'verified' });
  ({ default: DepartmentModel } = await import('../../src/models/Department.js'));
  const dept = await DepartmentModel.create({ name: 'Operations', managerId: manager.user._id });
  employee = await app.makeUser('Sales', { hrStatus: 'verified', department: dept._id });
  outsider = await app.makeUser('Sales', { hrStatus: 'verified' }); // no department
});
after(async () => {
  await app.close();
});

test('nobody signed out can create, list, see the approval queue, or decide a leave request', async () => {
  assert.equal((await api('', { method: 'POST', json: request() })).status, 401);
  assert.equal((await api('/me')).status, 401);
  assert.equal((await api('/for-approval')).status, 401);
  assert.equal((await api('/x/decide', { method: 'PATCH', json: { decision: 'approved' } })).status, 401);
});

test('an unverified employee cannot request leave', async () => {
  const fresh = await app.makeUser('Sales');
  const r = (await api('', { method: 'POST', token: fresh.token, json: request() })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /complete HR onboarding/);
});

test('a bad date range or a missing reason is refused in plain words', async () => {
  const badRange = (await api('', { method: 'POST', token: employee.token, json: request({ toDate: '2026-12-20' }) })).body;
  assert.equal(badRange.success, false);
  assert.match(badRange.message, /cannot be before/);
  const noReason = (await api('', { method: 'POST', token: employee.token, json: request({ reason: '  ' }) })).body;
  assert.equal(noReason.success, false);
  assert.match(noReason.message, /reason/);
});

test('an employee requests leave and sees it in their own list', async () => {
  const created = (await api('', { method: 'POST', token: employee.token, json: request() })).body;
  assert.equal(created.success, true, created.message);
  assert.equal(created.data.status, 'pending');

  const mine = (await api('/me', { token: employee.token })).body;
  assert.equal(mine.success, true, mine.message);
  assert.equal(mine.data.length, 1);
  assert.equal(mine.data[0].reason, 'Family function.');
});

test('someone who manages no department cannot see the approval queue', async () => {
  const r = (await api('/for-approval', { token: outsider.token })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|do not manage/);
});

test("the employee's manager sees the pending request in their approval queue", async () => {
  const r = (await api('/for-approval', { token: manager.token })).body;
  assert.equal(r.success, true, r.message);
  assert.equal(r.data.length, 1);
  assert.equal(r.data[0].user.email, employee.user.email);
});

test('someone who is not the manager (and not an Admin) cannot decide it', async () => {
  const leave = (await api('/me', { token: employee.token })).body.data[0];
  const r = (await api(`/${leave._id}/decide`, { method: 'PATCH', token: outsider.token, json: { decision: 'approved' } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|do not manage/);
});

test('the manager approves it, with a note, and it drops off the approval queue', async () => {
  const leave = (await api('/me', { token: employee.token })).body.data[0];
  const approved = (await api(`/${leave._id}/decide`, { method: 'PATCH', token: manager.token, json: { decision: 'approved', note: 'Enjoy!' } })).body;
  assert.equal(approved.success, true, approved.message);
  assert.equal(approved.data.status, 'approved');
  assert.equal(approved.data.approverNote, 'Enjoy!');
  assert.equal(String(approved.data.approver), String(manager.user._id));

  const queue = (await api('/for-approval', { token: manager.token })).body.data;
  assert.equal(queue.length, 0);
});

test('deciding it again is refused: it is no longer pending', async () => {
  const leave = (await api('/me', { token: employee.token })).body.data[0];
  const r = (await api(`/${leave._id}/decide`, { method: 'PATCH', token: manager.token, json: { decision: 'rejected' } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /already been decided/);
});

test('an Admin can decide a leave request from any department, and an unknown request or decision is refused', async () => {
  await api('', { method: 'POST', token: employee.token, json: request({ fromDate: '2027-01-02', toDate: '2027-01-02' }) });
  const leaves = (await api('/me', { token: employee.token })).body.data;
  const pending = leaves.find((l) => l.status === 'pending');

  const unknown = (await api('/507f1f77bcf86cd799439099/decide', { method: 'PATCH', token: admin.token, json: { decision: 'approved' } })).body;
  assert.equal(unknown.success, false);
  assert.match(unknown.message, /not found/);

  const badDecision = (await api(`/${pending._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'maybe' } })).body;
  assert.equal(badDecision.success, false);
  assert.match(badDecision.message, /approved.*rejected/);

  const rejected = (await api(`/${pending._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'rejected', note: 'Too many out that week.' } })).body;
  assert.equal(rejected.success, true, rejected.message);
  assert.equal(rejected.data.status, 'rejected');
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, request({ reason: { $gt: '' } }), { decision: { $ne: 'x' } }]) {
    const r = await api('', { method: 'POST', token: employee.token, json });
    assert.ok(r.status < 500, `${JSON.stringify(json)} -> ${r.status}`);
  }
});

test('"Earned" can no longer be requested (it is treated like an unknown type: Casual), while the model still accepts old Earned records', async () => {
  const { default: LeaveModel } = await import('../../src/models/Leave.js');
  const made = (await api('', { method: 'POST', token: employee.token, json: { type: 'earned', fromDate: '2027-02-01', toDate: '2027-02-02', reason: 'Trip' } })).body;
  assert.equal(made.success, true, made.message);
  assert.equal(made.data.type, 'casual');
  // an older record saved as earned is still a valid document
  const old = new LeaveModel({ user: employee.user._id, type: 'earned', fromDate: '2026-06-01', toDate: '2026-06-02', days: 2, reason: 'Old' });
  assert.equal(old.validateSync(), undefined);
});

test('a leave request notifies every Admin and the department manager (not the requester), live, with a link to the Leave page', async () => {
  const { default: NotificationModel } = await import('../../src/models/Notification.js');
  const waitFor = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };
  const count = (user) => NotificationModel.countDocuments({ user: user._id, type: 'leave_requested' });
  const before = { admin: await count(admin.user), manager: await count(manager.user), outsider: await count(outsider.user), employee: await count(employee.user) };

  const made = (await api('', { method: 'POST', token: employee.token, json: { type: 'sick', fromDate: '2027-03-01', toDate: '2027-03-03', reason: 'Fever' } })).body;
  assert.equal(made.success, true, made.message);

  assert.ok(await waitFor(async () => (await count(admin.user)) === before.admin + 1), 'the Admin was notified');
  assert.ok(await waitFor(async () => (await count(manager.user)) === before.manager + 1), "the department's manager was notified");
  const note = await NotificationModel.findOne({ user: admin.user._id, type: 'leave_requested' }).sort({ createdAt: -1 });
  assert.match(note.title, /Leave request from/);
  assert.match(note.body, /Sick leave, 2027-03-01 to 2027-03-03/);
  assert.equal(note.link, '/hr/leave');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await count(employee.user), before.employee, 'not the requester');
  assert.equal(await count(outsider.user), before.outsider, 'not people who cannot decide it');
});
