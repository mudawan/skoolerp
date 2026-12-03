import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regPatterns, regSuggestions, defaultRegNo } from '../../src/utils/regNo';

const regs = ['1610', '1611', '1612', '720', 'BISE-M-104', 'BISE-M-105', 'BISE-F-116', 'bise-f-117', 'ABC', '', null];
const pats = regPatterns(regs);

test('each pattern is numbered separately; plain numbers are the most used', () => {
  assert.equal(pats[0].prefix, '');
  assert.equal(pats[0].last, '1612');
  assert.equal(pats[0].next, '1613');
  const m = pats.find((p) => p.prefix === 'BISE-M-')!;
  assert.equal(m.last, 'BISE-M-105'); assert.equal(m.next, 'BISE-M-106');
  const f = pats.find((p) => p.prefix.toLowerCase() === 'bise-f-')!;
  assert.equal(f.next, 'bise-f-118'); // case-insensitive pattern, stored casing of the highest
  assert.equal(pats.length, 3); // "ABC" and blanks have no number
});

test('default is the next number of the most used pattern', () => {
  assert.equal(defaultRegNo(pats), '1613');
  assert.equal(defaultRegNo([]), 'REG-1001');
});

test('suggestions follow what is typed', () => {
  assert.equal(regSuggestions(pats, '').length, 3);
  assert.deepEqual(regSuggestions(pats, 'bise-m-10').map((p) => p.next), ['BISE-M-106']);
  assert.deepEqual(regSuggestions(pats, 'BISE-M-').map((p) => p.next), ['BISE-M-106']);
  assert.equal(regSuggestions(pats, 'bise').length, 2);
  assert.deepEqual(regSuggestions(pats, '16').map((p) => p.next), ['1613']);
  assert.equal(regSuggestions(pats, 'xyz-1').length, 0);
  assert.equal(regSuggestions(pats, 'BISE-X-5').length, 0);
});

test('saving a new number moves only its own pattern', () => {
  const after = regPatterns([...regs, 'BISE-M-106']);
  assert.equal(after.find((p) => p.prefix === 'BISE-M-')!.next, 'BISE-M-107');
  assert.equal(after.find((p) => p.prefix === '')!.next, '1613');
});

test('zero padding is kept per pattern', () => {
  assert.equal(regPatterns(['0098', '0099']).find((p) => p.prefix === '')!.next, '0100');
  assert.equal(regPatterns(['A-009']).find((p) => p.prefix === 'A-')!.next, 'A-010');
});
