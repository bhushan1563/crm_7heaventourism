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

test('the reports carry lateness, arrival times, leave types and task progress for the charts', async () => {
  const today = (await app.call('/api/hr/attendance/today', { token: employee.token })).body.data;
  // 11:30 IST for a 09:30 shift: two hours late
  await app.call(`/api/hr/attendance/${today._id}`, { method: 'PATCH', token: admin.token, json: { checkIn: { time: `${today.date}T06:00:00.000Z` }, checkOut: { time: `${today.date}T12:30:00.000Z` } } });

  const mine = (await api(`/me?from=${today.date}&to=${today.date}`, { token: employee.token })).body.data;
  assert.equal(mine.punctuality.checkedIn, 1);
  assert.equal(mine.punctuality.lateDays, 1);
  assert.equal(mine.punctuality.totalLateMinutes, 120);
  assert.equal(mine.punctuality.avgArrival, '11:30');
  assert.equal(mine.punctuality.avgHoursWorked, 6.5);
  assert.deepEqual(mine.days.map((d) => [d.date, d.lateByMinutes, d.hours]), [[today.date, 120, 6.5]]);
  assert.equal(mine.arrivalBins.reduce((t, b) => t + b.value, 0), 1);

  const team = (await api(`/team?from=${today.date}&to=${today.date}`, { token: admin.token })).body.data;
  const row = team.rows.find((r) => r.user.email === employee.user.email);
  assert.deepEqual(row.late, { days: 1, minutes: 120 });
  assert.equal(team.punctuality.onTimeRate, 0);
  assert.equal(team.topLate[0].minutes, 120);
  assert.equal(team.lateTrend[0].late, 1);
  assert.ok(team.arrivalBins.some((b) => b.label === '11:30-12:00' && b.value === 1), 'arrival bins are half hours');
  assert.deepEqual(team.leaveByType, {});
  assert.ok(Array.isArray(team.payrollTrend) && typeof team.taskStatus === 'object');

  // a backwards or huge range is tidied up, not an error
  const odd = (await api(`/team?from=2030-01-01&to=2020-01-01`, { token: admin.token })).body;
  assert.equal(odd.success, true);
  assert.ok(odd.data.from <= odd.data.to);
});
