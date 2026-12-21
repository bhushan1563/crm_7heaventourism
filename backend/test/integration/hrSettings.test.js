import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// The HR Settings singleton: one row, created with its schema defaults the first time anyone asks, and only an
// Admin (hr_settings.canUpdate) may read or change it.

let app;
let admin;
let sales;

const api = (path = '', opts = {}) => app.call(`/api/hr/settings${path}`, opts);

before(async () => {
  app = await startDbApp();
  [admin, sales] = await Promise.all(['Admin', 'Sales'].map((r) => app.makeUser(r)));
});
after(async () => {
  await app.close();
});

test('nobody signed out can read or change it', async () => {
  assert.equal((await api('')).status, 401);
  assert.equal((await api('', { method: 'PATCH', json: {} })).status, 401);
});

test('a plain Sales account cannot read or change it', async () => {
  const read = (await api('', { token: sales.token })).body;
  assert.equal(read.success, false);
  assert.match(read.message, /Permission Denied|Access Denied/);
  const write = (await api('', { method: 'PATCH', token: sales.token, json: { lateGraceMinutes: 0 } })).body;
  assert.equal(write.success, false);
});

test('an Admin reads the built-in defaults the first time, with nothing saved yet', async () => {
  const r = (await api('', { token: admin.token })).body;
  assert.equal(r.success, true, r.message);
  assert.deepEqual(r.data.weeklyOffDays, [0]);
  assert.equal(r.data.shiftStart, '09:30');
  assert.equal(r.data.shiftEnd, '18:30');
  assert.equal(r.data.lateGraceMinutes, 15);
  assert.equal(r.data.payslipDrawDay, 5);
});

test('an Admin changes a setting, and it is the one row that comes back from then on', async () => {
  const saved = (await api('', { method: 'PATCH', token: admin.token, json: { lateGraceMinutes: 20, shiftStart: '10:00' } })).body;
  assert.equal(saved.success, true, saved.message);
  assert.equal(saved.data.lateGraceMinutes, 20);
  assert.equal(saved.data.shiftStart, '10:00');
  assert.equal(saved.data.shiftEnd, '18:30', 'fields left out are untouched');
  assert.equal(saved.data.updatedByName, `${admin.user.firstName} ${admin.user.lastName}`.trim());

  const again = (await api('', { token: admin.token })).body.data;
  assert.equal(again.lateGraceMinutes, 20);

  const { default: HrSettingsModel } = await import('../../src/models/HrSettings.js');
  assert.equal(await HrSettingsModel.countDocuments({}), 1, 'saving twice is still one row');
});

test('SMTP settings can be saved and read back (the password field is not leaked to anyone who should not see it)', async () => {
  const saved = (await api('', {
    method: 'PATCH',
    token: admin.token,
    json: { smtp: { host: 'smtp.example.com', port: 587, secure: false, user: 'hr@example.com', pass: 'secret', fromAddress: 'hr@example.com', fromName: '7Heaven HR' } }
  })).body;
  assert.equal(saved.success, true, saved.message);
  assert.equal(saved.data.smtp.host, 'smtp.example.com');
  assert.equal(saved.data.smtp.pass, undefined, 'select:false keeps the password out of every response');
});

test('saving the email settings without a password keeps the saved password (and spaces in an App password are dropped)', async () => {
  await api('', { method: 'PATCH', token: admin.token, json: { smtp: { host: 'smtp.example.com', port: 587, user: 'hr@example.com', pass: 'abcd efgh ijkl mnop' } } });
  const flag = (await api('', { token: admin.token })).body.data.smtp;
  assert.equal(flag.hasPassword, true, 'the screen is told a password exists, never what it is');
  assert.equal(flag.pass, undefined);

  // the form sends no password when the box is left blank - this used to wipe the saved one
  const again = (await api('', { method: 'PATCH', token: admin.token, json: { smtp: { host: 'smtp.example.org', fromName: 'HR Team' } } })).body;
  assert.equal(again.success, true, again.message);
  assert.equal(again.data.smtp.hasPassword, true, 'still saved');
  assert.equal(again.data.smtp.host, 'smtp.example.org');
  assert.equal(again.data.smtp.user, 'hr@example.com', 'fields that were not sent are left alone');
  const { default: HrSettingsModel, HR_SETTINGS_KEY } = await import('../../src/models/HrSettings.js');
  const stored = await HrSettingsModel.findOne({ key: HR_SETTINGS_KEY }).select('+smtp.pass').lean();
  assert.equal(stored.smtp.pass, 'abcdefghijklmnop');

  const badPort = (await api('', { method: 'PATCH', token: admin.token, json: { smtp: { port: 99999 } } })).body;
  assert.equal(badPort.success, false);
  assert.match(badPort.message, /port/i);
});

test('nobody signed out, and no plain Sales account, can send a test email', async () => {
  assert.equal((await api('/test-email', { method: 'POST' })).status, 401);
  const r = (await api('/test-email', { method: 'POST', token: sales.token })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
});

test('an Admin sending a test email with no SMTP host configured is told so in plain words, and it is logged', async () => {
  const { default: HrSettingsModel, HR_SETTINGS_KEY } = await import('../../src/models/HrSettings.js');
  await HrSettingsModel.findOneAndUpdate({ key: HR_SETTINGS_KEY }, { $set: { 'smtp.host': '', 'smtp.fromAddress': '' } });

  const r = (await api('/test-email', { method: 'POST', token: admin.token })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /SMTP is not configured/);
  assert.equal(r.data.smtpTestLog[0].success, false);
  assert.equal(r.data.smtpTestLog[0].to, admin.user.email);
  assert.match(r.data.smtpTestLog[0].message, /SMTP is not configured/);
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, { weeklyOffDays: 'nope' }, { smtp: { host: { $gt: '' } } }]) {
    const r = await api('', { method: 'PATCH', token: admin.token, json });
    assert.ok(r.status < 500, `${JSON.stringify(json)} -> ${r.status}`);
  }
});
