import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Payslip settings (HR Settings): the letterhead, the automatic-generation switches and the default salary structure -
// saved by an Admin, used by the automatic monthly job, and delivered to employees with their own payslips.

let app;
let admin;
let staff;
let newbie;
let custom; // an employee whose only payslips are the custom-lines ones below
const settings = (opts = {}) => app.call('/api/hr/settings', opts);
const payroll = (path = '', opts = {}) => app.call(`/api/hr/payroll${path}`, opts);
const structure = { earnings: { basicDA: 28000, hra: 11200, cca: 2500, otherAllowances: 3300 }, contributions: { pfEmployee: 3360, pfEmployer: 3360, esi: 0 }, deductions: { professionalTax: 200, incomeTax: 1500, otherDeductions: 0 } };

before(async () => {
  app = await startDbApp();
  admin = await app.makeUser('Admin');
  staff = await app.makeUser('Sales', { hrStatus: 'verified' });
  newbie = await app.makeUser('Ops', { hrStatus: 'verified' });
});
after(async () => { await app.close(); });

test('an Admin edits the payslip letterhead; a part that is not sent is left alone; employees cannot', async () => {
  const saved = (await settings({ method: 'PATCH', token: admin.token, json: { payslip: { company: { name: 'Seven Heaven Holidays', tagline: 'Journeys', address: 'Alkapuri, Vadodara', phone: '+91 99999 11111', email: 'hr@example.com', website: 'example.com' }, footerNote: 'Computer generated.' } } })).body;
  assert.equal(saved.success, true, saved.message);
  assert.equal(saved.data.payslip.company.name, 'Seven Heaven Holidays');

  await settings({ method: 'PATCH', token: admin.token, json: { payslip: { autoEmail: false } } });
  const read = (await settings({ token: admin.token })).body.data.payslip;
  assert.equal(read.autoEmail, false);
  assert.equal(read.company.name, 'Seven Heaven Holidays', 'saving one part does not wipe the others');
  assert.equal(read.footerNote, 'Computer generated.');

  assert.equal((await settings({ method: 'PATCH', token: staff.token, json: { payslip: { autoEmail: true } } })).body.success, false);
});

test('bad payslip settings are refused in plain words and nothing is saved', async () => {
  const before = (await settings({ token: admin.token })).body.data.payslip.company.name;
  const noName = (await settings({ method: 'PATCH', token: admin.token, json: { payslip: { company: { name: '  ' } } } })).body;
  assert.equal(noName.success, false);
  assert.match(noName.message, /company name/);
  const bigPf = (await settings({ method: 'PATCH', token: admin.token, json: { payslip: { defaultStructure: { enabled: true, ...structure, contributions: { pfEmployee: 58866699880, pfEmployer: 0, esi: 0 } } } } })).body;
  assert.equal(bigPf.success, false);
  assert.match(bigPf.message, /too large/);
  assert.equal((await settings({ token: admin.token })).body.data.payslip.company.name, before);
});

test('a payslip with absurd amounts or deductions above earnings is refused; a sensible one is saved', async () => {
  const month = { userId: String(staff.user._id), month: 12, year: 2026 };
  const absurd = (await payroll('', { method: 'POST', token: admin.token, json: { ...month, ...structure, contributions: { pfEmployee: 58866699880, pfEmployer: 0, esi: 0 } } })).body;
  assert.equal(absurd.success, false);
  assert.match(absurd.message, /too large/);
  const over = (await payroll('', { method: 'POST', token: admin.token, json: { ...month, ...structure, deductions: { professionalTax: 0, incomeTax: 90000, otherDeductions: 0 } } })).body;
  assert.equal(over.success, false);
  assert.match(over.message, /more than the earnings/);
  const ok = (await payroll('', { method: 'POST', token: admin.token, json: { ...month, ...structure } })).body;
  assert.equal(ok.success, true, ok.message);
  assert.equal(ok.data.netPayable, 28000 + 11200 + 2500 + 3300 - 3360 - 200 - 1500);
});

test('an employee gets the company letterhead with their own payslips (they cannot read HR Settings)', async () => {
  const mine = (await payroll('', { token: staff.token })).body;
  assert.equal(mine.success, true);
  assert.equal(mine.company.name, 'Seven Heaven Holidays');
  assert.equal(mine.company.phone, '+91 99999 11111');
  assert.equal(mine.footerNote, 'Computer generated.');
  assert.equal((await settings({ token: staff.token })).body.success, false);
});

test('automatic generation: the default structure gives people with no payslip their first one, and the switches are honoured', async () => {
  const { generateDuePayslips, emailDuePayslips } = await import('../../src/jobs/payslipMailer.js');
  const draw = new Date(2027, 0, 5, 7, 0, 0); // 5 January 2027, the default draw day

  // default structure off: a new employee gets nothing (only people with an earlier payslip are carried forward)
  let result = await generateDuePayslips(draw);
  assert.equal((await payroll('', { token: newbie.token })).body.data.length, 0);
  assert.equal(result.generated, 1, 'the person with a December payslip is carried forward');

  // on: the new employee gets one from the structure
  await settings({ method: 'PATCH', token: admin.token, json: { payslip: { defaultStructure: { enabled: true, ...structure } } } });
  const draw2 = new Date(2027, 1, 5, 7, 0, 0);
  result = await generateDuePayslips(draw2);
  const first = (await payroll('', { token: newbie.token })).body.data;
  assert.equal(first.length, 1);
  assert.equal(first[0].earnings.basicDA, 28000);
  assert.equal(first[0].netPayable, 28000 + 11200 + 2500 + 3300 - 3360 - 200 - 1500);

  // auto-generate switched off: nothing is made
  await settings({ method: 'PATCH', token: admin.token, json: { payslip: { autoGenerate: false } } });
  assert.deepEqual(await generateDuePayslips(new Date(2027, 2, 5, 7, 0, 0)), { checked: 0, generated: 0 });
  // auto-email switched off: nothing is emailed
  assert.deepEqual(await emailDuePayslips(new Date(2027, 1, 5, 7, 0, 0)), { checked: 0, sent: 0 });
});

test('customizable lines: an Admin adds, renames and removes payslip lines in HR Settings; the Payroll form starts from them', async () => {
  const lines = [
    { key: 'basicDA', label: 'Basic Salary', kind: 'earning', defaultAmount: 30000 },
    { label: 'Conveyance Allowance', kind: 'earning', defaultAmount: 1600 },
    { key: 'pfEmployee', label: 'Provident Fund', kind: 'deduction', defaultAmount: 3600 },
    { label: 'Loan recovery', kind: 'deduction', defaultAmount: 2000 },
    { label: 'Gratuity (employer)', kind: 'employer', defaultAmount: 1500 }
  ];
  const saved = (await settings({ method: 'PATCH', token: admin.token, json: { payslip: { components: lines } } })).body;
  assert.equal(saved.success, true, saved.message);
  const stored = saved.data.payslip.components;
  assert.deepEqual(stored.map((c) => c.label), ['Basic Salary', 'Conveyance Allowance', 'Provident Fund', 'Loan recovery', 'Gratuity (employer)']);
  assert.equal(stored[1].key, 'c_conveyance_allowance', 'a new line gets an id from its name');

  const form = (await payroll('/form', { token: admin.token })).body.data;
  assert.deepEqual(form.components.map((c) => c.label), stored.map((c) => c.label), 'the form starts from the company\'s own lines');
  assert.equal(form.components[0].defaultAmount, 30000);
  assert.equal(form.latest, null);
  assert.equal((await payroll('/form', { token: staff.token })).body.success, false, 'only for the Admin who generates payslips');

  const bad = (await settings({ method: 'PATCH', token: admin.token, json: { payslip: { components: [{ label: 'Loan', kind: 'deduction' }] } } })).body;
  assert.equal(bad.success, false);
  assert.match(bad.message, /at least one earning/);
  assert.equal((await payroll('/form', { token: admin.token })).body.data.components.length, 5, 'a refused list changes nothing');
});

test('a payslip made from custom lines: totals worked out from them, lines stored, shown to the employee, employer lines not deducted', async () => {
  const lines = [
    { key: 'basicDA', label: 'Basic Salary', kind: 'earning', amount: 30000 },
    { key: 'c_conveyance_allowance', label: 'Conveyance Allowance', kind: 'earning', amount: 1600 },
    { key: 'c_festival_bonus', label: 'Festival Bonus', kind: 'earning', amount: 5000 }, // a line added for this one payslip only
    { key: 'pfEmployee', label: 'Provident Fund', kind: 'deduction', amount: 3600 },
    { key: 'c_loan_recovery', label: 'Loan recovery', kind: 'deduction', amount: 2000 },
    { key: 'c_gratuity', label: 'Gratuity (employer)', kind: 'employer', amount: 1500 }
  ];
  custom = await app.makeUser('Ops', { hrStatus: 'verified' });
  const made = (await payroll('', { method: 'POST', token: admin.token, json: { userId: String(custom.user._id), month: 11, year: 2026, lines } })).body;
  assert.equal(made.success, true, made.message);
  assert.equal(made.data.grossEarnings, 36600);
  assert.equal(made.data.totalDeductions, 5600);
  assert.equal(made.data.netPayable, 31000, 'the employer line is not deducted');
  assert.equal(made.data.netPayableWords, 'Thirty One Thousand Rupees Only');
  assert.equal(made.data.lines.length, 6);
  assert.equal(made.data.earnings.basicDA, 30000, 'the old fixed fields stay in step for the default lines');

  const mine = (await payroll('', { token: custom.token })).body.data.find((p) => p.month === 11);
  assert.deepEqual(mine.lines.map((l) => l.label), lines.map((l) => l.label));
  assert.equal(mine.lines[2].amount, 5000);

  const form = (await payroll(`/form?userId=${custom.user._id}`, { token: admin.token })).body.data;
  assert.equal(form.latest.lines.length, 6, 'the next payslip can start from the last one, custom lines included');

  const refused = (await payroll('', { method: 'POST', token: admin.token, json: { userId: String(custom.user._id), month: 10, year: 2026, lines: [{ label: 'Basic', kind: 'earning', amount: 100 }, { label: 'Tax', kind: 'deduction', amount: 900 }] } })).body;
  assert.equal(refused.success, false);
  assert.match(refused.message, /more than the earnings/);
});

test('old clients that send the fixed fields still work, and every payslip comes back with lines', async () => {
  const month = { userId: String(staff.user._id), month: 9, year: 2026 };
  const made = (await payroll('', { method: 'POST', token: admin.token, json: { ...month, earnings: { basicDA: 20000, hra: 5000, cca: 0, otherAllowances: 0 }, contributions: { pfEmployee: 1800, pfEmployer: 1800, esi: 0 }, deductions: { professionalTax: 200, incomeTax: 0, otherDeductions: 0 } } })).body;
  assert.equal(made.success, true, made.message);
  assert.equal(made.data.netPayable, 23000);
  const listed = (await payroll('', { token: staff.token })).body.data.find((p) => p.month === 9);
  assert.equal(listed.lines.find((l) => l.key === 'basicDA').amount, 20000);
  assert.equal(listed.lines.length, 10, 'converted to the ten standard lines');
});

test('the automatic job carries custom lines forward, and the default structure uses the company\'s lines', async () => {
  const { generateDuePayslips } = await import('../../src/jobs/payslipMailer.js');
  const fresh = await app.makeUser('Sales', { hrStatus: 'verified' });
  await settings({ method: 'PATCH', token: admin.token, json: { payslip: { autoGenerate: true, defaultStructure: { enabled: true } } } });
  const stored = (await settings({ token: admin.token })).body.data.payslip.components;
  assert.ok(stored.length >= 5, 'the custom lines from earlier are still the company\'s lines');
  const result = await generateDuePayslips(new Date(2027, 4, 5, 7, 0, 0));
  assert.ok(result.generated >= 1);
  const got = (await payroll('', { token: fresh.token })).body.data[0];
  assert.deepEqual(got.lines.map((l) => l.label), stored.map((c) => c.label), 'a new employee gets the company\'s lines with their default amounts');
  assert.equal(got.lines.find((l) => l.label === 'Basic Salary').amount, 30000);
  assert.equal(got.netPayable, 30000 + 1600 - 3600 - 2000);

  const carried = (await payroll('', { token: custom.token })).body.data.find((p) => p.month === 5 && p.year === 2027);
  assert.ok(carried, 'the employee with an earlier payslip got this month\'s');
  assert.ok(carried.lines.some((l) => l.label === 'Festival Bonus'), 'including the line that was added to their last payslip');
});
