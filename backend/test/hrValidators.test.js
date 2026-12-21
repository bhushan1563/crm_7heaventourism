import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { aadhaarProblem, panProblem, mobileProblem, bloodGroupProblem } from '../src/utils/hrValidators.js';

// 234567890124 is Verhoeff-valid for the digits 23456789012 + check digit 4.
const VALID_AADHAAR = '234567890124';

test('aadhaarProblem: a genuine 12-digit, Verhoeff-valid number is accepted', () => {
  assert.equal(aadhaarProblem(VALID_AADHAAR), null);
  assert.equal(aadhaarProblem('2345 6789 0124'), null, 'spaces are ignored');
});

test('aadhaarProblem: wrong length, leading 0/1, and a bad check digit are all refused', () => {
  assert.match(aadhaarProblem('12345'), /12 digits/);
  assert.match(aadhaarProblem('1234567890123'), /12 digits/); // 13 digits
  assert.match(aadhaarProblem('023456789012'), /cannot start with 0 or 1/);
  assert.match(aadhaarProblem('123456789012'), /cannot start with 0 or 1/);
  assert.match(aadhaarProblem('234567890123'), /does not look valid/); // wrong check digit
  assert.match(aadhaarProblem(''), /12 digits/);
});

test('panProblem: the standard AAAAA9999A format, case-insensitively', () => {
  assert.equal(panProblem('ABCDE1234F'), null);
  assert.equal(panProblem('abcde1234f'), null);
  assert.match(panProblem('ABCDE1234'), /AAAAA9999A/);
  assert.match(panProblem('ABCD12345F'), /AAAAA9999A/);
  assert.match(panProblem(''), /AAAAA9999A/);
});

test('mobileProblem: a 10-digit Indian mobile starting 6-9, with +91/91/0 prefixes stripped', () => {
  assert.equal(mobileProblem('9876543210'), null);
  assert.equal(mobileProblem('+91 98765 43210'), null);
  assert.equal(mobileProblem('919876543210'), null);
  assert.equal(mobileProblem('09876543210'), null);
  assert.match(mobileProblem('5876543210'), /10-digit/); // must start 6-9
  assert.match(mobileProblem('98765'), /10-digit/);
  assert.match(mobileProblem(''), /10-digit/);
});

test('bloodGroupProblem: only the eight standard groups, case-insensitively', () => {
  for (const g of ['A+', 'a-', 'B+', 'b-', 'AB+', 'ab-', 'O+', 'o-']) assert.equal(bloodGroupProblem(g), null);
  assert.ok(bloodGroupProblem('C+'));
  assert.ok(bloodGroupProblem(''));
});
