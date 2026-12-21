import { startDbApp } from './helpers-db.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Payslip settings (HR Settings): the letterhead, the automatic-generation switches and the default salary structure -
// saved by an Admin, used by the automatic monthly job, and delivered to employees with their own payslips.

let app;
let admin;
let staff;
let newbie;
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
