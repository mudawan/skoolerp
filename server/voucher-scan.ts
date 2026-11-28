/**
 * One server-side answer to "may this scanned voucher number take a payment?", shared by Scan & Collect and the bank
 * statements popup so both apply identical rules and neither depends on which vouchers the browser happens to have loaded.
 *
 * An already-paid voucher is accepted on purpose (a duplicate payment can be real money); callers decide what to do.
 */
export interface ScannedVoucher {
  voucherId: string;
  voucherNo: string;
  studentId: string;
  studentName: string;
  regNo: string;
  className: string | null;
  month: string;
  netDue: number;
  amountPaid: number;
  status: string;
}

export type VoucherScanResult = { ok: true; voucher: ScannedVoucher } | { ok: false; reason: string };

type Queryable = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

/** Control characters (scanner noise) and surrounding spaces are removed before the lookup. */
export const cleanScanCode = (raw: unknown): string => String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();

export async function resolveScannedVoucher(db: Queryable, institutionId: string, rawCode: unknown): Promise<VoucherScanResult> {
  const code = cleanScanCode(rawCode);
  if (!code) return { ok: false, reason: 'Empty scan.' };

  const v = (
    await db.query(
      `SELECT v.id, v.voucher_no, v.student_id, v.month, v.net_due, v.amount_paid, v.status,
              s.name AS s_name, s.reg_no AS s_reg_no, cl.name AS class_name
       FROM vouchers v
       LEFT JOIN students s ON s.id = v.student_id AND s.institution_id = v.institution_id
       LEFT JOIN classes cl ON cl.id = s.class_id AND cl.institution_id = v.institution_id
       WHERE v.institution_id = $1 AND lower(v.voucher_no) = lower($2)
       LIMIT 1`,
      [institutionId, code]
    )
  ).rows[0];
  if (!v) return { ok: false, reason: `No voucher "${code}" found for this school.` };

  const no = String(v.voucher_no);
  if (v.status === 'Reversed') return { ok: false, reason: `${no} was reversed and cannot accept payment.` };
  if (v.status === 'Carried') return { ok: false, reason: `${no} was carried forward; collect against the newer voucher.` };

  const locked = await db.query(`SELECT 1 FROM locked_months WHERE institution_id = $1 AND month = $2`, [institutionId, v.month]);
  if (locked.rows.length > 0) return { ok: false, reason: `Fee books for ${v.month} are locked. ${no} cannot accept payment.` };

  const later = await db.query(
    `SELECT 1 FROM vouchers WHERE institution_id = $1 AND student_id = $2 AND month > $3 AND status <> 'Reversed' LIMIT 1`,
    [institutionId, v.student_id, v.month]
  );
  if (later.rows.length > 0) return { ok: false, reason: `${no} is not the student's latest voucher.` };

  return {
    ok: true,
    voucher: {
      voucherId: v.id,
      voucherNo: no,
      studentId: v.student_id,
      studentName: v.s_name || '',
      regNo: v.s_reg_no || '',
      className: v.class_name || null,
      month: v.month,
      netDue: Number(v.net_due) || 0,
      amountPaid: Number(v.amount_paid) || 0,
      status: String(v.status),
    },
  };
}
