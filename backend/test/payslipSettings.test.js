import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { cleanAmount, cleanStructure, cleanPayslipSettings, MAX_AMOUNT } from '../src/utils/payslipSettings.js';

const base = (over = {}) => ({ earnings: { basicDA: 30000, hra: 12000, cca: 0, otherAllowances: 0 }, contributions: { pfEmployee: 3600, pfEmployer: 3600, esi: 0 }, deductions: { professionalTax: 200, incomeTax: 0, otherDeductions: 0 }, ...over });

test('an amount is a non-negative number up to the limit, rounded to paise; blank means zero', () => {
  assert.deepEqual(cleanAmount('1234.567', 'HRA'), { value: 1234.57 });
  assert.deepEqual(cleanAmount('', 'HRA'), { value: 0 });
  assert.deepEqual(cleanAmount(undefined, 'HRA'), { value: 0 });
  assert.match(cleanAmount('abc', 'HRA').error, /must be a number/);
  assert.match(cleanAmount(-5, 'HRA').error, /cannot be negative/);
  assert.match(cleanAmount(MAX_AMOUNT + 1, 'PF (employee)').error, /too large/);
  assert.match(cleanAmount(58866699880, 'PF (employee)').error, /too large/, 'a pasted phone-number-sized figure is refused');
  assert.match(cleanAmount(Infinity, 'HRA').error, /must be a number/);
});

test('a salary structure is accepted when sensible, and refused when deductions exceed earnings', () => {
  const ok = cleanStructure(base());
  assert.equal(ok.error, undefined);
  assert.equal(ok.value.earnings.basicDA, 30000);
  const bad = cleanStructure(base({ contributions: { pfEmployee: 99999999, pfEmployer: 0, esi: 0 } }));
  assert.match(bad.error, /too large/);
  const more = cleanStructure(base({ deductions: { professionalTax: 0, incomeTax: 90000, otherDeductions: 0 } }));
  assert.match(more.error, /more than the earnings/);
});

test('the payslip settings: letterhead fields are trimmed and limited, an empty name or a bad email is refused', () => {
  const ok = cleanPayslipSettings({ company: { name: '  7Heaven  ', tagline: 't', address: 'a', phone: 'p', email: 'a@b.co', website: 'w' }, footerNote: 'Thanks', autoGenerate: 0, autoEmail: 1 });
  assert.equal(ok.value.company.name, '7Heaven');
  assert.equal(ok.value.autoGenerate, false);
  assert.equal(ok.value.autoEmail, true);
  assert.match(cleanPayslipSettings({ company: { name: '   ' } }).error, /company name/);
  assert.match(cleanPayslipSettings({ company: { name: 'X', email: 'not-an-email' } }).error, /email/);
  assert.ok(cleanPayslipSettings(null).error);
  assert.ok(cleanPayslipSettings([]).error);
  assert.equal(cleanPayslipSettings({ company: { name: 'X'.repeat(500) } }).value.company.name.length, 80);
});

test('property: whatever is typed, a cleaned structure never has a negative, NaN or oversized amount, and deductions never exceed earnings', () => {
  const messy = fc.oneof(fc.double({ noNaN: false }), fc.string(), fc.constant(null), fc.constant(undefined), fc.integer({ min: -1e12, max: 1e12 }));
  const group = (keys) => fc.record(Object.fromEntries(keys.map((k) => [k, messy])), { requiredKeys: [] });
  fc.assert(fc.property(
    fc.record({ earnings: group(['basicDA', 'hra', 'cca', 'otherAllowances']), contributions: group(['pfEmployee', 'pfEmployer', 'esi']), deductions: group(['professionalTax', 'incomeTax', 'otherDeductions']) }),
    (input) => {
      const r = cleanStructure(input);
      if (r.error) return typeof r.error === 'string' && r.error.length > 0;
      const all = [...Object.values(r.value.earnings), ...Object.values(r.value.contributions), ...Object.values(r.value.deductions)];
      const gross = Object.values(r.value.earnings).reduce((a, b) => a + b, 0);
      const taken = r.value.contributions.pfEmployee + Object.values(r.value.deductions).reduce((a, b) => a + b, 0);
      return all.every((n) => Number.isFinite(n) && n >= 0 && n <= MAX_AMOUNT) && taken <= gross;
    }
  ), { numRuns: 300 });
});

import { cleanComponents, cleanLines } from '../src/utils/payslipSettings.js';
import { DEFAULT_COMPONENTS, legacyFromLines, linesFromLegacy, linesOfPayslip, totalsFromLines } from '../src/utils/payslipLines.js';

test('old fixed-field payslips convert to lines and back without changing a rupee', () => {
  const old = { earnings: { basicDA: 28000, hra: 11200, cca: 2500, otherAllowances: 3300 }, contributions: { pfEmployee: 3360, pfEmployer: 3360, esi: 0 }, deductions: { professionalTax: 200, incomeTax: 1500, otherDeductions: 0 } };
  const lines = linesFromLegacy(old);
  assert.equal(lines.length, DEFAULT_COMPONENTS.length);
  assert.deepEqual(totalsFromLines(lines), { grossEarnings: 45000, totalDeductions: 5060, netPayable: 39940 }, 'the same totals the old payslip had');
  assert.deepEqual(legacyFromLines(lines), old);
  assert.deepEqual(linesOfPayslip({ ...old }).map((l) => l.amount), lines.map((l) => l.amount), 'a payslip with no lines is read through the old fields');
});

test('the company\'s lines: any names, add and remove, but each must be sensible', () => {
  const ok = cleanComponents([{ key: 'basicDA', label: 'Basic', kind: 'earning', defaultAmount: 30000 }, { label: 'Conveyance Allowance', kind: 'earning', defaultAmount: 1600 }, { label: 'Loan recovery', kind: 'deduction', defaultAmount: 2000 }, { label: 'Employer gratuity', kind: 'employer', defaultAmount: 1500 }]);
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.value.map((c) => c.key), ['basicDA', 'c_conveyance_allowance', 'c_loan_recovery', 'c_employer_gratuity']);
  assert.match(cleanComponents([{ label: 'Loan', kind: 'deduction' }]).error, /at least one earning/);
  assert.match(cleanComponents([{ label: 'Basic', kind: 'earning' }, { label: 'basic', kind: 'earning' }]).error, /two earning lines named/);
  assert.match(cleanComponents([{ label: '   ', kind: 'earning' }]).error, /needs a name/);
  assert.match(cleanComponents([{ label: 'X', kind: 'bonus' }]).error, /earning, a deduction or an employer/);
  assert.equal(cleanComponents([{ label: 'Basic', kind: 'earning', defaultAmount: 100 }, { label: 'Tax', kind: 'deduction', defaultAmount: 900 }]).error, undefined, 'the list itself is fine; the settings check rejects defaults whose deductions exceed earnings');
  assert.match(cleanPayslipSettings({ components: [{ label: 'Basic', kind: 'earning', defaultAmount: 100 }, { label: 'Tax', kind: 'deduction', defaultAmount: 900 }] }).error, /more than the earnings/);
  assert.match(cleanComponents('nope').error, /not understood/);
  assert.match(cleanComponents(Array.from({ length: 21 }, (_, i) => ({ label: `E${i}`, kind: 'earning' }))).error, /at most 20 earning/);
});

test('one payslip\'s lines are checked and its totals are worked out from them', () => {
  const r = cleanLines([{ label: 'Basic', kind: 'earning', amount: 30000 }, { label: 'Bonus', kind: 'earning', amount: '5000.555' }, { label: 'Loan recovery', kind: 'deduction', amount: 2000 }, { label: 'Gratuity', kind: 'employer', amount: 1500 }]);
  assert.equal(r.error, undefined);
  assert.deepEqual({ g: r.value.grossEarnings, d: r.value.totalDeductions, n: r.value.netPayable }, { g: 35000.56, d: 2000, n: 33000.56 });
  assert.match(cleanLines([]).error, /at least one line/);
  assert.match(cleanLines([{ label: 'Basic', kind: 'earning', amount: 1000 }, { label: 'Tax', kind: 'deduction', amount: 5000 }]).error, /more than the earnings/);
  assert.match(cleanLines([{ label: 'Basic', kind: 'earning', amount: -1 }]).error, /cannot be negative/);
  assert.match(cleanLines([{ label: 'Basic', kind: 'earning', amount: 58866699880 }]).error, /too large/);
});

test('property: whatever lines arrive, a cleaned payslip has finite non-negative amounts, deductions never above earnings, and net = gross - deductions', () => {
  const kind = fc.constantFrom('earning', 'deduction', 'employer', 'junk');
  const line = fc.record({ label: fc.oneof(fc.string({ maxLength: 50 }), fc.constantFrom('Basic', 'Bonus', 'Tax', '')), kind, amount: fc.oneof(fc.double({ noNaN: false }), fc.string({ maxLength: 8 }), fc.integer({ min: -1e9, max: 1e9 }), fc.constant(null)) });
  fc.assert(fc.property(fc.array(line, { maxLength: 30 }), (lines) => {
    const r = cleanLines(lines);
    if (r.error) return typeof r.error === 'string' && r.error.length > 0;
    const v = r.value;
    const ok = v.lines.every((l) => Number.isFinite(l.amount) && l.amount >= 0 && ['earning', 'deduction', 'employer'].includes(l.kind) && l.label.length > 0);
    const keys = new Set(v.lines.map((l) => l.key));
    return ok && keys.size === v.lines.length && v.totalDeductions <= v.grossEarnings && Math.abs(v.netPayable - (v.grossEarnings - v.totalDeductions)) < 0.011;
  }), { numRuns: 300 });
});
