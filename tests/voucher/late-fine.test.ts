import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCarryForward, getAppliedFineAmount } from '../../src/utils/feeMath';

// A late fine of 0 is a real value ("no late fine"), never a missing one to be replaced by a default.
const policy = { roundingEnabled: true, roundingMultiple: 10 };
const mk = (lateFeeRate: number) =>
  ({
    id: 'oct', voucherNo: 'V1', studentId: 's1', month: '2026-10', classId: 'c', issueDate: '', dueDate: '',
    particulars: [{ kind: 'Tuition', label: 'Tuition Fee', amount: 1000 }],
    grossTotal: 1000, discountTotal: 0, prevBalance: 0, lateFeeRate, roundingMultiple: 10,
    netDue: 1000, amountPaid: 0, status: 'Issued',
  }) as any;

test('payable after due date equals net due when the voucher late fine is 0', () => {
  const v = mk(0);
  assert.equal(getAppliedFineAmount(v, 1), 0);
  assert.equal(v.netDue + getAppliedFineAmount(v, 1), 1000);
});

test('a stored late fine is added after the due date, rounded up to the multiple', () => {
  assert.equal(getAppliedFineAmount(mk(205), 1), 210);
});

test('the fine rounds to the voucher own multiple; the school setting is only a fallback for a voucher without one', () => {
  assert.equal(getAppliedFineAmount({ ...mk(205), roundingMultiple: 50 } as any, 10), 250, 'voucher multiple wins');
  assert.equal(getAppliedFineAmount({ ...mk(205), roundingMultiple: undefined } as any, 100), 300, 'falls back to the supplied setting, not a hardcoded 10');
});

const carry = (rate: number, extra: any = {}) =>
  applyCarryForward([mk(rate)], {
    voucherId: 'oct', targetMonth: '2026-11', addLateFine: true, defaultLateFeeRate: 500, policy,
    student: { classId: 'c', firstBillingMonth: '2026-01' }, settingsDueDate: '', newVoucherId: () => 'n', ...extra,
  } as any);

test('carry forward with no custom amount uses the voucher own rate, even when it is 0', () => {
  const r = carry(0);
  assert.ok(r.ok);
  assert.equal(r.fineApplied, 0, 'voucher rate 0 must not be replaced by the school default');
});

test('carry forward falls back to the school default only when the voucher has no rate', () => {
  const noRate = { ...mk(0), lateFeeRate: undefined } as any;
  const r = applyCarryForward([noRate], {
    voucherId: 'oct', targetMonth: '2026-11', addLateFine: true, defaultLateFeeRate: 500, policy,
    student: { classId: 'c', firstBillingMonth: '2026-01' }, settingsDueDate: '', newVoucherId: () => 'n',
  } as any);
  assert.equal(r.fineApplied, 500);
});

test('an explicit custom fine of 0 is honoured', () => {
  assert.equal(carry(500, { customFineAmount: 0 }).fineApplied, 0);
});
