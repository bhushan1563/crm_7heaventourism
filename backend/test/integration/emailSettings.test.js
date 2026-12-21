import { startDbApp } from './helpers-db.js';
import { startFakeSmtp } from './fakeSmtp.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Email, end to end: an Admin sets up SMTP and the app address in HR Settings, sends a test email, and the emails the app
// sends (payslip, onboarding decision) carry a working link into the app. A fake mail server records what is really sent.

let app;
let smtp;
let admin;
let staff;
const received = [];
const settings = (opts = {}) => app.call('/api/hr/settings', opts);
const waitFor = async (n) => { for (let i = 0; i < 200 && received.length < n; i++) await new Promise((r) => setTimeout(r, 25)); };

before(async () => {
  app = await startDbApp();
  smtp = await startFakeSmtp(received);
  admin = await app.makeUser('Admin', { email: 'meera.admin@test.local' });
  staff = await app.makeUser('Sales', { hrStatus: 'verified', email: 'asha@test.local' });
});
after(async () => {
  await new Promise((resolve) => smtp.close(resolve));
  await app.close();
});

const smtpSettings = (over = {}) => ({ host: '127.0.0.1', port: smtp.address().port, secure: false, user: '', pass: '', fromAddress: 'hr@test.local', fromName: '7Heaven', ...over });

test('the app address is cleaned and stored without a trailing slash; unsafe or malformed ones are refused in plain words', async () => {
  const ok = (await settings({ method: 'PATCH', token: admin.token, json: { appUrl: ' crm.example.in/ ' } })).body;
  assert.equal(ok.success, true, ok.message);
  assert.equal(ok.data.appUrl, 'https://crm.example.in');
  assert.equal((await settings({ method: 'PATCH', token: admin.token, json: { appUrl: 'https://crm.example.in/app/' } })).body.data.appUrl, 'https://crm.example.in/app');
  for (const bad of ['javascript:alert(1)', 'ftp://crm.example.in', 'not a url', 'https://nodot', 'x'.repeat(300)]) {
    const r = (await settings({ method: 'PATCH', token: admin.token, json: { appUrl: bad } })).body;
    assert.equal(r.success, false, bad);
    assert.match(r.message, /app address/i);
  }
  assert.equal((await settings({ token: admin.token })).body.data.appUrl, 'https://crm.example.in/app', 'a refused value changes nothing');
  assert.equal((await settings({ method: 'PATCH', token: admin.token, json: { appUrl: '' } })).body.data.appUrl, '', 'it can be cleared');
  assert.equal((await settings({ method: 'PATCH', token: staff.token, json: { appUrl: 'https://evil.example' } })).body.success, false, 'only an Admin');
});

test('with no mail server set up, the test email says so; once SMTP is saved it goes out to the Admin\'s own address', async () => {
  const before = (await settings({ method: 'POST', token: admin.token, json: {} }));
  assert.ok(before);
  const none = (await app.call('/api/hr/settings/test-email', { method: 'POST', token: admin.token })).body;
  assert.equal(none.success, false);
  assert.match(none.message, /SMTP is not configured/);

  await settings({ method: 'PATCH', token: admin.token, json: { smtp: smtpSettings(), appUrl: 'https://crm.example.in' } });
  const sent = (await app.call('/api/hr/settings/test-email', { method: 'POST', token: admin.token })).body;
  assert.equal(sent.success, true, sent.message);
  await waitFor(1);
  assert.deepEqual(received[0].to, ['meera.admin@test.local']);
  assert.match(received[0].body, /https:\/\/crm\.example\.in\/hr\/settings/, 'the test email links into the app');
  assert.equal(sent.data.smtpTestLog[0].success, true, 'the attempt is logged');
});

test('a wrong host or port is explained in plain words and logged', async () => {
  await settings({ method: 'PATCH', token: admin.token, json: { smtp: smtpSettings({ port: 1 }) } });
  const bad = (await app.call('/api/hr/settings/test-email', { method: 'POST', token: admin.token })).body;
  assert.equal(bad.success, false);
  assert.match(bad.message, /could not be reached|did not answer/);
  assert.equal(bad.data.smtpTestLog[0].success, false);
  await settings({ method: 'PATCH', token: admin.token, json: { smtp: smtpSettings() } }); // back to working
});

test('the payslip email and the onboarding decision email carry a link into the app', async () => {
  const { default: UserModel } = await import('../../src/models/User.js');
  await settings({ method: 'PATCH', token: admin.token, json: { appUrl: 'https://crm.example.in' } });

  const slip = (await app.call('/api/hr/payroll', { method: 'POST', token: admin.token, json: { userId: String(staff.user._id), month: 12, year: 2026, earnings: { basicDA: 30000, hra: 12000, cca: 0, otherAllowances: 0 }, contributions: { pfEmployee: 3600, pfEmployer: 3600, esi: 0 }, deductions: { professionalTax: 200, incomeTax: 0, otherDeductions: 0 } } })).body;
  assert.equal(slip.success, true, slip.message);
  const n0 = received.length;
  const mailed = (await app.call(`/api/hr/payroll/${slip.data._id}/email`, { method: 'POST', token: admin.token })).body;
  assert.equal(mailed.success, true, mailed.message);
  await waitFor(n0 + 1);
  const payslipMail = received[n0];
  assert.deepEqual(payslipMail.to, ['asha@test.local']);
  assert.match(payslipMail.body, /https:\/\/crm\.example\.in\/hr\/payroll/);

  const pending = await app.makeUser('Ops', { hrStatus: 'pending_verification', email: 'ravi@test.local', hrProfile: { personalEmail: 'ravi.personal@test.local', submittedAt: new Date() } });
  const n1 = received.length;
  await app.call(`/api/hr/onboarding/${pending.user._id}/decide`, { method: 'PATCH', token: admin.token, json: { decision: 'approved' } });
  await waitFor(n1 + 1);
  assert.deepEqual(received[n1].to, ['ravi.personal@test.local']);
  assert.match(received[n1].body, /https:\/\/crm\.example\.in\/hr/);
  assert.ok(await UserModel.findById(pending.user._id));
});

test('without an app address the emails still go out, just without a link', async () => {
  await settings({ method: 'PATCH', token: admin.token, json: { appUrl: '' } });
  const n = received.length;
  assert.equal((await app.call('/api/hr/settings/test-email', { method: 'POST', token: admin.token })).body.success, true);
  await waitFor(n + 1);
  assert.doesNotMatch(received[n].body, /https?:\/\//);
});

test('the health check says whether push notifications are set up on the server (and the database check still works for the deploy)', async () => {
  const r = await app.call('/api/health');
  assert.equal(r.body.database, 'connected');
  assert.ok(['configured', 'not configured'].includes(r.body.push));
});
