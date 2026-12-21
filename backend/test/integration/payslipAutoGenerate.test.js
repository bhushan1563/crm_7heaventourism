import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Automatic monthly payslip generation: once an employee has at least one hand-typed payslip, their next month's
// payslip carries the same figures forward on the configured draw day, so an Admin only has to type a salary once.

let app;
let admin;
let employee;
let neverPaid;

const api = (path = '', opts = {}) => app.call(`/api/hr/payroll${path}`, opts);
const slip = (over = {}) => ({
  month: 11, year: 2026,
  earnings: { basicDA: 50000, hra: 25000, cca: 0, otherAllowances: 0 },
  contributions: { pfEmployee: 1800, pfEmployer: 1800, esi: 0 },
  deductions: { professionalTax: 200, incomeTax: 0, otherDeductions: 0 },
  ...over
});

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  employee = await app.makeUser('Sales', { hrStatus: 'verified' });
  neverPaid = await app.makeUser('Sales', { hrStatus: 'verified' });

  // Give `employee` a November payslip by hand, same as an Admin would on the Payroll screen - this is the
  // "salary structure" the job will carry forward into December.
  const created = (await api('', { method: 'POST', token: admin.token, json: slip({ userId: employee.user._id }) })).body;
  assert.equal(created.success, true, created.message);
});
after(async () => {
  await app.close();
});

test('nothing happens on a day that is not the configured draw day', async () => {
  const { generateDuePayslips } = await import('../../src/jobs/payslipMailer.js');
  const result = await generateDuePayslips(new Date('2026-12-03T00:00:00Z'));
  assert.deepEqual(result, { checked: 0, generated: 0 });

  const { default: PayslipModel } = await import('../../src/models/Payslip.js');
  assert.equal(await PayslipModel.countDocuments({ user: employee.user._id, month: 12, year: 2026 }), 0);
});

test('on the draw day, an employee with a prior payslip gets this month carried forward automatically', async () => {
  const { generateDuePayslips } = await import('../../src/jobs/payslipMailer.js');
  const result = await generateDuePayslips(new Date('2026-12-05T00:00:00Z'));
  assert.equal(result.generated, 1, JSON.stringify(result));

  const { default: PayslipModel } = await import('../../src/models/Payslip.js');
  const dec = await PayslipModel.findOne({ user: employee.user._id, month: 12, year: 2026 });
  assert.ok(dec, 'December payslip should now exist');
  assert.equal(dec.grossEarnings, 75000); // 50000 + 25000, carried forward from November
  assert.equal(dec.netPayable, 73000);
  assert.equal(dec.generatedByName, 'Automatic (recurring from last month)');

  // An employee who has never had a payslip has nothing to carry forward, so nothing is invented for them.
  assert.equal(await PayslipModel.countDocuments({ user: neverPaid.user._id }), 0);
});

test('running it again the same day does not duplicate or overwrite the one just generated', async () => {
  const { generateDuePayslips } = await import('../../src/jobs/payslipMailer.js');
  const result = await generateDuePayslips(new Date('2026-12-05T12:00:00Z'));
  assert.equal(result.generated, 0, 'December is already generated, so there is nothing left to do');

  const { default: PayslipModel } = await import('../../src/models/Payslip.js');
  assert.equal(await PayslipModel.countDocuments({ user: employee.user._id, month: 12, year: 2026 }), 1);
});

test('an Admin can still edit the auto-generated month by hand afterwards', async () => {
  const edited = (await api('', { method: 'POST', token: admin.token, json: slip({ userId: employee.user._id, month: 12, earnings: { basicDA: 90000, hra: 0, cca: 0, otherAllowances: 0 } }) })).body;
  assert.equal(edited.success, true, edited.message);
  assert.equal(edited.data.grossEarnings, 90000);
  assert.equal(edited.data.generatedByName, `${admin.user.firstName} ${admin.user.lastName}`.trim());
});

// Distribution: once the draw day arrives, any payslip for the current month not yet emailed is sent out. No test
// SMTP server is set up anywhere in this suite (see payroll.test.js), so these only check which payslips the job
// decides to attempt and that a successful send is correctly recorded - not a real mail delivery.
test('nothing happens on a day that is not the configured draw day', async () => {
  const { emailDuePayslips } = await import('../../src/jobs/payslipMailer.js');
  const result = await emailDuePayslips(new Date('2026-12-03T00:00:00Z'));
  assert.deepEqual(result, { checked: 0, sent: 0 });
});

test('on the draw day, every unemailed payslip for the current month is attempted (and left unsent, since SMTP is not configured)', async () => {
  const { emailDuePayslips } = await import('../../src/jobs/payslipMailer.js');
  const result = await emailDuePayslips(new Date('2026-12-05T00:00:00Z'));
  // December payslips exist for `employee` (edited by hand above) - `neverPaid` has none.
  assert.equal(result.checked, 1, JSON.stringify(result));
  assert.equal(result.sent, 0, 'SMTP is not configured in this test environment, so nothing was actually sent');

  const { default: PayslipModel } = await import('../../src/models/Payslip.js');
  const dec = await PayslipModel.findOne({ user: employee.user._id, month: 12, year: 2026 });
  assert.equal(dec.emailedAt, null, 'a failed send is never marked as emailed');
});
