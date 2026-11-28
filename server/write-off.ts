import { planWriteOff, planReverseWriteOff } from '../src/utils/writeOff';
import type { FeeVoucher, VoucherWriteOff } from '../src/types';

type DbLike = { runVoucherTransaction: (institutionId: string, scope: any, mutator: any) => Promise<any>; writeOffRowToRecord: (r: any) => any };

export interface WriteOffInput {
  studentId: string;
  /** The outstanding amount the operator saw. If it has changed since (e.g. a payment arrived) the write-off is refused. */
  expectedAmount: number;
  reason: string;
  /** Working month the write-off is booked in (YYYY-MM) and its date (YYYY-MM-DD). */
  month: string;
  date: string;
  operatorId?: string;
  operatorName?: string;
}

function httpError(message: string, httpStatus: number) {
  const err: any = new Error(message);
  err.httpStatus = httpStatus;
  return err;
}

async function assertMonthNotLocked(client: any, institutionId: string, month: string, what: string) {
  const r = await client.query(
    `SELECT month FROM locked_months WHERE institution_id = $1 AND month = $2 FOR SHARE`,
    [institutionId, month]
  );
  if (r.rows.length > 0) {
    throw httpError(
      `Fee books for ${month} are locked. ${what} is blocked until an Admin unlocks the month.`,
      423
    );
  }
}

/**
 * Writes off a student's whole running outstanding balance in ONE transaction: re-reads every voucher of the
 * student under lock, re-computes the outstanding, refuses if it differs from what the operator saw, closes
 * the open vouchers and records the write-off. Errors carry `httpStatus` (400, 404, 409, 423).
 */
export async function writeOffStudentAtomic(
  dbService: DbLike,
  institutionId: string,
  input: WriteOffInput
): Promise<{ writeOff: VoucherWriteOff; vouchers: FeeVoucher[] }> {
  const reason = (input.reason || '').trim();
  if (reason.length < 3) throw httpError('A reason is required for a write-off.', 400);
  if (!/^\d{4}-\d{2}$/.test(input.month) || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    throw httpError('A valid month and date are required.', 400);
  }

  let created: VoucherWriteOff | null = null;
  let changedVouchers: FeeVoucher[] = [];
  await dbService.runVoucherTransaction(institutionId, { studentIds: [input.studentId] }, async (locked: Map<string, any>, helpers: any) => {
    const stu = await helpers.client.query(`SELECT id FROM students WHERE institution_id = $1 AND id = $2`, [
      institutionId,
      input.studentId,
    ]);
    if (stu.rows.length === 0) throw httpError('Student not found.', 404);
    await assertMonthNotLocked(helpers.client, institutionId, input.month, 'Writing off');

    const list = Array.from(locked.values()) as unknown as FeeVoucher[];
    const id = `wo-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const planned = planWriteOff(list, input.studentId, input.month, id);
    if ('error' in planned) throw httpError(planned.error, 409);
    const { plan } = planned;
    if (Math.abs(plan.outstanding - Number(input.expectedAmount)) > 0.005) {
      throw httpError(
        `The outstanding balance changed (now ${plan.outstanding}). Refresh and review the amount before writing it off.`,
        409
      );
    }

    const writeOffNo = await helpers.mintDocumentNumber('WO', input.month.slice(0, 4), 6);
    const voucherUpserts: Record<string, any> = {};
    for (const v of plan.updated) voucherUpserts[v.id] = v;
    const record: VoucherWriteOff = {
      id,
      writeOffNo,
      studentId: input.studentId,
      month: input.month,
      date: input.date,
      amount: plan.outstanding,
      reason,
      sources: plan.sources,
      createdBy: input.operatorId,
      createdByName: input.operatorName,
    };
    created = record;
    changedVouchers = plan.updated;
    return {
      writes: {
        voucherUpserts,
        lockedMonthExemptVoucherIds: plan.updated.map((v) => v.id),
        afterWrites: async (client: any) => {
          await client.query(
            `INSERT INTO voucher_write_offs (id, institution_id, write_off_no, student_id, month, date, amount, reason, sources, created_by, created_by_name)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)`,
            [
              record.id,
              institutionId,
              record.writeOffNo,
              record.studentId,
              record.month,
              record.date,
              record.amount,
              record.reason,
              JSON.stringify(record.sources),
              record.createdBy || null,
              record.createdByName || null,
            ]
          );
        },
      },
      result: null,
    };
  });
  return { writeOff: created as unknown as VoucherWriteOff, vouchers: changedVouchers };
}

/**
 * Reverses a write-off in ONE transaction: restores every source voucher to the state saved when the
 * write-off was made and marks the record reversed (kept for the trail). Refused when a voucher was
 * issued after the write-off, or when the month the write-off was booked in is locked.
 */
export async function reverseWriteOffAtomic(
  dbService: DbLike,
  institutionId: string,
  input: { writeOffId: string; reason: string; operatorId?: string; operatorName?: string }
): Promise<{ writeOff: VoucherWriteOff; vouchers: FeeVoucher[] }> {
  const reason = (input.reason || '').trim();
  if (reason.length < 3) throw httpError('A reason is required to reverse a write-off.', 400);

  // The student is only known from the record, so read it first (no lock needed for that read).
  const peek = await (dbService as any).listWriteOffs(institutionId);
  const rec = peek.find((w: any) => w.id === input.writeOffId);
  if (!rec) throw httpError('Write-off not found.', 404);

  let result: VoucherWriteOff | null = null;
  let changedVouchers: FeeVoucher[] = [];
  await dbService.runVoucherTransaction(institutionId, { studentIds: [rec.studentId] }, async (locked: Map<string, any>, helpers: any) => {
    // Re-read the record under the student's lock so two reversals can't both pass.
    const row = await helpers.client.query(
      `SELECT * FROM voucher_write_offs WHERE institution_id = $1 AND id = $2 FOR UPDATE`,
      [institutionId, input.writeOffId]
    );
    if (row.rows.length === 0) throw httpError('Write-off not found.', 404);
    const writeOff = dbService.writeOffRowToRecord(row.rows[0]) as VoucherWriteOff;

    await assertMonthNotLocked(helpers.client, institutionId, writeOff.month, 'Reversing this write-off');

    const list = Array.from(locked.values()) as unknown as FeeVoucher[];
    const planned = planReverseWriteOff(list, writeOff);
    if ('error' in planned) throw httpError(planned.error, planned.httpStatus);

    const voucherUpserts: Record<string, any> = {};
    for (const v of planned.restored) voucherUpserts[v.id] = v;
    changedVouchers = planned.restored;
    result = {
      ...writeOff,
      reversedAt: new Date().toISOString(),
      reversedBy: input.operatorId,
      reversedByName: input.operatorName,
      reversalReason: reason,
    };
    return {
      writes: {
        voucherUpserts,
        lockedMonthExemptVoucherIds: planned.restored.map((v) => v.id),
        afterWrites: async (client: any) => {
          await client.query(
            `UPDATE voucher_write_offs SET reversed_at = NOW(), reversed_by = $3, reversed_by_name = $4, reversal_reason = $5
              WHERE institution_id = $1 AND id = $2`,
            [institutionId, input.writeOffId, input.operatorId || null, input.operatorName || null, reason]
          );
        },
      },
      result: null,
    };
  });
  return { writeOff: result as unknown as VoucherWriteOff, vouchers: changedVouchers };
}
