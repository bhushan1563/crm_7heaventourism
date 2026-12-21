import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Self check-in / check-out, one record per person per day. Times and the calendar day are always stamped by the
// server (IST), never taken from the client.

let app;
let admin;
let employee;
let other;

const api = (path = '', opts = {}) => app.call(`/api/hr/attendance${path}`, opts);

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales', { hrStatus: 'verified', employeeId: 'EMP-000001' });
  other = await app.makeUser('Sales'); // not verified
});
after(async () => {
  await app.close();
});

test('nobody signed out can check in, check out, read today, see the report, or correct a record', async () => {
  assert.equal((await api('/check-in', { method: 'POST', json: {} })).status, 401);
  assert.equal((await api('/check-out', { method: 'POST', json: {} })).status, 401);
  assert.equal((await api('/today')).status, 401);
  assert.equal((await api('/report')).status, 401);
  assert.equal((await api('/x', { method: 'PATCH', json: {} })).status, 401);
});

test('an unverified employee cannot check in', async () => {
  const r = (await api('/check-in', { method: 'POST', token: other.token, json: {} })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /complete HR onboarding/);
});

test('a plain employee cannot read the report (needs canEditOthers, not the canRead everyone has)', async () => {
  const r = (await api('/report', { token: employee.token })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
});

test('a verified employee checks in with a location, cannot check in twice, then checks out', async () => {
  const checkedIn = (await api('/check-in', { method: 'POST', token: employee.token, json: { lat: 19.07, lng: 72.87, accuracy: 12 } })).body;
  assert.equal(checkedIn.success, true, checkedIn.message);
  assert.ok(checkedIn.data.checkIn.time);
  assert.equal(checkedIn.data.checkIn.lat, 19.07);
  assert.equal(checkedIn.data.checkOut.time, null);

  const twice = (await api('/check-in', { method: 'POST', token: employee.token, json: {} })).body;
  assert.equal(twice.success, false);
  assert.match(twice.message, /already checked in/);

  const today = (await api('/today', { token: employee.token })).body;
  assert.equal(today.success, true, today.message);
  assert.ok(today.data.checkIn.time);

  const checkedOut = (await api('/check-out', { method: 'POST', token: employee.token, json: { lat: 19.08, lng: 72.88 } })).body;
  assert.equal(checkedOut.success, true, checkedOut.message);
  assert.ok(checkedOut.data.checkOut.time);

  const twiceOut = (await api('/check-out', { method: 'POST', token: employee.token, json: {} })).body;
  assert.equal(twiceOut.success, false);
  assert.match(twiceOut.message, /already checked out/);
});

test('checking out before checking in is refused', async () => {
  const fresh = await app.makeUser('Sales', { hrStatus: 'verified' });
  const r = (await api('/check-out', { method: 'POST', token: fresh.token, json: {} })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /check in before checking out/);
});

test("an employee reads their own month's attendance (not someone else's)", async () => {
  const mine = (await api('/me', { token: employee.token })).body;
  assert.equal(mine.success, true, mine.message);
  assert.equal(mine.data.length, 1);
  assert.ok(mine.data[0].checkOut.time);

  const outsiderMine = (await api('/me', { token: other.token })).body;
  assert.equal(outsiderMine.success, true, outsiderMine.message);
  assert.equal(outsiderMine.data.length, 0);
});

test('an Admin reads the report and sees the checked-in record, with the user populated', async () => {
  const r = (await api('/report', { token: admin.token })).body;
  assert.equal(r.success, true, r.message);
  assert.ok(r.data.length >= 1);
  const mine = r.data.find((row) => row.user?.email === employee.user.email);
  assert.ok(mine, 'the employee\'s record is in the report');
  assert.equal(mine.user.employeeId, 'EMP-000001');
});

test('an Admin corrects a record: it is marked as an admin correction, with who and why', async () => {
  const today = (await api('/today', { token: employee.token })).body.data;
  const corrected = (await api(`/${today._id}`, {
    method: 'PATCH',
    token: admin.token,
    json: { status: 'half_day', correctionNote: 'Left early for a client visit.' }
  })).body;
  assert.equal(corrected.success, true, corrected.message);
  assert.equal(corrected.data.status, 'half_day');
  assert.equal(corrected.data.source, 'admin-correction');
  assert.equal(corrected.data.correctedBy, String(admin.user._id));
  assert.equal(corrected.data.correctionNote, 'Left early for a client visit.');
});

test('a check-in after the shift start plus the grace period is flagged late, on the report and in the person\'s own calendar', async () => {
  const today = (await api('/today', { token: employee.token })).body.data;
  const date = today.date;

  const late = (await api(`/${today._id}`, { method: 'PATCH', token: admin.token, json: { checkIn: { time: `${date}T06:00:00.000Z` } } })).body;
  assert.equal(late.success, true, late.message);

  const report = (await api('/report', { token: admin.token })).body.data;
  const lateRow = report.find((row) => row._id === String(today._id));
  assert.equal(lateRow.isLate, true);
  assert.equal(lateRow.lateByMinutes, 120, '11:30 IST against a 09:30 shift start is two hours late, counted from the shift start');

  const mine = (await api('/me', { token: employee.token, headers: {} })).body.data;
  const mineRow = mine.find((row) => row.date === date);
  assert.equal(mineRow.isLate, true);

  const onTime = (await api(`/${today._id}`, { method: 'PATCH', token: admin.token, json: { checkIn: { time: `${date}T03:00:00.000Z` } } })).body;
  assert.equal(onTime.success, true, onTime.message);
  const reportAfter = (await api('/report', { token: admin.token })).body.data;
  assert.equal(reportAfter.find((row) => row._id === String(today._id)).isLate, false);
  assert.equal(reportAfter.find((row) => row._id === String(today._id)).lateByMinutes, 0);
});

test('correcting a record that does not exist is refused, not a server error', async () => {
  const r = (await api('/507f1f77bcf86cd799439099', { method: 'PATCH', token: admin.token, json: { status: 'absent' } })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /not found/);
});

test('only an Admin can delete an attendance record, and deleting removes it from the report', async () => {
  const target = await app.makeUser('Sales', { hrStatus: 'verified' });
  const checkedIn = (await api('/check-in', { method: 'POST', token: target.token, json: {} })).body;
  assert.equal(checkedIn.success, true, checkedIn.message);
  const recordId = checkedIn.data._id;

  assert.equal((await api(`/${recordId}`, { method: 'DELETE' })).status, 401);
  const denied = (await api(`/${recordId}`, { method: 'DELETE', token: employee.token })).body;
  assert.equal(denied.success, false);
  assert.match(denied.message, /Permission Denied|Access Denied/);

  const removed = (await api(`/${recordId}`, { method: 'DELETE', token: admin.token })).body;
  assert.equal(removed.success, true, removed.message);
  assert.equal(removed.data._id, recordId);

  const reportAfter = (await api('/report', { token: admin.token })).body.data;
  assert.equal(reportAfter.some((row) => row._id === recordId), false);

  const missing = (await api(`/${recordId}`, { method: 'DELETE', token: admin.token })).body;
  assert.equal(missing.success, false);
  assert.match(missing.message, /not found/);
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, { lat: 'nope' }, { status: { $gt: '' } }]) {
    const r1 = await api('/check-in', { method: 'POST', token: admin.token, json });
    assert.ok(r1.status < 500, `check-in ${JSON.stringify(json)} -> ${r1.status}`);
  }
});
