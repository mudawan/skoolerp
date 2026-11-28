import test from 'node:test';
import assert from 'node:assert/strict';
import { getStudentArrears, getArrearsByStudent } from '../../src/utils/feeMath';
import type { FeeVoucher } from '../../src/types';

// Build a carried-forward voucher chain like the app does: each voucher's net due
// holds its own charge plus the unpaid balance of the voucher before it.
interface M { month: string; charge: number; paid?: number; due?: string; open?: number }
function chain(studentId: string, months: M[], lastStatus: FeeVoucher['status'] = 'Issued'): FeeVoucher[] {
  let prev = 0;
  return months.map((m, i) => {
    const net = prev + m.charge;
    const paid = m.paid ?? 0;
    const last = i === months.length - 1;
    const v = {
      id: `v-${studentId}-${m.month}`, voucherNo: `FE-${m.month}`, studentId, month: m.month, classId: 'c',
      issueDate: `${m.month}-03`, dueDate: m.due ?? `${m.month}-10`, particulars: [], grossTotal: m.charge,
      discountTotal: 0, prevBalance: prev, lateFeeRate: 0, netDue: net, amountPaid: paid,
      status: last ? (paid > 0 && net - paid > 0 ? 'Partial' : lastStatus) : 'Carried',
      carryForwardMonth: last ? undefined : months[i + 1].month, createdDate: '',
    } as unknown as FeeVoucher;
    prev = net - paid;
    return v;
  });
}
const count = (v: FeeVoucher[], asOf: string) => getStudentArrears(v, v[0].studentId, asOf);

test('nothing paid: every past-due month counts', () => {
  const v = chain('a', ['01', '02', '03', '04', '05', '06'].map((m) => ({ month: `2026-${m}`, charge: 3000 })));
  assert.equal(count(v, '2026-07-15').arrearsMonths.length, 6);
});

test('6 months owed, 4 months paid on the latest voucher: streak is 2, not 6', () => {
  const ms: M[] = ['01', '02', '03', '04', '05', '06'].map((m) => ({ month: `2026-${m}`, charge: 3000 }));
  ms[5].paid = 12000; // 18000 owed, 12000 paid -> 6000 left = 2 months
  const a = count(chain('b', ms), '2026-07-15');
  assert.equal(a.outstanding, 6000);
  assert.deepEqual(a.arrearsMonths, ['2026-05', '2026-06']);
  assert.equal(a.oldestOpenMonth, '2026-05');
});

test('fully paid: no unpaid months', () => {
  const a = count(chain('c', [{ month: '2026-01', charge: 3000, paid: 3000 }]), '2026-02-15');
  assert.equal(a.arrearsMonths.length, 0);
  assert.equal(a.notYetDueMonths.length, 0);
});

test('reg 618: 9100 paid in Aug, 14600 in Oct -> Sep, Oct, Nov owed', () => {
  const v = chain('618', [
    { month: '2026-05', charge: 15900 }, { month: '2026-06', charge: 2600 }, { month: '2026-07', charge: 2600 },
    { month: '2026-08', charge: 2600, paid: 9100 }, { month: '2026-09', charge: 3550 },
    { month: '2026-10', charge: 2600, paid: 14600 }, { month: '2026-11', charge: 2600, due: '2026-11-10' },
  ]);
  const early = count(v, '2026-11-09'); // November not yet due
  assert.equal(early.outstanding, 8750);
  assert.deepEqual(early.arrearsMonths, ['2026-09', '2026-10']);
  assert.deepEqual(early.notYetDueMonths, ['2026-11']);
  assert.deepEqual(count(v, '2026-11-13').arrearsMonths, ['2026-09', '2026-10', '2026-11']);
  assert.equal(count(v, '2026-11-13').oldestOpenMonth, '2026-09');
});

test('second student: 40000 paid of 44650, 150 short on Oct counts as unpaid', () => {
  const v = chain('s2', [
    { month: '2026-05', charge: 17200 }, { month: '2026-06', charge: 4500 }, { month: '2026-07', charge: 4000 },
    { month: '2026-08', charge: 4500 }, { month: '2026-09', charge: 5450 }, { month: '2026-10', charge: 4500 },
    { month: '2026-11', charge: 4500, paid: 40000, due: '2026-11-15' },
  ]);
  const a = count(v, '2026-11-13');
  assert.equal(a.outstanding, 4650);
  assert.deepEqual(a.arrearsMonths, ['2026-10']);
  assert.equal(a.arrearsMonths.length, 1);
  assert.deepEqual(count(v, '2026-11-16').arrearsMonths, ['2026-10', '2026-11']);
});

test('opening balance on the first voucher belongs to the first month', () => {
  const v = chain('o', [{ month: '2026-01', charge: 3000 }, { month: '2026-02', charge: 3000, paid: 3000 }]);
  v[0].netDue = 8000; v[0].prevBalance = 5000; // opening arrears 5000
  v[1].prevBalance = 8000; v[1].netDue = 11000; v[1].amountPaid = 3000;
  const a = count(v, '2026-03-01');
  assert.equal(a.outstanding, 8000);
  assert.ok(a.arrearsMonths.includes('2026-01'));
});

test('reversed voucher is ignored', () => {
  const v = chain('r', [{ month: '2026-01', charge: 3000 }, { month: '2026-02', charge: 3000 }]);
  const rev = { ...v[1], id: 'rev', status: 'Reversed' } as FeeVoucher;
  const a = getStudentArrears([v[0], rev], 'r', '2026-03-01');
  assert.deepEqual(a.arrearsMonths, ['2026-01']);
});

test('getArrearsByStudent agrees with getStudentArrears', () => {
  const v = chain('m', [{ month: '2026-01', charge: 3000 }, { month: '2026-02', charge: 3000, paid: 3000 }]);
  assert.deepEqual(getArrearsByStudent(v, '2026-03-01').get('m')?.arrearsMonths, count(v, '2026-03-01').arrearsMonths);
});
