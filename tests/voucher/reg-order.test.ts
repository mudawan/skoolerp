import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { compareRegNo } from '../../src/utils/feeMath';

// ---- Pure: registration-number order --------------------------------------------------------------
test('compareRegNo sorts numeric registration numbers numerically, then codes', () => {
  const input = ['1151', 'BISE-F-104', '720', '827', '99', 'BISE-F-105'];
  const copy = [...input];
  const sorted = [...input].sort(compareRegNo);
  assert.deepEqual(sorted, ['99', '720', '827', '1151', 'BISE-F-104', 'BISE-F-105']);
  assert.deepEqual(input, copy, 'input list is not modified');
});

test('PDF export order: vouchers follow their student registration number, not their list order', () => {
  const students = new Map([['sA', { regNo: '1151' }], ['sB', { regNo: '720' }], ['sC', { regNo: 'BISE-F-104' }]]);
  const vouchers = [{ id: 'v1', studentId: 'sC' }, { id: 'v2', studentId: 'sA' }, { id: 'v3', studentId: 'sB' }];
  const ordered = [...vouchers].sort((a, b) => compareRegNo(students.get(a.studentId)!.regNo, students.get(b.studentId)!.regNo));
  assert.deepEqual(ordered.map((v) => v.id), ['v3', 'v2', 'v1']);
});

// ---- Real PostgreSQL: numbers are issued in registration order ------------------------------------
// Run with:  TEST_DATABASE_URL=postgres://user@host:port/db npm run test:bank   (skipped otherwise)
const URL = process.env.TEST_DATABASE_URL;
const skip = !URL;
if (URL) process.env.DATABASE_URL = URL;
const I = 'inst-regorder-test';
let dbService: any, sortForNumbering: any, pool: any;

before(async () => {
  if (skip) return;
  ({ dbService } = await import('../../server/db'));
  ({ sortForNumbering } = await import('../../server/voucher-numbering'));
  await dbService.init();
  pool = dbService.pgPool;
  await pool.query(`DELETE FROM institutions WHERE id = $1`, [I]);
  await pool.query(`INSERT INTO institutions (id, name, code) VALUES ($1,'Reg Order Test','REGORDER')`, [I]);
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'C')`, [`${I}-c`, I]);
  // Names ascend A..D while registration numbers are deliberately NOT in the same order.
  const rows: [string, string, string][] = [['sa', 'Alice', '1151'], ['sb', 'Bella', '720'], ['sc', 'Carla', 'BISE-F-104'], ['sd', 'Dina', '827']];
  for (const [id, name, reg] of rows)
    await pool.query(`INSERT INTO students (id, institution_id, name, reg_no, father_name, class_id, status) VALUES ($1,$2,$3,$4,'F',$5,'Active')`, [id, I, name, reg, `${I}-c`]);
});

after(async () => {
  if (skip) return;
  await pool.query(`DELETE FROM institutions WHERE id = $1`, [I]);
  await pool.end();
});

test('voucher numbers follow registration order even when students arrive in name order', { skip }, async () => {
  const pending = ['sa', 'sb', 'sc', 'sd'].map((s) => ({ id: `v-${s}`, studentId: s, month: '2026-12' })); // name order
  let numbered: { studentId: string; voucherNo: string }[] = [];
  await dbService.runVoucherTransaction(I, { months: ['2026-12'], voucherIds: [] }, async (_locked: any, helpers: any) => {
    const ordered = await sortForNumbering(helpers.client, I, pending, (p: any) => p.studentId, (p: any) => p.month);
    const nums = await helpers.mintDocumentNumberBlock('FE', '2026', ordered.length);
    numbered = ordered.map((p: any, i: number) => ({ studentId: p.studentId, voucherNo: nums[i] }));
    return { writes: {}, result: null };
  });
  assert.deepEqual(numbered.map((n) => n.studentId), ['sb', 'sd', 'sa', 'sc'], '720, 827, 1151, BISE-F-104');
  const nos = numbered.map((n) => n.voucherNo);
  assert.deepEqual([...nos].sort(), nos, 'numbers ascend in that order');
});
