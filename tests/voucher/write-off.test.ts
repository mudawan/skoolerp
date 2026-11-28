import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getStudentArrears, applyUndoCarryForward, restoreVouchersAbsorbedByDeleted, recalculateVoucherChain } from '../../src/utils/feeMath';
import { planWriteOff, planReverseWriteOff } from '../../src/utils/writeOff';

const mk = (id: string, month: string, net: number, paid: number, status: string, extra: any = {}) =>
  ({
    id, voucherNo: id, studentId: 's1', month, classId: 'c', issueDate: '', dueDate: '', createdDate: `${month}-05`,
    particulars: [{ kind: 'Tuition', label: 'Tuition Fee', amount: net }],
    grossTotal: net, discountTotal: 0, prevBalance: 0, lateFeeRate: 0, roundingMultiple: 1,
    netDue: net, amountPaid: paid, status, ...extra,
  }) as any;

test('write-off closes every open voucher, clears arrears, keeps amounts, and tags with the write-off id', () => {
  const list = [mk('aug', '2026-08', 3000, 0, 'Carried', { carryForwardMonth: '2026-09' }), mk('oct', '2026-10', 2000, 500, 'Partial')];
  const r = planWriteOff(list, 's1', '2026-11', 'wo1');
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.plan.outstanding, 4500);
  assert.equal(r.plan.sources.length, 2);
  const after = list.map((v) => r.plan.updated.find((u) => u.id === v.id) || v);
  assert.equal(getStudentArrears(after, 's1').outstanding, 0);
  assert.ok(after.every((v: any) => v.writeOffId === 'wo1' && v.status === 'Carried'));
  assert.equal(after.find((v: any) => v.id === 'aug')!.carryForwardMonth, '2026-09', 'already-carried keeps its carry month');
  assert.equal(after.find((v: any) => v.id === 'oct')!.carryForwardMonth, '2026-11');
});

test('write-off refused when nothing is owed', () => {
  assert.equal(planWriteOff([mk('a', '2026-08', 100, 100, 'Paid')], 's1', '2026-11', 'x').ok, false);
});

test('reversal restores the exact earlier state', () => {
  const list = [mk('aug', '2026-08', 3000, 0, 'Carried', { carryForwardMonth: '2026-09', carriedLateFine: 100 }), mk('oct', '2026-10', 2000, 500, 'Partial')];
  const w = planWriteOff(list, 's1', '2026-11', 'wo1');
  assert.ok(w.ok);
  if (!w.ok) return;
  const after = list.map((v) => w.plan.updated.find((u) => u.id === v.id) || v);
  const rec: any = { id: 'wo1', writeOffNo: 'WO2026-000001', studentId: 's1', month: '2026-11', date: '2026-11-19', amount: 4500, reason: 'x', sources: w.plan.sources };
  const rev = planReverseWriteOff(after, rec);
  assert.ok(rev.ok);
  if (!rev.ok) return;
  const restored = after.map((v: any) => rev.restored.find((u) => u.id === v.id) || v);
  for (const orig of list) {
    const now: any = restored.find((v: any) => v.id === orig.id);
    assert.equal(now.status, orig.status);
    assert.equal(now.carryForwardMonth, orig.carryForwardMonth);
    assert.equal(now.carriedLateFine, orig.carriedLateFine);
    assert.equal(now.writeOffId, undefined);
  }
  assert.equal(getStudentArrears(restored, 's1').outstanding, getStudentArrears(list, 's1').outstanding);
});

test('reversal refused when already reversed or a later voucher exists', () => {
  const rec: any = { id: 'wo1', writeOffNo: 'WO1', studentId: 's1', month: '2026-11', date: '2026-11-19', amount: 1, reason: 'x', sources: [] };
  assert.equal(planReverseWriteOff([], { ...rec, reversedAt: 'now' }).ok, false);
  const later = mk('dec', '2026-12', 100, 0, 'Issued', { createdDate: '2026-12-01' });
  assert.equal(planReverseWriteOff([later], rec).ok, false);
});

test('a written-off voucher cannot be un-carried from the voucher screen', () => {
  const r = applyUndoCarryForward([mk('aug', '2026-08', 3000, 0, 'Carried', { writeOffId: 'wo1', carryForwardMonth: '2026-11' })], 'aug');
  assert.equal(r.ok, false);
});

test('deleting a voucher restores the vouchers carried into its month (not write-off ones)', () => {
  const aug = mk('aug', '2026-08', 3000, 1000, 'Carried', { carryForwardMonth: '2026-11', carriedLateFine: 50 });
  const sep = mk('sep', '2026-09', 3000, 0, 'Carried', { carryForwardMonth: '2026-10' });
  const wo = mk('jul', '2026-07', 900, 0, 'Carried', { carryForwardMonth: '2026-11', writeOffId: 'wo1' });
  const out = restoreVouchersAbsorbedByDeleted([aug, sep, wo], [mk('nov', '2026-11', 1, 0, 'Issued')]);
  assert.equal(out[0].status, 'Partial');
  assert.equal(out[0].carryForwardMonth, undefined);
  assert.equal(out[0].carriedLateFine, undefined);
  assert.equal(out[1], sep);
  assert.equal(out[2], wo);
});

test('chain recalculation re-points a dangling Carried voucher at the voucher that absorbs it', () => {
  const aug = mk('aug', '2026-08', 3000, 0, 'Carried', { carryForwardMonth: '2026-09' }); // Sep never generated
  const nov = mk('nov', '2026-11', 2000, 0, 'Issued', { prevBalance: 0 });
  const out = recalculateVoucherChain([aug, nov], ['s1'], { roundingEnabled: false, roundingMultiple: 1 });
  const a: any = out.find((v: any) => v.id === 'aug');
  assert.equal(a.carryForwardMonth, '2026-11');
  assert.equal(getStudentArrears(out, 's1').outstanding, 5000, 'counted once, in November');
});
