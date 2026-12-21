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
