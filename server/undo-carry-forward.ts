import { applyUndoCarryForward } from '../src/utils/feeMath';
import type { FeeVoucher } from '../src/types';

/**
 * Strictly atomic undo of carry-forward: locks the given vouchers (plus the students' later
 * vouchers), re-checks every rule with the shared applyUndoCarryForward(), and writes all
 * restorations in one transaction. If any voucher cannot be undone the transaction is rolled
 * back and nothing changes. Errors carry `httpStatus` (409 rule violation, 423 locked month).
 * Takes the db service as a parameter so it can be driven by tests without the HTTP layer.
 */
export async function undoCarryForwardAtomic(
  dbService: { runVoucherTransaction: (institutionId: string, scope: any, mutator: any) => Promise<any> },
  institutionId: string,
  voucherIds: string[]
): Promise<FeeVoucher[]> {
  let restored: FeeVoucher[] = [];
  await dbService.runVoucherTransaction(institutionId, { voucherIds, includeStudentTail: true }, async (lockedVouchers: Map<string, any>, helpers: any) => {
    let list: FeeVoucher[] = Array.from(lockedVouchers.values()) as unknown as FeeVoucher[];
    const done: FeeVoucher[] = [];

    for (const voucherId of voucherIds) {
      const result = applyUndoCarryForward(list, voucherId);
      if (!result.ok) {
        const err: any = new Error(result.error || `Voucher ${voucherId} could not be undone.`);
        err.httpStatus = 409;
        throw err;
      }
      list = result.list;
      done.push(result.voucher as FeeVoucher);
    }

    // The month the balance was carried INTO is frozen once locked. (A voucher's own month is
    // covered by the locked-month guard that runs on every voucher write.)
    const nextMonths = Array.from(
      new Set(
        done.map((v) => {
          const [y, mo] = v.month.split('-').map(Number);
          return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
        })
      )
    );
    const lockedNext = await helpers.client.query(
      `SELECT month FROM locked_months WHERE institution_id = $1 AND month = ANY($2) ORDER BY month FOR SHARE`,
      [institutionId, nextMonths]
    );
    if (lockedNext.rows.length > 0) {
      const err: any = new Error(
        `Fee books for ${lockedNext.rows.map((r: any) => r.month).join(', ')} are locked. Undoing a carry forward is blocked until an Admin unlocks the month.`
      );
      err.httpStatus = 423;
      throw err;
    }

    const voucherUpserts: Record<string, any> = {};
    for (const v of done) voucherUpserts[v.id] = v;
    restored = done;
    return { writes: { voucherUpserts }, result: null };
  });
  return restored;
}
