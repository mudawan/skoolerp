// A bank credit that is one deposit of the school cashier's cash.
//
// The cashier's collections are posted one by one (payment mode SchoolCashier) and the cash is banked later as a single
// deposit covering ONE collection date. Linking the credit to those payments records which students it covers.
// No money is posted here: the payments already exist. A payment belongs to at most one deposit, and the credit must equal
// the date's total exactly.

import type { CashierDepositGroup, CashierUndeposited, StatementTxRow } from '../../src/plugins/bank-statements/shared';
import { toMinor } from './parse-utils';
import { EDITABLE, HttpError, event, lockTx, readTx, type Actor, type ServiceDeps } from './service';
import type { Queryable } from './suggest';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Undeposited SchoolCashier payments dated on or before `toDate` (and on or after `fromDate` when given). */
async function undepositedPayments(db: Queryable, institutionId: string, fromDate: string | null, toDate: string) {
  const r = await db.query(
    `SELECT p.id, p.amount, LEFT(p.date, 10) AS d, s.name AS s_name, s.reg_no AS s_reg_no, c.collection_no
       FROM transactions p
       LEFT JOIN students s ON s.id = p.student_id AND s.institution_id = p.institution_id
       LEFT JOIN collections c ON c.id = p.collection_id AND c.institution_id = p.institution_id
      WHERE p.institution_id = $1 AND p.payment_mode = 'SchoolCashier'
        AND LEFT(p.date, 10) <= $2 AND ($3::text IS NULL OR LEFT(p.date, 10) >= $3)
        AND NOT EXISTS (SELECT 1 FROM bank_statement_deposit_links l WHERE l.institution_id = p.institution_id AND l.payment_txn_id = p.id)
      ORDER BY LEFT(p.date, 10), p.txn_no, p.id`,
    [institutionId, toDate, fromDate]
  );
  return r.rows as Array<{ id: string; amount: any; d: string; s_name: string | null; s_reg_no: string | null; collection_no: string | null }>;
}

function groupByDate(rows: Awaited<ReturnType<typeof undepositedPayments>>, creditMinor: number): CashierDepositGroup[] {
  const by = new Map<string, CashierDepositGroup>();
  for (const p of rows) {
    const g = by.get(p.d) || { date: p.d, count: 0, total: 0, exact: false, payments: [] };
    g.count += 1;
    g.total = Math.round((g.total + Number(p.amount)) * 100) / 100;
    g.payments.push({ id: p.id, studentName: p.s_name, studentRegNo: p.s_reg_no, amount: Number(p.amount), collectionNo: p.collection_no });
    by.set(p.d, g);
  }
  const out = [...by.values()];
  for (const g of out) g.exact = toMinor(g.total) === creditMinor;
  return out;
}

/** The collection dates a credit could be the deposit of: exact matches first, then the nearest dates. */
export async function depositCandidates(
  db: Queryable,
  institutionId: string,
  txId: string,
  opts: { days?: number } = {}
): Promise<CashierDepositGroup[]> {
  const t = (await db.query(`SELECT txn_date, amount FROM bank_statement_transactions WHERE id = $1 AND institution_id = $2`, [txId, institutionId])).rows[0];
  if (!t) throw new HttpError(404, 'Bank transaction not found.');
  const day = String(t.txn_date).slice(0, 10);
  if (!ISO.test(day)) return [];
  const days = Math.min(Math.max(Math.floor(opts.days || 10), 1), 120);
  const groups = groupByDate(await undepositedPayments(db, institutionId, shiftDays(day, -days), day), toMinor(Number(t.amount)));
  return groups.sort((a, b) => Number(b.exact) - Number(a.exact) || b.date.localeCompare(a.date));
}

/** Cash taken by the cashier that no bank deposit covers yet, counted from the first statement date the school loaded. */
export async function undepositedCashierCash(db: Queryable, institutionId: string): Promise<CashierUndeposited> {
  const r = await db.query(
    `SELECT COUNT(*) AS n, COALESCE(SUM(p.amount), 0) AS total, MIN(LEFT(p.date, 10)) AS oldest
       FROM transactions p
      WHERE p.institution_id = $1 AND p.payment_mode = 'SchoolCashier'
        AND LEFT(p.date, 10) >= COALESCE((SELECT MIN(txn_date) FROM bank_statement_transactions WHERE institution_id = $1), '9999-99-99')
        AND NOT EXISTS (SELECT 1 FROM bank_statement_deposit_links l WHERE l.institution_id = p.institution_id AND l.payment_txn_id = p.id)`,
    [institutionId]
  );
  const row = r.rows[0];
  return { count: Number(row.n || 0), total: Number(row.total || 0), oldestDate: row.oldest || null };
}

/**
 * Marks the credit as the deposit of one collection date. Allowed from an open credit or an ignored one (converting
 * an earlier "exempt" note; its reason text is kept as the note). The date's undeposited SchoolCashier payments must
 * add up to the credit amount exactly.
 */
export async function confirmCashierDeposit(deps: ServiceDeps, institutionId: string, actor: Actor, txId: string, date: string): Promise<StatementTxRow> {
  if (!ISO.test(date || '')) throw new HttpError(400, 'Choose the collection date this deposit covers.');
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (!EDITABLE.has(t.status) && t.status !== 'ignored') throw new HttpError(409, `This transaction is already ${t.status}.`);
    const day = String(t.txn_date).slice(0, 10);
    if (date > day) throw new HttpError(409, `Cash collected on ${date} cannot be in a deposit made on ${day}.`);
    const payments = await undepositedPayments(db, institutionId, date, date);
    if (payments.length === 0) throw new HttpError(409, `There are no undeposited cashier payments dated ${date}.`);
    const sum = payments.reduce((a, p) => a + toMinor(Number(p.amount)), 0);
    if (sum !== toMinor(Number(t.amount))) {
      throw new HttpError(409, `The cashier payments of ${date} total ${(sum / 100).toFixed(2)}, but this deposit is ${Number(t.amount).toFixed(2)}. They must be equal.`);
    }
    try {
      for (const p of payments) {
        await db.query(
          `INSERT INTO bank_statement_deposit_links (institution_id, bank_txn_id, payment_txn_id, linked_by, linked_by_name) VALUES ($1,$2,$3,$4,$5)`,
          [institutionId, txId, p.id, actor.id, actor.name]
        );
      }
    } catch (err: any) {
      if (err?.code === '23505') throw new HttpError(409, 'One of these payments was just linked to another deposit. Reload and try again.');
      throw err;
    }
    await db.query(
      `UPDATE bank_statement_transactions
          SET status = 'deposit', student_id = NULL, assigned_by = NULL, assigned_by_name = NULL, assigned_at = NULL,
              voucher_id = NULL, dues_amount = NULL, fine_amount = NULL, matched_via = NULL, matched_voucher_no = NULL,
              ignored_by = NULL, ignored_at = NULL
        WHERE id = $1 AND institution_id = $2`,
      [txId, institutionId]
    );
    await event(db, institutionId, actor, {
      uploadId: t.upload_id,
      txnId: txId,
      action: 'deposit',
      from: t.student_id,
      detail: { date, payments: payments.length, total: sum / 100, convertedFromIgnored: t.status === 'ignored' },
    });
    return readTx(db, institutionId, txId);
  });
}

/** Undoes the link: the credit becomes open again and its payments count as undeposited. */
export async function undoCashierDeposit(deps: ServiceDeps, institutionId: string, actor: Actor, txId: string): Promise<StatementTxRow> {
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (t.status !== 'deposit') throw new HttpError(409, 'Only a cashier deposit can be undone.');
    await db.query(`DELETE FROM bank_statement_deposit_links WHERE bank_txn_id = $1 AND institution_id = $2`, [txId, institutionId]);
    await db.query(`UPDATE bank_statement_transactions SET status = 'pending', ignore_reason = NULL WHERE id = $1 AND institution_id = $2`, [txId, institutionId]);
    await event(db, institutionId, actor, { uploadId: t.upload_id, txnId: txId, action: 'undeposit' });
    return readTx(db, institutionId, txId);
  });
}
