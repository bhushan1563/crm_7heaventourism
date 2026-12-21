import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

let app;
let admin;
let employee;

const api = (path = '', opts = {}) => app.call(`/api/hr/reports${path}`, opts);

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales', { hrStatus: 'verified' });
  await app.call('/api/hr/attendance/check-in', { method: 'POST', token: employee.token, json: {} });
});
after(async () => {
  await app.close();
});

test('nobody signed out can read either report', async () => {
  assert.equal((await api('/me')).status, 401);
  assert.equal((await api('/team')).status, 401);
});

test('an employee reads their own summary, with their check-in counted', async () => {
  const r = (await api('/me', { token: employee.token })).body;
  assert.equal(r.success, true, r.message);
  assert.equal(r.data.attendance.present, 1);
  assert.equal(r.data.latestPayslip, null);
});

test('a plain employee cannot read the team report (needs canUpdate, not the canRead everyone has)', async () => {
  const r = (await api('/team', { token: employee.token })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
});

test('an Admin reads the team report and sees every employee', async () => {
  const r = (await api('/team', { token: admin.token })).body;
  assert.equal(r.success, true, r.message);
  const mine = r.data.rows.find((row) => row.user.email === employee.user.email);
  assert.ok(mine, 'the employee is in the team report');
  assert.equal(mine.attendance.present, 1);
});
