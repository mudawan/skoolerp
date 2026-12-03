import { reconcileMonthVouchers } from '../../src/utils/monthReconcile';

let failed = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error('FAIL', m, a, b); } else console.log('ok', m); };
const v = (o: any) => ({ month: '2026-11', status: 'Issued', netDue: 0, amountPaid: 0, ...o });

const r = reconcileMonthVouchers([
  v({ id: 'a', status: 'Paid', netDue: 1000, amountPaid: 1000 }),
  v({ id: 'b', status: 'Carried', netDue: 9000 }),                                // genuine carry
  v({ id: 'c', status: 'Carried', netDue: 1000, writeOffId: 'wo1' }),             // written off
  v({ id: 'd', status: 'Carried', netDue: 800, amountPaid: 300, writeOffId: 'wo2' }), // part-paid then written off
  v({ id: 'e', status: 'Partial', netDue: 500, amountPaid: 200 }),
  v({ id: 'f', status: 'Reversed', netDue: 999 }),
  v({ id: 'g', month: '2026-10', status: 'Issued', netDue: 700 }),
] as any, '2026-11');

eq([r.totalVouchers, r.paidCount, r.carriedCount, r.writtenOffCount, r.openCount], [5, 1, 1, 2, 1], 'voucher buckets');
eq(r.totalVouchers, r.paidCount + r.carriedCount + r.writtenOffCount + r.openCount, 'counts reconcile');
eq([r.issuedAmount, r.collectedAmount, r.carriedAmount, r.writtenOffAmount, r.openAmount], [12300, 1500, 9000, 1500, 300], 'amount buckets');
eq(r.issuedAmount, r.collectedAmount + r.carriedAmount + r.writtenOffAmount + r.openAmount, 'amounts reconcile');
if (failed) process.exit(1);
