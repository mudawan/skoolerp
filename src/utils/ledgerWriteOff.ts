import type { FeeVoucher, VoucherWriteOff } from '../types';

/** One write-off shown as its own line in a student's ledger (like a payment that settles the balance). */
export interface LedgerWriteOffLine {
  id: string;
  writeOffNo: string;
  date: string;
  amount: number;
  reason: string;
}

/** The student's write-offs that still stand (reversed ones are ignored), oldest first. */
export function buildLedgerWriteOffLines(writeOffs: VoucherWriteOff[], studentId: string): LedgerWriteOffLine[] {
  return writeOffs
    .filter((w) => w.studentId === studentId && !w.reversedAt)
    .map((w) => ({ id: w.id, writeOffNo: w.writeOffNo, date: w.date, amount: Number(w.amount) || 0, reason: w.reason || '' }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.writeOffNo.localeCompare(b.writeOffNo, undefined, { numeric: true }));
}

export const sumWriteOffLines = (lines: LedgerWriteOffLine[]): number =>
  Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;

/**
 * Status shown on a ledger row. A voucher is not just "Issued" because nothing was paid on it:
 * a voucher closed by a write-off says so, and a voucher carried into the next month says Carried.
 */
export function ledgerRowStatus(v: Pick<FeeVoucher, 'status' | 'netDue' | 'writeOffId'>, deposit: number): string {
  if (v.writeOffId && v.status === 'Carried') return 'Written off';
  if (v.status === 'Paid' || (v.netDue > 0 && deposit >= v.netDue)) return 'Paid';
  if (v.status === 'Partial' || (deposit > 0 && deposit < v.netDue)) return 'Partial';
  if (v.status === 'Carried') return 'Carried';
  return 'Issued';
}

/** Rows that still count as an unpaid voucher: not paid, not carried on, not written off. */
export const isOpenLedgerStatus = (status: string): boolean => status === 'Issued' || status === 'Partial';
