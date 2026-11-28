import type { FeeVoucher, VoucherWriteOff, VoucherWriteOffSource } from '../types';
import { getStudentArrears } from './feeMath';

/**
 * Write-off of a student's running outstanding balance.
 *
 * A write-off does not create a voucher (a student can hold only one voucher per month). It records
 * the written-off amount in a VoucherWriteOff and closes every open voucher: each is marked Carried
 * and tagged with the write-off id, which the arrears rules and the Previous Balance calculation
 * both honour. Reversing restores each voucher to exactly the state saved in `sources`.
 * Shared by the server (atomic transaction) and the unit tests.
 */

const cents = (n: number) => Math.round(n * 100) / 100;

export interface WriteOffPlan {
  outstanding: number;
  sources: VoucherWriteOffSource[];
  /** The source vouchers after the write-off (to upsert). */
  updated: FeeVoucher[];
}

export function planWriteOff(
  studentVouchers: FeeVoucher[],
  studentId: string,
  month: string,
  writeOffId: string
): { ok: true; plan: WriteOffPlan } | { ok: false; error: string } {
  const arrears = getStudentArrears(studentVouchers, studentId);
  const outstanding = cents(arrears.outstanding);
  if (arrears.openVouchers.length === 0 || outstanding <= 0) {
    return { ok: false, error: 'This student has no outstanding balance to write off.' };
  }
  const sources: VoucherWriteOffSource[] = arrears.openVouchers.map((v) => ({
    voucherId: v.id,
    voucherNo: v.voucherNo,
    month: v.month,
    amount: cents(v.netDue - v.amountPaid),
    prevStatus: v.status,
    prevCarryForwardMonth: v.carryForwardMonth ?? null,
    prevCarriedLateFine: v.carriedLateFine ?? null,
  }));
  const updated = arrears.openVouchers.map((v) => ({
    ...v,
    status: 'Carried' as const,
    // An already-Carried voucher keeps its original carry month; the write-off tag is what closes it.
    carryForwardMonth: v.status === 'Carried' ? v.carryForwardMonth : month,
    writeOffId,
  }));
  return { ok: true, plan: { outstanding, sources, updated } };
}

export function planReverseWriteOff(
  studentVouchers: FeeVoucher[],
  writeOff: VoucherWriteOff
): { ok: true; restored: FeeVoucher[] } | { ok: false; error: string; httpStatus: number } {
  if (writeOff.reversedAt) {
    return { ok: false, error: `Write-off ${writeOff.writeOffNo} has already been reversed.`, httpStatus: 409 };
  }
  const sourceIds = new Set(writeOff.sources.map((s) => s.voucherId));
  // A voucher issued after the write-off took a previous balance of 0 from it, so the write-off can only be
  // reversed once those vouchers are gone. Vouchers that existed before it (e.g. an already-paid one) don't count.
  const later = studentVouchers.find(
    (v) =>
      v.status !== 'Reversed' &&
      !sourceIds.has(v.id) &&
      v.month >= writeOff.month &&
      (v.createdDate || '') >= writeOff.date
  );
  if (later) {
    return {
      ok: false,
      error: `Cannot reverse write-off ${writeOff.writeOffNo}: voucher ${later.voucherNo} (${later.month}) was issued after it. Delete or undo that voucher first.`,
      httpStatus: 409,
    };
  }
  const restored: FeeVoucher[] = [];
  for (const s of writeOff.sources) {
    const v = studentVouchers.find((x) => x.id === s.voucherId);
    if (!v) continue; // deleted since: nothing to restore
    restored.push({
      ...v,
      status: s.prevStatus,
      carryForwardMonth: s.prevCarryForwardMonth ?? undefined,
      carriedLateFine: s.prevCarriedLateFine ?? undefined,
      writeOffId: undefined,
    });
  }
  return { ok: true, restored };
}
