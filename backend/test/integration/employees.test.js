import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// The HR view of every account: an Admin can see and edit department/employeeId/notificationEmail - not a second
// place to create accounts.

let app;
let admin;
let employee;
let DepartmentModel;

const api = (path = '', opts = {}) => app.call(`/api/hr/employees${path}`, opts);

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales', { hrStatus: 'verified', employeeId: 'EMP-000001' });
  ({ default: DepartmentModel } = await import('../../src/models/Department.js'));
});
after(async () => {
  await app.close();
});

test('nobody signed out can list or update employees', async () => {
  assert.equal((await api('')).status, 401);
  assert.equal((await api('/x', { method: 'PATCH', json: {} })).status, 401);
});

test('a plain employee cannot list the roster (needs canUpdate, not the canRead everyone has)', async () => {
  const r = (await api('', { token: employee.token })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
});

test('an Admin lists every employee, with department populated and SuperAdmin left out', async () => {
  const r = (await api('', { token: admin.token })).body;
  assert.equal(r.success, true, r.message);
  const mine = r.data.find((e) => e.email === employee.user.email);
  assert.ok(mine, 'the employee is in the list');
  assert.equal(mine.employeeId, 'EMP-000001');
  assert.equal(mine.department, null);
  assert.ok(!r.data.some((e) => e.role === 'SuperAdmin'));
});

test('an Admin assigns a department and sets a notification email', async () => {
  const dept = await DepartmentModel.create({ name: 'Operations' });
  const updated = (await api(`/${employee.user._id}`, { method: 'PATCH', token: admin.token, json: { department: String(dept._id), notificationEmail: 'personal@example.com' } })).body;
  assert.equal(updated.success, true, updated.message);
  assert.equal(updated.data.department.name, 'Operations');
  assert.equal(updated.data.notificationEmail, 'personal@example.com');
});

test('a plain employee cannot update anyone, including themselves, through this route', async () => {
  const r = (await api(`/${employee.user._id}`, { method: 'PATCH', token: employee.token, json: { notificationEmail: 'x@example.com' } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
});

test('updating someone who does not exist is refused, not a server error', async () => {
  const r = (await api('/507f1f77bcf86cd799439099', { method: 'PATCH', token: admin.token, json: { notificationEmail: 'x@example.com' } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /not found/);
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, { department: { $gt: '' } }]) {
    const r = await api(`/${employee.user._id}`, { method: 'PATCH', token: admin.token, json });
    assert.ok(r.status < 500, `${JSON.stringify(json)} -> ${r.status}`);
  }
});
