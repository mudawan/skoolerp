import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyCarryForward, applyUndoCarryForward } from '../../src/utils/feeMath';

// ---- Pure rule tests (no database) -----------------------------------------------------------
const policy = { roundingEnabled: true, roundingMultiple: 10 };
const mk = (id: string, month: string, net: number, paid: number, status: string, extra: any = {}) =>
  ({
    id, voucherNo: id, studentId: 's1', month, classId: 'c', issueDate: '', dueDate: '',
    particulars: [{ kind: 'Tuition', label: 'Tuition Fee', amount: net }],
    grossTotal: net, discountTotal: 0, prevBalance: 0, lateFeeRate: 500, roundingMultiple: 10,
    netDue: net, amountPaid: paid, status, ...extra,
  }) as any;

test('undo restores Issued and clears carry metadata; earlier overpaid voucher is untouched', () => {
  const sept = mk('sep', '2026-09', 3550, 4950, 'Paid'); // overpaid: the original bug trigger
  const oct = mk('oct', '2026-10', 1200, 0, 'Carried', { carryForwardMonth: '2026-11', carriedLateFine: 500 });
  const r = applyUndoCarryForward([sept, oct], 'oct');
  assert.ok(r.ok);
  assert.equal(r.voucher!.status, 'Issued');
  assert.equal(r.voucher!.carryForwardMonth, undefined);
  assert.equal(r.voucher!.carriedLateFine, undefined);
  assert.equal(r.voucher!.netDue, 1200);
  assert.equal(r.list.find((v: any) => v.id === 'sep'), sept, 'September is the same object: not rewritten');
});

test('undo restores Partial when something was paid', () => {
  const r = applyUndoCarryForward([mk('oct', '2026-10', 3000, 1000, 'Carried', { carryForwardMonth: '2026-11' })], 'oct');
  assert.equal(r.voucher!.status, 'Partial');
});

test('undo is refused when not Carried, missing, or a later voucher exists', () => {
  assert.equal(applyUndoCarryForward([mk('oct', '2026-10', 3000, 0, 'Issued')], 'oct').ok, false);
  assert.equal(applyUndoCarryForward([], 'nope').ok, false);
  const withLater = [mk('oct', '2026-10', 3000, 0, 'Carried'), mk('nov', '2026-11', 3500, 0, 'Issued')];
  assert.equal(applyUndoCarryForward(withLater, 'oct').ok, false);
  const laterReversed = [mk('oct', '2026-10', 3000, 0, 'Carried'), mk('nov', '2026-11', 3500, 0, 'Reversed')];
  assert.equal(applyUndoCarryForward(laterReversed, 'oct').ok, true, 'a reversed later voucher does not block');
});

test('carry then undo returns to the pre-carry voucher values', () => {
  const oct = mk('oct', '2026-10', 3000, 0, 'Issued');
  const c = applyCarryForward([oct], {
    voucherId: 'oct', targetMonth: '2026-11', addLateFine: true, customFineAmount: 500, defaultLateFeeRate: 500,
    policy, student: { classId: 'c', firstBillingMonth: '2026-01' }, settingsDueDate: '', newVoucherId: () => 'n',
  } as any);
  assert.ok(c.ok);
  const u = applyUndoCarryForward(c.list as any, 'oct');
  assert.ok(u.ok);
  assert.deepEqual(
    { s: u.voucher!.status, n: u.voucher!.netDue, p: u.voucher!.amountPaid, cm: u.voucher!.carryForwardMonth, cf: u.voucher!.carriedLateFine },
    { s: 'Issued', n: 3000, p: 0, cm: undefined, cf: undefined }
  );
});

// ---- Real PostgreSQL: the server transaction is all-or-nothing --------------------------------
// Run with:  TEST_DATABASE_URL=postgres://user@host:port/db npm run test:bank   (skipped otherwise)
const URL = process.env.TEST_DATABASE_URL;
const skip = !URL;
if (URL) process.env.DATABASE_URL = URL;
const I = 'inst-undo-test';
let dbService: any, undoCarryForwardAtomic: any, pool: any;

before(async () => {
  if (skip) return;
  ({ dbService } = await import('../../server/db'));
  ({ undoCarryForwardAtomic } = await import('../../server/undo-carry-forward'));
  await dbService.init();
  pool = dbService.pgPool;
  await pool.query(`DELETE FROM institutions WHERE id = $1`, [I]);
  await pool.query(`INSERT INTO institutions (id, name, code) VALUES ($1,'Undo Test','UNDOTEST')`, [I]);
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'C')`, [`${I}-c`, I]);
  const stu = async (id: string) =>
    pool.query(`INSERT INTO students (id, institution_id, name, reg_no, father_name, class_id, status) VALUES ($1,$2,$1,$1,'F',$3,'Active')`, [id, I, `${I}-c`]);
  const v = async (id: string, student: string, month: string, net: number, paid: number, status: string, cfm: string | null = null, fine: number | null = null) =>
    pool.query(
      `INSERT INTO vouchers (id, institution_id, voucher_no, student_id, month, net_due, amount_paid, status, carry_forward_month, carried_late_fine)
       VALUES ($1,$2,$1,$3,$4,$5,$6,$7,$8,$9)`, [id, I, student, month, net, paid, status, cfm, fine]);
  for (const s of ['a', 'b', 'c']) await stu(s);
  // a: overpaid September (the original failure) + carried October
  await v('a-sep', 'a', '2026-09', 3550, 4950, 'Paid');
  await v('a-oct', 'a', '2026-10', 1200, 0, 'Carried', '2026-11', 500);
  // b: carried October, fine
  await v('b-oct', 'b', '2026-10', 2600, 0, 'Carried', '2026-11', 500);
  // c: carried October but a November voucher already exists -> cannot be undone
  await v('c-oct', 'c', '2026-10', 3000, 0, 'Carried', '2026-11', 500);
  await v('c-nov', 'c', '2026-11', 3500, 0, 'Issued');
});

after(async () => {
  if (skip) return;
  await pool.query(`DELETE FROM institutions WHERE id = $1`, [I]);
  await pool.end();
});

const row = async (id: string) => (await pool.query(`SELECT status, carry_forward_month, carried_late_fine FROM vouchers WHERE id=$1`, [id])).rows[0];
const T = { skip };

test('a batch with one invalid voucher changes nothing (strictly atomic)', T, async () => {
  await assert.rejects(() => undoCarryForwardAtomic(dbService, I, ['a-oct', 'b-oct', 'c-oct']), /subsequent voucher/);
  for (const id of ['a-oct', 'b-oct', 'c-oct']) assert.equal((await row(id)).status, 'Carried', `${id} untouched`);
});

test('a valid batch restores every voucher, even when an earlier voucher is overpaid', T, async () => {
  const restored = await undoCarryForwardAtomic(dbService, I, ['a-oct', 'b-oct']);
  assert.equal(restored.length, 2);
  for (const id of ['a-oct', 'b-oct']) {
    const r = await row(id);
    assert.equal(r.status, 'Issued');
    assert.equal(r.carry_forward_month, null);
    assert.equal(r.carried_late_fine, null);
  }
  const sep = (await pool.query(`SELECT amount_paid, status FROM vouchers WHERE id='a-sep'`)).rows[0];
  assert.equal(Number(sep.amount_paid), 4950);
  assert.equal(sep.status, 'Paid');
});

test('locked November (where the balance was carried) blocks the whole batch', T, async () => {
  await pool.query(`UPDATE vouchers SET status='Carried', carry_forward_month='2026-11', carried_late_fine=500 WHERE id IN ('a-oct','b-oct')`);
  await pool.query(`INSERT INTO locked_months (institution_id, month, locked_at) VALUES ($1,'2026-11',NOW())`, [I]);
  await assert.rejects(() => undoCarryForwardAtomic(dbService, I, ['a-oct', 'b-oct']), /locked/);
  for (const id of ['a-oct', 'b-oct']) assert.equal((await row(id)).status, 'Carried');
  await pool.query(`DELETE FROM locked_months WHERE institution_id=$1`, [I]);
});

test('an unknown voucher id fails the batch and nothing changes', T, async () => {
  await assert.rejects(() => undoCarryForwardAtomic(dbService, I, ['a-oct', 'does-not-exist']), /not found/);
  assert.equal((await row('a-oct')).status, 'Carried');
});
