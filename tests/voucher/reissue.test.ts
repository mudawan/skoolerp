import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeReissue, diffParticulars } from '../../src/utils/feeMath';

const student: any = { id: 's1', regNo: '1', name: 'A', classId: 'c', monthlyDiscount: 0, firstBillingMonth: '2026-01' };
const cls: any = { id: 'c', name: 'Class 1' };
const tpl = (amount: number): any[] => [{ id: 't1', kind: 'Tuition', label: 'Tuition Fee', defaultAmount: amount, sortOrder: 1, classId: 'c' }];

const voucher = (id: string, month: string, tuition: number, paid: number, status: string, extra: any = {}): any => ({
  id, voucherNo: id, studentId: 's1', month, classId: 'c', issueDate: '', dueDate: '', lateFeeRate: 0, roundingMultiple: 10,
  particulars: [{ kind: 'Tuition', label: 'Tuition Fee', amount: tuition }],
  grossTotal: tuition, discountTotal: 0, prevBalance: 0, netDue: tuition, amountPaid: paid, status, ...extra,
});

const run = (vouchers: any[], id: string, amount = 3000, over: any = {}) =>
  computeReissue({
    voucher: vouchers.find((v) => v.id === id), vouchers, transactions: [], student, schoolClass: cls,
    templates: tpl(amount), assignments: [], stops: [], roundingEnabled: true, roundingMultiple: 10, transportRoundingMultiple: 10, ...over,
  });

const ok = (r: any) => { assert.ok(r.ok, r.error); return r; };

test('a changed fee shows the new amounts and is the only voucher changed', () => {
  const r = ok(run([voucher('oct', '2026-10', 2000, 0, 'Issued')], 'oct', 3000));
  assert.equal(r.before.netDue, 2000);
  assert.equal(r.after.netDue, 3000);
  assert.deepEqual(r.changed.map((v: any) => v.id), ['oct']);
});

test('a voucher that already matches the settings produces no change', () => {
  // Store exactly what a rebuild produces, then rebuild again.
  const first = ok(run([voucher('oct', '2026-10', 2000, 0, 'Issued')], 'oct', 3000));
  const again = ok(run([first.after], 'oct', 3000));
  assert.equal(again.changed.length, 0);
  assert.equal(again.fingerprint, ok(run([first.after], 'oct', 3000)).fingerprint);
});

test('manual edits are replaced by the rebuilt line items', () => {
  const edited = voucher('oct', '2026-10', 3000, 0, 'Issued', {
    particulars: [{ kind: 'Tuition', label: 'Tuition Fee', amount: 3000 }, { kind: 'Flex4', label: 'Other', amount: 500 }],
    grossTotal: 3500, netDue: 3500,
  });
  const r = ok(run([edited], 'oct', 3000));
  assert.equal(r.after.netDue, 3000);
  assert.equal(r.after.particulars.find((p: any) => p.kind === 'Flex4').amount, 0);
});

test('payments are kept and the status follows the new amount', () => {
  const partial = ok(run([voucher('oct', '2026-10', 2000, 1000, 'Partial')], 'oct', 3000));
  assert.equal(partial.after.amountPaid, 1000);
  assert.equal(partial.after.status, 'Partial');
  const nowPaid = ok(run([voucher('oct', '2026-10', 3000, 1000, 'Partial')], 'oct', 900));
  assert.equal(nowPaid.after.amountPaid, 1000);
  assert.equal(nowPaid.after.status, 'Paid');
});

test('a later voucher affected by the change is part of what would be written', () => {
  const oct = voucher('oct', '2026-10', 2000, 2500, 'Paid'); // overpaid 500 -> advance credit in November
  const nov = voucher('nov', '2026-11', 3000, 0, 'Issued', { prevBalance: -500, netDue: 2500, grossTotal: 3000 });
  const r = ok(run([oct, nov], 'oct', 3000));
  // October now owes 500, and November exists, so the engine carries that balance into November.
  assert.equal(r.after.status, 'Carried');
  const novAfter = r.changed.find((v: any) => v.id === 'nov');
  assert.ok(novAfter, 'November is recalculated');
  assert.equal(novAfter.prevBalance, 500);
});

test('reissue is refused for carried, reversed, admission, late-fine payments and unknown students', () => {
  assert.match((run([voucher('a', '2026-10', 3000, 0, 'Carried')], 'a', 3000, {}) as any).error, /carried forward/);
  assert.match((run([voucher('a', '2026-10', 3000, 0, 'Reversed')], 'a') as any).error, /reversed/);
  assert.match((run([voucher('a', '2026-10', 3000, 0, 'Issued', { voucherType: 'Admission' })], 'a') as any).error, /Admission/);
  assert.match((run([voucher('a', '2026-10', 3000, 0, 'Issued')], 'a', 3000, { transactions: [{ voucherId: 'a', fineAdded: 200 }] }) as any).error, /late fine/);
  assert.match((run([voucher('a', '2026-10', 3000, 0, 'Issued')], 'a', 3000, { student: undefined }) as any).error, /Student not found/);
});

test('the fingerprint is stable for the same result and changes when the result changes', () => {
  const v = [voucher('oct', '2026-10', 2000, 0, 'Issued')];
  const a = ok(run(v, 'oct', 3000)).fingerprint;
  assert.equal(ok(run(v, 'oct', 3000)).fingerprint, a);
  assert.notEqual(ok(run(v, 'oct', 3500)).fingerprint, a, 'a different fee gives a different fingerprint');
});

test('diffParticulars: same / changed / added / removed, in a readable order', () => {
  const T = (label: string, amount: number, kind = 'Tuition') => ({ kind, label, amount }) as any;
  const rows = diffParticulars(
    [T('Tuition Fee', 2000), T('Exam Fee', 100, 'Flex3'), T('Old Fee', 50, 'Flex4')],
    [T('Tuition Fee', 3000), T('Exam Fee', 100, 'Flex3'), T('Transport Fee', 400, 'Transport')]
  );
  assert.deepEqual(rows.map((r) => [r.label, r.state]), [
    ['Tuition Fee', 'changed'],
    ['Exam Fee', 'same'],
    ['Transport Fee', 'added'],
    ['Old Fee', 'removed'],
  ]);
  assert.equal(rows[0].before, 2000);
  assert.equal(rows[0].after, 3000);
  assert.equal(rows[2].before, undefined);
  assert.equal(rows[3].after, undefined);
});

test('diffParticulars matches repeated lines one to one', () => {
  const F = (amount: number) => ({ kind: 'Fine', label: 'Fine', amount }) as any;
  const rows = diffParticulars([F(100), F(200)], [F(100), F(250)]);
  assert.deepEqual(rows.map((r) => r.state), ['same', 'changed']);
});

// ---- Active month vs historical months ------------------------------------------------------------
const withFlex = (tuition: number, flex: number): any[] => [
  ...tpl(tuition),
  { id: 't2', kind: 'Flex4', label: 'Other', defaultAmount: flex, sortOrder: 7, studentId: 's1', month: '2026-10' },
];

test('active month: rebuilt completely, so a new tuition is picked up', () => {
  const r = ok(run([voucher('oct', '2026-10', 2000, 0, 'Issued')], 'oct', 3000, { templates: withFlex(3000, 600), activeMonth: '2026-10' }));
  assert.equal(r.after.particulars.find((p: any) => p.kind === 'Tuition').amount, 3000);
  assert.equal(r.after.particulars.find((p: any) => p.kind === 'Flex4').amount, 600);
  assert.equal(r.after.netDue, 3600);
});

test('another month: tuition stays as issued, only Flex 1-4 are taken afresh', () => {
  const r = ok(run([voucher('oct', '2026-10', 2000, 0, 'Issued')], 'oct', 3000, { templates: withFlex(3000, 600), activeMonth: '2026-11' }));
  assert.equal(r.after.particulars.find((p: any) => p.kind === 'Tuition').amount, 2000);
  assert.equal(r.after.particulars.find((p: any) => p.kind === 'Flex4').amount, 600);
  assert.equal(r.after.grossTotal, 2600);
  assert.equal(r.after.netDue, 2600);
});

test('another month: a Flex line that is gone from the template is removed, the other lines are untouched', () => {
  const had = voucher('oct', '2026-10', 2000, 0, 'Issued', {
    particulars: [{ kind: 'Tuition', label: 'Tuition Fee', amount: 2000 }, { kind: 'Flex4', label: 'Other', amount: 500 }],
    grossTotal: 2500, netDue: 2500,
  });
  const r = ok(run([had], 'oct', 3000, { activeMonth: '2026-11' }));
  assert.equal(r.after.particulars.find((p: any) => p.kind === 'Tuition').amount, 2000);
  assert.equal(r.after.netDue, 2000);
});

test('no active month given: behaves as a complete rebuild', () => {
  const r = ok(run([voucher('oct', '2026-10', 2000, 0, 'Issued')], 'oct', 3000));
  assert.equal(r.after.netDue, 3000);
});

// ---- Which template rows are stored -----------------------------------------------------------------
import { shouldStoreTemplateRow } from '../../src/utils/feeMath';
test('template save: Flex rows always, other rows only when they differ from what they inherit', () => {
  const row = (kind: string, label: string, amt: number, inh: number, inhLabel = 'Tuition Fee'): any =>
    ({ kind, label, defaultAmount: amt, inheritedAmount: inh, inheritedLabel: inhLabel });
  assert.equal(shouldStoreTemplateRow(row('Tuition', 'Tuition Fee', 3000, 3000)), false, 'copy of the class fee is not stored');
  assert.equal(shouldStoreTemplateRow(row('Tuition', 'Tuition Fee', 2500, 3000)), true, 'a real tuition override is kept');
  assert.equal(shouldStoreTemplateRow(row('Tuition', 'School Fee', 3000, 3000)), true, 'a renamed row is kept');
  assert.equal(shouldStoreTemplateRow(row('Discount', 'Tuition Fee', 0, 0)), false);
  assert.equal(shouldStoreTemplateRow(row('Flex2', 'Registration Fee', 0, 0, 'Registration Fee')), true, 'Flex rows are always stored');
});
