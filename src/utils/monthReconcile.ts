import type { FeeVoucher } from '../types';

/**
 * Splits one issue month's vouchers into mutually exclusive buckets so that
 *   total = paid + carried + writtenOff + open      (vouchers)
 *   issued = collected + carried + writtenOff + open  (amounts)
 * A written-off voucher is stored as status 'Carried' tagged with a writeOffId; it is counted ONLY as
 * written off, never also as carried forward.
 */
export interface MonthReconciliation {
  totalVouchers: number;
  paidCount: number;
  carriedCount: number;
  writtenOffCount: number;
  openCount: number;
  /** Net due of every voucher of the month (reversed vouchers excluded). */
  issuedAmount: number;
  collectedAmount: number;
  carriedAmount: number;
  writtenOffAmount: number;
  openAmount: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

export function reconcileMonthVouchers(vouchers: FeeVoucher[], month: string): MonthReconciliation {
  const r: MonthReconciliation = {
    totalVouchers: 0, paidCount: 0, carriedCount: 0, writtenOffCount: 0, openCount: 0,
    issuedAmount: 0, collectedAmount: 0, carriedAmount: 0, writtenOffAmount: 0, openAmount: 0,
  };
  for (const v of vouchers) {
    if (v.month !== month || v.status === 'Reversed') continue;
    const due = Math.max(0, v.netDue);
    const paid = Math.min(Math.max(0, v.amountPaid), due);
    const rest = due - paid;
    r.totalVouchers += 1;
    r.issuedAmount += due;
    r.collectedAmount += paid;
    if (v.status === 'Carried' && v.writeOffId) {
      r.writtenOffCount += 1;
      r.writtenOffAmount += rest;
    } else if (v.status === 'Carried') {
      r.carriedCount += 1;
      r.carriedAmount += rest;
    } else if (v.status === 'Paid' || v.netDue <= 0 || rest <= 0) {
      r.paidCount += 1;
    } else {
      r.openCount += 1;
      r.openAmount += rest;
    }
  }
  r.issuedAmount = cents(r.issuedAmount);
  r.collectedAmount = cents(r.collectedAmount);
  r.carriedAmount = cents(r.carriedAmount);
  r.writtenOffAmount = cents(r.writtenOffAmount);
  r.openAmount = cents(r.openAmount);
  return r;
}
