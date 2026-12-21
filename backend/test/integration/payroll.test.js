import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Payslips: an Admin types in the earnings/deductions, totals are always recomputed from them, and an employee can
// only ever see their own.

let app;
let admin;
let employee;
let other;

const api = (path = '', opts = {}) => app.call(`/api/hr/payroll${path}`, opts);
const slip = (over = {}) => ({
  month: 12, year: 2026,
  earnings: { basicDA: 60000, hra: 30000, cca: 20000, otherAllowances: 15700 },
  contributions: { pfEmployee: 1800, pfEmployer: 1800, esi: 0 },
  deductions: { professionalTax: 200, incomeTax: 0, otherDeductions: 0 },
  ...over
});

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales', { hrStatus: 'verified' });
  other = await app.makeUser('Sales', { hrStatus: 'verified' });
});
after(async () => {
  await app.close();
});

test('nobody signed out can generate, list, or email a payslip', async () => {
  assert.equal((await api('', { method: 'POST', json: slip({ userId: employee.user._id }) })).status, 401);
  assert.equal((await api('')).status, 401);
  assert.equal((await api('/x/email', { method: 'POST', json: {} })).status, 401);
});

test('a plain employee cannot generate a payslip (hr_payroll.canCreate is admin-only by default)', async () => {
  const r = (await api('', { method: 'POST', token: employee.token, json: slip({ userId: employee.user._id }) })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /Permission Denied|Access Denied/);
});

test('an Admin generates a payslip: totals are computed, not trusted from the request', async () => {
  const created = (await api('', {
    method: 'POST',
    token: admin.token,
    json: slip({ userId: employee.user._id, grossEarnings: 999999, netPayable: 1, netPayableWords: 'nonsense' })
  })).body;
  assert.equal(created.success, true, created.message);
  assert.equal(created.data.grossEarnings, 125700);
  assert.equal(created.data.totalDeductions, 2000); // pfEmployee + professionalTax (pfEmployer is not deducted from the employee)
  assert.equal(created.data.netPayable, 123700);
  assert.match(created.data.netPayableWords, /One Lakh Twenty Three Thousand Seven Hundred Rupees Only/);
  assert.equal(created.data.generatedByName, `${admin.user.firstName} ${admin.user.lastName}`.trim());
});

test('generating again for the same person and month replaces it (one payslip per person per month)', async () => {
  const second = (await api('', { method: 'POST', token: admin.token, json: slip({ userId: employee.user._id, earnings: { basicDA: 70000, hra: 0, cca: 0, otherAllowances: 0 } }) })).body;
  assert.equal(second.success, true, second.message);
  assert.equal(second.data.grossEarnings, 70000);

  const { default: PayslipModel } = await import('../../src/models/Payslip.js');
  assert.equal(await PayslipModel.countDocuments({ user: employee.user._id, month: 12, year: 2026 }), 1);
});

test('a missing employee, month or year is refused in plain words', async () => {
  const noUser = (await api('', { method: 'POST', token: admin.token, json: slip({ userId: '' }) })).body;
  assert.equal(noUser.success, false);
  assert.match(noUser.message, /choose an employee/);
  const badMonth = (await api('', { method: 'POST', token: admin.token, json: slip({ userId: employee.user._id, month: 13 }) })).body;
  assert.equal(badMonth.success, false);
  assert.match(badMonth.message, /valid month/);
});

test('an employee sees only their own payslips, never someone else\'s via ?userId=', async () => {
  const mine = (await api('', { token: employee.token })).body;
  assert.equal(mine.success, true, mine.message);
  assert.equal(mine.data.length, 1);

  const tryOthers = (await api(`?userId=${admin.user._id}`, { token: employee.token })).body;
  assert.equal(tryOthers.success, true);
  assert.equal(tryOthers.data.length, 1, 'still their own, the userId query param is ignored for non-admins');

  const othersEmpty = (await api('', { token: other.token })).body;
  assert.equal(othersEmpty.data.length, 0);
});

test('an Admin can list a specific employee\'s payslips with ?userId=', async () => {
  const r = (await api(`?userId=${employee.user._id}`, { token: admin.token })).body;
  assert.equal(r.success, true, r.message);
  assert.equal(r.data.length, 1);
});

test('the employee is populated on each payslip (name, employee ID, role) so a payslip PDF can be built without a second request', async () => {
  const r = (await api('', { token: employee.token })).body;
  assert.equal(r.success, true, r.message);
  assert.equal(r.data[0].user.firstName, employee.user.firstName);
  assert.equal(r.data[0].user.lastName, employee.user.lastName);
  assert.equal(r.data[0].user.email, employee.user.email);
  assert.equal(r.data[0].user.role, 'Sales');
  assert.equal(r.data[0].user.password, undefined, 'the password is never sent to the browser');
});

test('emailing a payslip fails in plain words when SMTP has not been configured, and a missing payslip is refused', async () => {
  const mine = (await api('', { token: employee.token })).body.data[0];
  const r = (await api(`/${mine._id}/email`, { method: 'POST', token: admin.token, json: {} })).body;
  assert.equal(r.success, false);
  assert.match(r.message, /SMTP is not configured/);

  const notFound = (await api('/507f1f77bcf86cd799439099/email', { method: 'POST', token: admin.token, json: {} })).body;
  assert.equal(notFound.success, false);
  assert.match(notFound.message, /not found/);
});

test('hostile requests never cause a server error', async () => {
  for (const json of [null, [], 'text', 5, slip({ earnings: { basicDA: { $gt: '' } } })]) {
    const r = await api('', { method: 'POST', token: admin.token, json });
    assert.ok(r.status < 500, `${JSON.stringify(json)} -> ${r.status}`);
  }
});
