import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords } from '../src/utils/numberWords.js';

test('a rupee amount is written out in words, Indian numbering', () => {
  assert.equal(amountInWords(0), 'Zero Rupees Only');
  assert.equal(amountInWords(7), 'Seven Rupees Only');
  assert.equal(amountInWords(100), 'One Hundred Rupees Only');
  assert.equal(amountInWords(125700), 'One Lakh Twenty Five Thousand Seven Hundred Rupees Only');
  assert.equal(amountInWords(2500000), 'Twenty Five Lakh Rupees Only');
  assert.equal(amountInWords(10000000), 'One Crore Rupees Only');
  assert.equal(amountInWords(12345678), 'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees Only');
});

test('fractional and negative amounts are rounded and treated as positive', () => {
  assert.equal(amountInWords(99.6), 'One Hundred Rupees Only');
  assert.equal(amountInWords(-500), 'Five Hundred Rupees Only');
});

test('whatever is passed in, it never throws', () => {
  for (const value of [null, undefined, '', 'nope', NaN, Infinity, {}, []]) {
    assert.equal(amountInWords(value), 'Zero Rupees Only', JSON.stringify(value));
  }
});
