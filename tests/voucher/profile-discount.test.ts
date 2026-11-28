import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateStudentVoucherPreview, sanitizeTemplates } from '../../src/utils/feeMath';

const cls: any = { id: 'c', name: 'Class 1', monthlyFee: 4000 };
const student = (discount: number): any => ({
  id: 's1', regNo: 'BISE-M-140', name: 'A', classId: 'c', status: 'Active', monthlyDiscount: discount, firstBillingMonth: '2026-01',
});
const base: any[] = [
  { id: 't1', kind: 'Tuition', label: 'Tuition Fee', defaultAmount: 4000, sortOrder: 1 },
  { id: 'td', kind: 'Discount', label: 'Discount in Fee', defaultAmount: 0, sortOrder: 9 },
];
const stale: any[] = [
  ...base,
  { id: 'ts', kind: 'Discount', label: 'Discount in Fee', defaultAmount: 1600, sortOrder: 9, studentId: 's1', month: '2026-11' },
  { id: 'tc', kind: 'Discount', label: 'Discount in Fee', defaultAmount: 1000, sortOrder: 9, classId: 'c', month: 'all' },
  { id: 'tg', kind: 'Discount', label: 'Discount in Fee', defaultAmount: 500, sortOrder: 9, month: 'all' },
];
const preview = (s: any, templates: any[], vouchers: any[] = []) =>
  calculateStudentVoucherPreview(s, cls, '2026-11', templates, [], [], vouchers, 'strict', 'warning', 1, 1);
const discountOf = (p: any) => p.particulars.find((x: any) => x.kind === 'Discount').amount;

test('the discount is the student profile value, whatever the templates hold', () => {
  assert.equal(discountOf(preview(student(4000), stale)), -4000);
  assert.equal(discountOf(preview(student(4000), base)), -4000);
});

test('no profile discount means no discount, even if a template row has an amount', () => {
  assert.equal(Math.abs(discountOf(preview(student(0), stale))), 0);
});

test('the template still supplies the Discount label', () => {
  const t = base.map((x) => (x.kind === 'Discount' ? { ...x, label: 'Fee Concession' } : x));
  const p = preview(student(300), t);
  assert.equal(p.particulars.find((x: any) => x.kind === 'Discount').label, 'Fee Concession');
});

test('an issued voucher keeps its saved discount when the profile discount changes later', () => {
  const issued: any = {
    id: 'v1', voucherNo: 'V1', studentId: 's1', month: '2026-11', classId: 'c', status: 'Issued',
    particulars: [{ kind: 'Tuition', label: 'Tuition Fee', amount: 4000 }, { kind: 'Discount', label: 'Discount in Fee', amount: -1600 }],
    grossTotal: 4000, discountTotal: 1600, prevBalance: 0, netDue: 2400, amountPaid: 0,
  };
  const p = preview(student(4000), base, [issued]);
  assert.equal(discountOf(p), -1600);
  assert.equal(p.netDue, 2400);
});

test('sanitizeTemplates drops student/class Discount rows and zeroes the global amount only', () => {
  const out = sanitizeTemplates(stale);
  assert.deepEqual(out.map((t: any) => t.id).sort(), ['t1', 'td', 'tg']);
  assert.equal(out.find((t: any) => t.id === 'tg')!.defaultAmount, 0);
  assert.equal(out.find((t: any) => t.id === 't1')!.defaultAmount, 4000);
});

test('student templates hold only the four flex heads and Fine; a stale student Tuition row is ignored', () => {
  const rows: any[] = [
    ...base,
    { id: 'a', kind: 'Tuition', label: 'Tuition Fee', defaultAmount: 100, sortOrder: 1, studentId: 's1', month: 'all' },
    { id: 'b', kind: 'Transport', label: 'Transport', defaultAmount: 50, sortOrder: 4, studentId: 's1', month: 'all' },
    { id: 'c', kind: 'Fine', label: 'Fine', defaultAmount: 500, sortOrder: 5, studentId: 's1', month: '2026-11' },
    { id: 'd', kind: 'Flex2', label: 'Lab', defaultAmount: 70, sortOrder: 3, studentId: 's1', month: '2026-11' },
    { id: 'e', kind: 'Tuition', label: 'Tuition Fee', defaultAmount: 3000, sortOrder: 1, classId: 'c', month: 'all' },
  ];
  assert.deepEqual(sanitizeTemplates(rows).map((t: any) => t.id).sort(), ['c', 'd', 'e', 't1', 'td']);
  const p = preview(student(0), rows);
  const get = (k: string) => p.particulars.find((x: any) => x.kind === k)?.amount;
  assert.equal(get('Tuition'), 3000, 'class tuition applies, not the stale student row');
  assert.equal(get('Fine'), 500, 'the CSV student Fine still applies');
  assert.equal(get('Flex2'), 70);
});
