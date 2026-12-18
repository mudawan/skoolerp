// Database-facing logic of the Bank Statement Collections Loader.
//
// Everything here is institution-scoped (every query filters on institution_id) and takes its
// database access and the fee-engine entry point as injected dependencies, so it is tested against a
// real Postgres without starting the web server.

import crypto from 'crypto';
import type {
  ApplyPreview,
  ApplyPreviewRow,
  ApplyResult,
  PaymentMode,
  StatementTxRow,
  StatementTxStatus,
  StatementUploadSummary,
  Suggestion,
} from '../../src/plugins/bank-statements/shared';
import { FEE_MONTH_RE } from '../../src/plugins/bank-statements/shared';
import { AdapterError, type ParsedStatement, type StatementInput } from './types';
import { getChangedVouchers, reverseCollectionPayments, type RoundingPolicy } from '../../src/utils/feeMath';
import type { FeeVoucher } from '../../src/types';
import { selectAdapter } from './adapters/registry';
import { fingerprintAll, hashBuffer, FINGERPRINT_VERSION } from './fingerprint';
import { checkContinuity, type UploadAnchor } from './continuity';
import { fileExt, toMinor } from './parse-utils';
import { extractFragments, lookupTexts, scoreHistory } from './fragments';
import { cleanScanCode, resolveScannedVoucher } from '../voucher-scan';
import {
  loadMonthVouchers,
  loadStudents,
  lookupFragments,
  scoreCandidate,
  suggestForTransactions,
  toSuggestion,
  type Queryable,
} from './suggest';

export class HttpError extends Error {
  constructor(public httpStatus: number, message: string, public problems?: string[]) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface Actor {
  id: string;
  name: string;
  username?: string;
}

/** What apply needs from the existing fee engine (see server/collections-core.ts). */
export interface ReceivePaymentsFn {
  (
    institutionId: string,
    input: {
      payments: Array<{
        id: string;
        voucherId: string;
        amount: number;
        fineAdded?: number;
        paymentMode: string;
        referenceNo?: string;
        notes?: string;
        date: string;
      }>;
      date: string;
      collectionNotes: string;
      isBulkImport: boolean;
      source: 'bank';
    },
    hooks: {
      afterWrites: (
        client: Queryable,
        result: { collection: { id: string; collectionNo: string; totalAmount: number }; transactions: Array<{ id: string; voucherId: string; studentId: string }> }
      ) => Promise<void>;
    }
  ): Promise<{ collection: { id: string; collectionNo: string; totalAmount: number }; transactions: any[]; updatedVouchers: any[] }>;
}

export interface ServiceDeps {
  pool: Queryable;
  withTx: <T>(fn: (client: Queryable) => Promise<T>) => Promise<T>;
  /** Matches students for the search box; returns ids best-first. */
  searchStudentIds: (institutionId: string, q: string, limit: number) => Promise<string[]>;
  receivePayments?: ReceivePaymentsFn;
  /** The fee engine's locked voucher transaction (server/db.ts runVoucherTransaction), used to reverse collections atomically. */
  runVoucherTransaction?: (
    institutionId: string,
    scope: { voucherIds: string[]; includeStudentTail: true } | { voucherIds: string[] },
    mutator: (locked: Map<string, any>, helpers: { client: any }) => Promise<{ writes: any; result: any }>
  ) => Promise<any>;
  /** Writes an entry to the app's main audit trail inside the caller's transaction. */
  auditInTx?: (client: Queryable, entry: Record<string, any>) => Promise<void>;
}

export const MAX_FILE_BYTES = 15 * 1024 * 1024;

const rid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

// ---------------------------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------------------------

const toIso = (v: any): string | null => (v ? new Date(v).toISOString() : null);
const num = (v: any): number => Number(v ?? 0);

function mapUpload(r: any): StatementUploadSummary {
  return {
    id: r.id,
    feeMonth: r.fee_month,
    filename: r.filename,
    adapterId: r.adapter_id,
    adapterVersion: r.adapter_version,
    bankName: r.bank_name,
    accountNumber: r.account_number,
    periodFrom: r.period_from,
    periodTo: r.period_to,
    parseStatus: r.parse_status,
    parseError: r.parse_error,
    warnings: Array.isArray(r.warnings) ? r.warnings : [],
    totalCredits: r.total_credits,
    newCount: r.new_count,
    duplicateCount: r.duplicate_count,
    uploadedBy: r.uploaded_by,
    uploadedByName: r.uploaded_by_name,
    uploadedAt: toIso(r.uploaded_at) as string,
    fileFormat: r.file_format === 'csv' || r.file_format === 'xlsx' ? r.file_format : null,
    bankAccountId: r.bank_account_id ?? null,
    bankAccountLabel: r.bank_account_id ? [r.ba_bank || r.ba_title, r.ba_no].filter(Boolean).join(' · ') || null : null,
    openingBalance: r.opening_balance === null || r.opening_balance === undefined ? null : num(r.opening_balance),
    closingBalance: r.closing_balance === null || r.closing_balance === undefined ? null : num(r.closing_balance),
    debitTotal: r.debit_total === null || r.debit_total === undefined ? null : num(r.debit_total),
    creditTotal: r.credit_total === null || r.credit_total === undefined ? null : num(r.credit_total),
    rowCount: r.row_count === null || r.row_count === undefined ? null : Number(r.row_count),
    chainStatus: r.chain_status ?? null,
    counts: {
      pending: Number(r.c_pending || 0),
      assigned: Number(r.c_assigned || 0),
      applied: Number(r.c_applied || 0),
      ignored: Number(r.c_ignored || 0),
      deposit: Number(r.c_deposit || 0),
    },
    amounts: {
      pending: num(r.a_pending),
      assigned: num(r.a_assigned),
      applied: num(r.a_applied),
      ignored: num(r.a_ignored),
      deposit: num(r.a_deposit),
    },
  };
}

const PAYMENT_MODES = new Set(['BankDeposit', 'OnlineTransfer', 'SchoolCashier']);

/** What was used once posted, else what the operator chose, else the guess from the narration. */
function effectivePaymentMode(r: any): PaymentMode {
  return (r.paid_mode || r.payment_mode || inferPaymentMode(r.description || '')) as PaymentMode;
}

function mapTx(r: any): StatementTxRow {
  const vDueDate = r.v_due_date ? String(r.v_due_date).trim() : null;
  const isOverdue = !!(vDueDate && r.txn_date && r.txn_date.slice(0, 10) > vDueDate.slice(0, 10));
  return {
    id: r.id,
    uploadId: r.upload_id,
    rowIndex: r.row_index,
    date: r.txn_date,
    amount: num(r.amount),
    description: r.description,
    reference: r.reference,
    balance: r.balance === null ? null : num(r.balance),
    status: r.status,
    studentId: r.student_id,
    studentName: r.s_name || null,
    studentRegNo: r.s_reg_no || null,
    studentClass: r.class_name || null,
    studentStatus: r.s_status || null,
    ignoreReason: r.ignore_reason,
    assignedByName: r.assigned_by_name,
    assignedAt: toIso(r.assigned_at),
    appliedByName: r.applied_by_name,
    appliedAt: toIso(r.applied_at),
    paymentMode: effectivePaymentMode(r),
    paymentModeGuessed: !r.paid_mode && !r.payment_mode,
    matchedVia: r.matched_via === 'qr' ? 'qr' : null,
    matchedVoucherNo: r.matched_via === 'qr' ? r.matched_voucher_no || null : null,
    deposit:
      r.status === 'deposit'
        ? {
            date: r.dep_date || null,
            count: Number(r.dep_n || 0),
            total: num(r.dep_sum),
            broken: Number(r.dep_missing || 0) > 0 || Math.round(num(r.dep_sum) * 100) !== Math.round(num(r.amount) * 100),
          }
        : null,
    collectionId: r.collection_id,
    collectionNo: r.collection_no || null,
    collectionMissing: !!r.collection_missing,
    duesAmount: r.dues_amount === null ? null : num(r.dues_amount),
    fineAmount: r.fine_amount === null ? null : num(r.fine_amount),
    voucherDueDate: vDueDate,
    voucherLateFeeRate: r.v_late_fee_rate === null ? null : num(r.v_late_fee_rate),
    isOverdue,
  };
}

const UPLOAD_SELECT = `
  SELECT u.*, ba.bank_name AS ba_bank, ba.title AS ba_title, ba.account_number AS ba_no,
    COALESCE(c.c_pending,0) AS c_pending, COALESCE(c.c_assigned,0) AS c_assigned,
    COALESCE(c.c_applied,0) AS c_applied, COALESCE(c.c_ignored,0) AS c_ignored, COALESCE(c.c_deposit,0) AS c_deposit,
    COALESCE(c.a_pending,0) AS a_pending, COALESCE(c.a_assigned,0) AS a_assigned,
    COALESCE(c.a_applied,0) AS a_applied, COALESCE(c.a_ignored,0) AS a_ignored, COALESCE(c.a_deposit,0) AS a_deposit
  FROM bank_statement_uploads u
  LEFT JOIN (
    SELECT upload_id,
      COUNT(*) FILTER (WHERE status='pending') AS c_pending,
      COUNT(*) FILTER (WHERE status='assigned') AS c_assigned,
      COUNT(*) FILTER (WHERE status='applied') AS c_applied,
      COUNT(*) FILTER (WHERE status='ignored') AS c_ignored,
      COUNT(*) FILTER (WHERE status='deposit') AS c_deposit,
      SUM(amount) FILTER (WHERE status='pending') AS a_pending,
      SUM(amount) FILTER (WHERE status='assigned') AS a_assigned,
      SUM(amount) FILTER (WHERE status='applied') AS a_applied,
      SUM(amount) FILTER (WHERE status='ignored') AS a_ignored,
      SUM(amount) FILTER (WHERE status='deposit') AS a_deposit
    FROM bank_statement_transactions WHERE institution_id = $1 GROUP BY upload_id
  ) c ON c.upload_id = u.id
  LEFT JOIN bank_accounts ba ON ba.id = u.bank_account_id AND ba.institution_id = u.institution_id
  WHERE u.institution_id = $1`;

const TX_SELECT = `
  SELECT t.*, s.name AS s_name, s.reg_no AS s_reg_no, s.status AS s_status, cl.name AS class_name,
         col.collection_no AS collection_no, pt.payment_mode AS paid_mode,
         v.due_date AS v_due_date, v.late_fee_rate AS v_late_fee_rate,
         (t.status = 'applied' AND (col.id IS NULL OR (t.payment_txn_id IS NOT NULL AND pt.id IS NULL))) AS collection_missing,
         dl.n AS dep_n, dl.d AS dep_date, dl.s AS dep_sum, dl.missing AS dep_missing
  FROM bank_statement_transactions t
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS n, MIN(LEFT(p.date, 10)) AS d, COALESCE(SUM(p.amount), 0) AS s, COUNT(*) FILTER (WHERE p.id IS NULL) AS missing
      FROM bank_statement_deposit_links l
      LEFT JOIN transactions p ON p.id = l.payment_txn_id AND p.institution_id = l.institution_id
     WHERE t.status = 'deposit' AND l.bank_txn_id = t.id AND l.institution_id = t.institution_id
  ) dl ON TRUE
  LEFT JOIN students s ON s.id = t.student_id AND s.institution_id = t.institution_id
  LEFT JOIN classes cl ON cl.id = s.class_id AND cl.institution_id = t.institution_id
  LEFT JOIN collections col ON col.id = t.collection_id AND col.institution_id = t.institution_id
  LEFT JOIN transactions pt ON pt.id = t.payment_txn_id AND pt.institution_id = t.institution_id
  LEFT JOIN vouchers v ON v.id = t.voucher_id AND v.institution_id = t.institution_id`;

export async function event(
  db: Queryable,
  institutionId: string,
  actor: Actor,
  e: { uploadId?: string | null; txnId?: string | null; action: string; from?: string | null; to?: string | null; detail?: object }
) {
  await db.query(
    `INSERT INTO bank_statement_events (institution_id, upload_id, txn_id, action, from_student_id, to_student_id, user_id, user_name, detail)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [institutionId, e.uploadId ?? null, e.txnId ?? null, e.action, e.from ?? null, e.to ?? null, actor.id, actor.name, JSON.stringify(e.detail ?? {})]
  );
}

/**
 * When payments/collections are removed (reversal), any bank credit that was applied through them
 * goes back to Unallocated (pending) with the student link removed, so it can be allocated afresh.
 * Runs inside the caller's transaction. Returns how many credits were returned.
 */
export async function returnCreditsOfRemovedPayments(
  db: Queryable,
  institutionId: string,
  actor: Actor,
  removed: { collectionIds?: string[]; transactionIds?: string[]; voucherIds?: string[] }
): Promise<number> {
  const cols = removed.collectionIds || [];
  const txns = removed.transactionIds || [];
  const vouchers = removed.voucherIds || [];
  if (!cols.length && !txns.length && !vouchers.length) return 0;
  const r = await db.query(
    `SELECT id, upload_id, student_id, collection_id, payment_txn_id, voucher_id
       FROM bank_statement_transactions
      WHERE institution_id = $1 AND status = 'applied'
        AND (collection_id = ANY($2::text[]) OR payment_txn_id = ANY($3::text[]) OR voucher_id = ANY($4::text[]))
      FOR UPDATE`,
    [institutionId, cols, txns, vouchers]
  );
  for (const t of r.rows) {
    await db.query(
      `UPDATE bank_statement_transactions
          SET status='pending', student_id=NULL, assigned_by=NULL, assigned_by_name=NULL, assigned_at=NULL,
              voucher_id=NULL, dues_amount=NULL, fine_amount=NULL, matched_via=NULL, matched_voucher_no=NULL,
              collection_id=NULL, payment_txn_id=NULL, applied_by=NULL, applied_by_name=NULL, applied_at=NULL
        WHERE id=$1 AND institution_id=$2`,
      [t.id, institutionId]
    );
    await event(db, institutionId, actor, {
      uploadId: t.upload_id, txnId: t.id, action: 'reopen', from: t.student_id,
      detail: { automatic: true, reason: 'payment reversed', collectionId: t.collection_id, paymentTxnId: t.payment_txn_id, voucherId: t.voucher_id },
    });
  }
  return r.rows.length;
}

// ---------------------------------------------------------------------------------------------
// Upload & staging
// ---------------------------------------------------------------------------------------------

export interface UploadInput {
  filename: string;
  mimeType?: string;
  buffer: Buffer;
  feeMonth: string;
  /** The institution's bank account this statement belongs to (required when the school has several). */
  bankAccountId?: string;
}

export async function isMonthLocked(db: Queryable, institutionId: string, month: string): Promise<boolean> {
  const r = await db.query(`SELECT 1 FROM locked_months WHERE institution_id = $1 AND month = $2`, [institutionId, month]);
  return r.rows.length > 0;
}

const fmtDate = (v: any) => {
  const iso = toIso(v);
  return iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

/** The successfully parsed upload of exactly this file, if the institution already has one. */
async function findParsedUploadByHash(db: Queryable, institutionId: string, fileHash: string) {
  const r = await db.query(
    `SELECT filename, fee_month, uploaded_by_name, uploaded_at FROM bank_statement_uploads
     WHERE institution_id = $1 AND file_hash = $2 AND parse_status = 'parsed' ORDER BY uploaded_at ASC LIMIT 1`,
    [institutionId, fileHash]
  );
  return r.rows[0] as { filename: string; fee_month: string; uploaded_by_name: string | null; uploaded_at: any } | undefined;
}

const exactDuplicateError = (p: { filename: string; fee_month: string; uploaded_by_name: string | null; uploaded_at: any }) =>
  new HttpError(
    409,
    `This exact file was already uploaded as "${p.filename}" for ${p.fee_month}${p.uploaded_by_name ? ` by ${p.uploaded_by_name}` : ''} on ${fmtDate(p.uploaded_at)}. ` +
      `Open that statement instead, or delete it first if you need to load it again.`
  );

export async function createUpload(
  deps: ServiceDeps,
  institutionId: string,
  actor: Actor,
  input: UploadInput
): Promise<StatementUploadSummary> {
  if (!FEE_MONTH_RE.test(input.feeMonth || '')) throw new HttpError(400, 'Choose the fee month (YYYY-MM) this statement belongs to.');
  if (!input.buffer || input.buffer.length === 0) throw new HttpError(400, 'The uploaded file is empty.');
  if (input.buffer.length > MAX_FILE_BYTES) throw new HttpError(413, `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const filename = (input.filename || 'statement').replace(/[\\/\r\n]+/g, '_').slice(0, 255);
  if (await isMonthLocked(deps.pool, institutionId, input.feeMonth)) {
    throw new HttpError(423, `Fee books for ${input.feeMonth} are locked. An Admin must unlock the month before a statement can be loaded into it.`);
  }

  // Which bank account is this statement for? (Used to chain statements together and to tell identical-looking credits apart.)
  const acctRows = (
    await deps.pool.query(`SELECT id, bank_name, title, account_number FROM bank_accounts WHERE institution_id = $1 AND active = TRUE ORDER BY is_default DESC, created_at`, [institutionId])
  ).rows as Array<{ id: string; bank_name: string | null; title: string | null; account_number: string | null }>;
  let account: (typeof acctRows)[number] | null = null;
  if (input.bankAccountId) {
    account = acctRows.find((a) => a.id === input.bankAccountId) || null;
    if (!account) throw new HttpError(400, 'The selected bank account was not found or is not active.');
  } else if (acctRows.length === 1) account = acctRows[0];
  else if (acctRows.length > 1) throw new HttpError(400, 'Choose the bank account this statement is for.');
  const accountKey = account?.id ?? '';

  const fileHash = hashBuffer(input.buffer);
  // The same file twice adds nothing: refuse before parsing or storing anything.
  const already = await findParsedUploadByHash(deps.pool, institutionId, fileHash);
  if (already) throw exactDuplicateError(already);
  const stmtInput: StatementInput = { filename, mimeType: input.mimeType, buffer: input.buffer };

  // Parse OUTSIDE any database transaction. A file that breaks the upload policy is rejected as a whole: nothing is stored.
  let parsed: ParsedStatement;
  let adapter;
  try {
    adapter = await selectAdapter(stmtInput);
    parsed = await adapter.parse(stmtInput, { feeMonth: input.feeMonth });
  } catch (err: any) {
    if (err instanceof AdapterError) throw new HttpError(422, err.message, err.problems);
    console.error('[BankStatements] Unexpected parse failure:', err);
    throw new HttpError(422, `The file could not be read (${err?.message || 'unexpected error'}).`);
  }
  const warnings = [...parsed.warnings];
  const digits = (v?: string | null) => (v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  if (account && parsed.accountNumber && account.account_number) {
    const a = digits(parsed.accountNumber);
    const b = digits(account.account_number);
    if (a && b && !a.endsWith(b) && !b.endsWith(a)) {
      warnings.push(`The file shows account ${parsed.accountNumber} but you selected ${account.title || account.bank_name || ''} ${account.account_number}. Check you chose the right account.`);
    }
  }
  const fileFormat = fileExt(filename) === 'csv' ? 'csv' : 'xlsx';

  try {
    return await storeUpload();
  } catch (err: any) {
    // Two identical uploads racing: the unique index lets one through and refuses the other.
    if (err?.code === '23505' && String(err?.constraint || '').includes('uq_bank_statement_upload_hash')) {
      const again = await findParsedUploadByHash(deps.pool, institutionId, fileHash);
      if (again) throw exactDuplicateError(again);
    }
    throw err;
  }

  async function storeUpload(): Promise<StatementUploadSummary> {
  return deps.withTx(async (db) => {
    // One statement at a time per account, so two operators cannot both pass the continuity check.
    await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`bsu:${institutionId}:${accountKey}`]);

    // Statements already loaded for this account (all months): their balance anchors.
    const prior = await db.query(
      `SELECT id, filename, period_from, period_to, opening_balance, closing_balance, first_balance, uploaded_at
         FROM bank_statement_uploads
        WHERE institution_id = $1 AND COALESCE(bank_account_id,'') = $2 AND parse_status = 'parsed'`,
      [institutionId, accountKey]
    );
    const anchors: UploadAnchor[] = prior.rows
      .filter((r: any) => r.opening_balance !== null && r.closing_balance !== null && r.first_balance !== null && r.period_from && r.period_to)
      .map((r: any) => ({
        id: r.id, filename: r.filename, periodFrom: r.period_from, periodTo: r.period_to,
        openingBalance: toMinor(Number(r.opening_balance)), closingBalance: toMinor(Number(r.closing_balance)),
        firstBalance: toMinor(Number(r.first_balance)), uploadedAt: toIso(r.uploaded_at) as string,
      }));
    const hasLegacy = prior.rows.length > anchors.length;
    const cont = checkContinuity(anchors, hasLegacy, parsed.chain, parsed.ledger);
    if (!cont.ok) throw new HttpError(409, cont.message);

    // A row that agrees with a loaded one on date and balance must agree on the amount too.
    const dates = [...new Set(parsed.ledger.map((l) => l.date))];
    const known = await db.query(
      `SELECT t.txn_date, t.balance, t.amount FROM bank_statement_transactions t
         JOIN bank_statement_uploads u ON u.id = t.upload_id
        WHERE t.institution_id = $1 AND COALESCE(u.bank_account_id,'') = $2 AND t.status <> 'duplicate' AND t.txn_date = ANY($3::text[]) AND t.balance IS NOT NULL`,
      [institutionId, accountKey, dates]
    );
    const knownAmt = new Map<string, number>(known.rows.map((r: any) => [`${r.txn_date}|${toMinor(Number(r.balance))}`, toMinor(Number(r.amount))]));
    for (const l of parsed.ledger) {
      const k = knownAmt.get(`${l.date}|${l.balance}`);
      if (k !== undefined && k !== l.credit) {
        throw new HttpError(409, `Row ${l.rowIndex} (${l.date}): the balance matches a transaction already loaded, but the amount differs. These statements disagree; nothing was saved.`);
      }
    }

    const fileId = rid('bsf');
    await db.query(
      `INSERT INTO bank_statement_files (id, institution_id, file_hash, filename, mime_type, size_bytes, content)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (institution_id, file_hash) DO NOTHING`,
      [fileId, institutionId, fileHash, filename, input.mimeType || null, input.buffer.length, input.buffer]
    );
    const fileRow = await db.query(`SELECT id FROM bank_statement_files WHERE institution_id = $1 AND file_hash = $2`, [institutionId, fileHash]);
    const storedFileId = fileRow.rows[0].id as string;

    const uploadId = rid('bsu');
    const c = parsed.chain;
    if (parsed.transactions.length === 0) warnings.push('No credit transactions were found in this statement.');

    await db.query(
      `INSERT INTO bank_statement_uploads
        (id, institution_id, fee_month, filename, file_hash, file_id, adapter_id, adapter_version, bank_name, account_number,
         period_from, period_to, parse_status, parse_error, warnings, uploaded_by, uploaded_by_name,
         bank_account_id, opening_balance, closing_balance, first_balance, debit_total, credit_total, row_count, chain_status, file_format)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'parsed',NULL,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
      [
        uploadId, institutionId, input.feeMonth, filename, fileHash, storedFileId, adapter.id, adapter.version,
        account?.bank_name ?? null, parsed.accountNumber ?? account?.account_number ?? null, c.firstDate, c.lastDate,
        JSON.stringify(warnings), actor.id, actor.name,
        account?.id ?? null, c.openingBalance / 100, c.closingBalance / 100, c.firstBalance / 100, c.debitTotal / 100, c.creditTotal / 100, c.rowCount, cont.status, fileFormat,
      ]
    );

    let newCount = 0;
    let duplicateCount = 0;
    if (parsed.transactions.length > 0) {
      const fps = fingerprintAll(accountKey, parsed.transactions);
      const inserted = new Set<string>();
      for (let i = 0; i < fps.length; i += 200) {
        const chunk = fps.slice(i, i + 200);
        const params: any[] = [];
        const values = chunk.map((t, k) => {
          const o = k * 11;
          params.push(rid('bst'), institutionId, uploadId, t.rowIndex, t.fingerprint, t.date, t.amount, t.description, t.reference ?? null, t.balance ?? null, JSON.stringify(t.raw));
          return `($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7},$${o + 8},$${o + 9},$${o + 10},$${o + 11}::jsonb,'pending',${FINGERPRINT_VERSION})`;
        });
        const res = await db.query(
          `INSERT INTO bank_statement_transactions
             (id, institution_id, upload_id, row_index, fingerprint, txn_date, amount, description, reference, balance, raw, status, fp_version)
           VALUES ${values.join(',')}
           ON CONFLICT (institution_id, fingerprint) WHERE status <> 'duplicate' DO NOTHING
           RETURNING fingerprint`,
          params
        );
        for (const r of res.rows) inserted.add(r.fingerprint.trim());
      }
      newCount = inserted.size;
      const dupes = fps.filter((t) => !inserted.has(t.fingerprint));
      duplicateCount = dupes.length;
      // A statement that lies wholly inside the loaded period can only repeat what is loaded.
      if (cont.status === 'within' && newCount > 0) {
        const firstNew = fps.find((t) => inserted.has(t.fingerprint));
        throw new HttpError(409, `Row ${firstNew?.rowIndex} (${firstNew?.date}): this statement lies inside a period already loaded, yet this credit is not in the loaded statements. These statements disagree; nothing was saved.`);
      }
      if (dupes.length > 0) {
        const knownRows = await db.query(
          `SELECT id, fingerprint FROM bank_statement_transactions WHERE institution_id = $1 AND fingerprint = ANY($2) AND status <> 'duplicate'`,
          [institutionId, dupes.map((d) => d.fingerprint)]
        );
        if (newCount === 0) {
          // Nothing new in this file: refuse it (the surrounding transaction rolls back the upload and the stored file).
          const src = await db.query(
            `SELECT u.filename, u.fee_month FROM bank_statement_transactions t JOIN bank_statement_uploads u ON u.id = t.upload_id
             WHERE t.id = ANY($1) ORDER BY u.uploaded_at ASC LIMIT 1`,
            [knownRows.rows.map((r: any) => r.id)]
          );
          const from = src.rows[0] ? ` (from "${src.rows[0].filename}", ${src.rows[0].fee_month})` : '';
          throw new HttpError(409, `All ${fps.length} transaction${fps.length === 1 ? '' : 's'} in this statement are already loaded${from}. Nothing new to add.`);
        }
        const originalOf = new Map<string, string>(knownRows.rows.map((r: any) => [r.fingerprint.trim(), r.id]));
        for (const t of dupes) {
          await db.query(
            `INSERT INTO bank_statement_transactions
               (id, institution_id, upload_id, row_index, fingerprint, txn_date, amount, description, reference, balance, raw, status, duplicate_of, fp_version)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,'duplicate',$12,${FINGERPRINT_VERSION})`,
            [rid('bst'), institutionId, uploadId, t.rowIndex, t.fingerprint, t.date, t.amount, t.description, t.reference ?? null, t.balance ?? null, JSON.stringify(t.raw), originalOf.get(t.fingerprint) ?? null]
          );
        }
      }
    }
    await db.query(`UPDATE bank_statement_uploads SET total_credits = $1, new_count = $2, duplicate_count = $3 WHERE id = $4`, [
      parsed.transactions.length, newCount, duplicateCount, uploadId,
    ]);
    await event(db, institutionId, actor, {
      uploadId, action: 'upload',
      detail: { filename, feeMonth: input.feeMonth, adapterId: adapter.id, total: parsed.transactions.length, newCount, duplicateCount, chain: cont.status, rows: c.rowCount },
    });
    const out = await db.query(`${UPLOAD_SELECT} AND u.id = $2`, [institutionId, uploadId]);
    return mapUpload(out.rows[0]);
  });
  }
}

export async function listUploads(db: Queryable, institutionId: string, limit = 100): Promise<StatementUploadSummary[]> {
  const r = await db.query(`${UPLOAD_SELECT} ORDER BY u.uploaded_at DESC LIMIT $2`, [institutionId, limit]);
  return r.rows.map(mapUpload);
}

export async function getUpload(db: Queryable, institutionId: string, uploadId: string): Promise<StatementUploadSummary> {
  const r = await db.query(`${UPLOAD_SELECT} AND u.id = $2`, [institutionId, uploadId]);
  if (r.rows.length === 0) throw new HttpError(404, 'Statement upload not found.');
  return mapUpload(r.rows[0]);
}

export async function getUploadFile(db: Queryable, institutionId: string, uploadId: string) {
  const r = await db.query(
    `SELECT f.filename, f.mime_type, f.content FROM bank_statement_uploads u
     JOIN bank_statement_files f ON f.id = u.file_id WHERE u.institution_id = $1 AND u.id = $2`,
    [institutionId, uploadId]
  );
  if (r.rows.length === 0) throw new HttpError(404, 'Statement file not found.');
  return { filename: r.rows[0].filename as string, mimeType: (r.rows[0].mime_type as string) || 'application/octet-stream', content: r.rows[0].content as Buffer };
}

export interface DeleteUploadResult {
  transactions: number;
  applied: number;
  fragments: number;
  fileRemoved: boolean;
  collectionsReversed: number;
  paymentsReversed: number;
  amountReversed: number;
}

/** What deleting a statement will do. The preview and the real delete are computed by the same code. */
export interface DeletePlan {
  uploadId: string;
  filename: string;
  feeMonth: string;
  transactions: number;
  appliedRows: number;
  /** Collections still in Collections that this statement posted (the ones that will be reversed). */
  collections: Array<{ id: string; collectionNo: string; totalAmount: number; paymentCount: number }>;
  paymentsToReverse: number;
  amountToReverse: number;
  studentCount: number;
  /** Months whose vouchers/collections the reversal would change (statement month included). */
  monthsTouched: string[];
  lockedMonths: string[];
  /** Payments inside those collections that did not come from this statement (the delete is refused). */
  foreignPayments: number;
  blockedReason: string | null;
}

class DryRun extends Error {
  constructor(public plan: DeletePlan) {
    super('dry-run');
  }
}
const RETRY = 'BS_RETRY_PLAN';

async function loadRoundingPolicy(db: Queryable, institutionId: string): Promise<RoundingPolicy> {
  const r = await db.query(`SELECT settings FROM institutions WHERE id = $1`, [institutionId]);
  let st: any = r.rows[0]?.settings || {};
  if (typeof st === 'string') st = JSON.parse(st || '{}');
  const m = Number(st.roundingMultiple);
  return { roundingEnabled: st.roundingEnabled === undefined ? true : !!st.roundingEnabled, roundingMultiple: Number.isInteger(m) && m > 0 ? m : 1 };
}

/** Reads what the statement posted: its still-existing collections and their payments. */
async function readPostings(db: Queryable, institutionId: string, uploadId: string) {
  const rows = await db.query(
    `SELECT id, collection_id, payment_txn_id FROM bank_statement_transactions
     WHERE institution_id = $1 AND upload_id = $2 AND status = 'applied'`,
    [institutionId, uploadId]
  );
  const collIds = [...new Set(rows.rows.map((r: any) => r.collection_id).filter(Boolean))] as string[];
  const cols = collIds.length
    ? (await db.query(`SELECT id, collection_no, total_amount FROM collections WHERE institution_id = $1 AND id = ANY($2) ORDER BY collection_no`, [institutionId, collIds])).rows
    : [];
  const liveIds = cols.map((c: any) => c.id as string);
  const txns = liveIds.length
    ? (await db.query(
        `SELECT id, collection_id, voucher_id, student_id, month, amount, fine_added FROM transactions
         WHERE institution_id = $1 AND collection_id = ANY($2)`,
        [institutionId, liveIds]
      )).rows
    : [];
  const mine = new Set(rows.rows.map((r: any) => r.payment_txn_id).filter(Boolean));
  return { appliedRows: rows.rows.length, cols, txns, foreign: txns.filter((t: any) => !mine.has(t.id)).length };
}

/**
 * The chain recalculation needs, for each student, the voucher just before the earliest voucher it changes (it hands the
 * balance forward from it). Returns those predecessor ids so they are locked and loaded together with the rest.
 */
async function contextVoucherIds(db: Queryable, institutionId: string, voucherIds: string[]): Promise<string[]> {
  if (voucherIds.length === 0) return [];
  const vs = await db.query(`SELECT id, student_id, month FROM vouchers WHERE institution_id = $1 AND id = ANY($2)`, [institutionId, voucherIds]);
  const earliest = new Map<string, string>();
  for (const v of vs.rows) if (!earliest.has(v.student_id) || v.month < earliest.get(v.student_id)!) earliest.set(v.student_id, v.month);
  const out: string[] = [];
  for (const [student, month] of earliest) {
    const p = await db.query(
      `SELECT id FROM vouchers WHERE institution_id = $1 AND student_id = $2 AND month < $3 AND status <> 'Reversed' ORDER BY month DESC LIMIT 1`,
      [institutionId, student, month]
    );
    if (p.rows[0]) out.push(p.rows[0].id as string);
  }
  return out;
}

/**
 * Hard delete of a statement as if it had never been uploaded, in ONE database transaction:
 *  1. the collections it posted are reversed with the fee engine's own rules (vouchers, fines, later balances),
 *  2. its transactions, events, learned fragments and stored file are removed,
 *  3. the audit entries are written.
 * Nothing is visible to anyone until the whole thing commits; a locked month anywhere in it refuses everything.
 * With `dryRun` the same code runs and is rolled back, returning what it would do.
 */
export async function deleteUpload(deps: ServiceDeps, institutionId: string, uploadId: string, opts: { dryRun: true }): Promise<DeletePlan>;
export async function deleteUpload(deps: ServiceDeps, institutionId: string, uploadId: string, opts?: { dryRun?: false }): Promise<DeleteUploadResult>;
export async function deleteUpload(deps: ServiceDeps, institutionId: string, uploadId: string, opts: { dryRun?: boolean } = {}): Promise<any> {
  if (!deps.runVoucherTransaction) throw new Error('Voucher transactions are not available to the bank statement service.');
  for (let attempt = 0; attempt < 3; attempt++) {
    // Which vouchers to lock is decided from an unlocked read, then re-checked under the locks below.
    const first = await readPostings(deps.pool, institutionId, uploadId);
    const paidIds = [...new Set(first.txns.map((t: any) => t.voucher_id as string))];
    const voucherIds = [...new Set([...paidIds, ...(await contextVoucherIds(deps.pool, institutionId, paidIds))])];
    let outcome: DeleteUploadResult | null = null;
    try {
      await deps.runVoucherTransaction(institutionId, { voucherIds, includeStudentTail: true }, async (locked, { client }) => {
        const found = await client.query(
          `SELECT id, filename, fee_month, file_id FROM bank_statement_uploads WHERE institution_id = $1 AND id = $2 FOR UPDATE`,
          [institutionId, uploadId]
        );
        if (found.rows.length === 0) throw new HttpError(404, 'Statement upload not found.');
        const up = found.rows[0];

        const post = await readPostings(client, institutionId, uploadId);
        const paidNow = [...new Set(post.txns.map((t: any) => t.voucher_id as string))];
        const needed = [...paidNow, ...(await contextVoucherIds(client, institutionId, paidNow))];
        if (needed.some((id) => !locked.has(id))) {
          throw Object.assign(new Error('retry'), { code: RETRY }); // posted/changed meanwhile: re-plan with the right locks
        }

        const policy = await loadRoundingPolicy(client, institutionId);
        const before = Array.from(locked.values()) as unknown as FeeVoucher[];
        const payments = post.txns.map((t: any) => ({
          voucherId: t.voucher_id as string,
          amount: Number(t.amount),
          fineAdded: t.fine_added == null ? undefined : Number(t.fine_added),
          studentId: t.student_id as string,
        }));
        const after = payments.length ? reverseCollectionPayments(before, payments, policy) : before;
        const changed = payments.length ? getChangedVouchers(before, after) : [];

        const months = new Set<string>([up.fee_month, ...changed.map((v) => v.month), ...post.txns.map((t: any) => t.month).filter(Boolean)]);
        const lockedRes = await client.query(
          `SELECT month FROM locked_months WHERE institution_id = $1 AND month = ANY($2) ORDER BY month`,
          [institutionId, [...months]]
        );
        const lockedMonths = lockedRes.rows.map((r: any) => r.month as string);
        const counts = await client.query(`SELECT COUNT(*)::int AS n FROM bank_statement_transactions WHERE institution_id = $1 AND upload_id = $2`, [institutionId, uploadId]);
        const perCol = (id: string) => post.txns.filter((t: any) => t.collection_id === id).length;
        const plan: DeletePlan = {
          uploadId,
          filename: up.filename,
          feeMonth: up.fee_month,
          transactions: counts.rows[0].n,
          appliedRows: post.appliedRows,
          collections: post.cols.map((c: any) => ({ id: c.id, collectionNo: c.collection_no, totalAmount: Number(c.total_amount), paymentCount: perCol(c.id) })),
          paymentsToReverse: post.txns.length,
          amountToReverse: payments.reduce((s: number, p: any) => s + p.amount, 0),
          studentCount: new Set(payments.map((p: any) => p.studentId)).size,
          monthsTouched: [...months].sort(),
          lockedMonths,
          foreignPayments: post.foreign,
          blockedReason: null,
        };
        if (lockedMonths.length > 0) {
          plan.blockedReason = lockedMonths.includes(up.fee_month)
            ? `Fee books for ${up.fee_month} are locked. An Admin must unlock the month before statements can be deleted.`
            : `Deleting this statement would change locked month(s) ${lockedMonths.join(', ')}. An Admin must unlock them first.`;
        } else if (post.foreign > 0) {
          plan.blockedReason = `${post.foreign} payment(s) in this statement's collections were not posted from it, so they cannot be reversed here. Reverse those collections in Collections first.`;
        }
        if (opts.dryRun) throw new DryRun(plan);
        if (plan.blockedReason) throw new HttpError(lockedMonths.length > 0 ? 423 : 409, plan.blockedReason);

        const changedById: Record<string, any> = {};
        for (const v of changed) changedById[v.id] = v;
        return {
          writes: {
            voucherUpserts: changedById,
            deleteTransactionIds: post.txns.map((t: any) => t.id as string),
            deleteCollectionIds: post.cols.map((c: any) => c.id as string),
            afterWrites: async (db: Queryable) => {
              const frag = await db.query(
                `DELETE FROM bank_statement_fragments WHERE institution_id = $1
                   AND source_txn_id IN (SELECT id FROM bank_statement_transactions WHERE institution_id = $1 AND upload_id = $2)`,
                [institutionId, uploadId]
              );
              await db.query(
                `DELETE FROM bank_statement_events WHERE institution_id = $1
                   AND (upload_id = $2 OR txn_id IN (SELECT id FROM bank_statement_transactions WHERE institution_id = $1 AND upload_id = $2))`,
                [institutionId, uploadId]
              );
              await db.query(`DELETE FROM bank_statement_uploads WHERE institution_id = $1 AND id = $2`, [institutionId, uploadId]); // rows cascade
              let fileRemoved = false;
              if (up.file_id) {
                const gone = await db.query(
                  `DELETE FROM bank_statement_files f WHERE f.id = $1 AND f.institution_id = $2
                     AND NOT EXISTS (SELECT 1 FROM bank_statement_uploads u WHERE u.file_id = f.id)`,
                  [up.file_id, institutionId]
                );
                fileRemoved = (gone.rowCount || 0) > 0;
              }
              outcome = {
                transactions: plan.transactions,
                applied: plan.appliedRows,
                fragments: frag.rowCount || 0,
                fileRemoved,
                collectionsReversed: plan.collections.length,
                paymentsReversed: plan.paymentsToReverse,
                amountReversed: plan.amountToReverse,
              };
              if (deps.auditInTx) {
                for (const c of plan.collections) {
                  await deps.auditInTx(db, {
                    actionType: 'collection_reversal',
                    actionTitle: 'Fee Collection Reversed',
                    module: 'Collections',
                    description: `Reversed collection ${c.collectionNo} (${c.paymentCount} payment(s)) because bank statement "${plan.filename}" was deleted.`,
                    targetId: c.collectionNo,
                    targetLabel: c.collectionNo,
                    amount: c.totalAmount,
                    metadata: { collectionId: c.id, uploadId, reason: 'bank_statement_delete' },
                  });
                }
                const fines = payments.reduce((s: number, p: any) => s + (p.fineAdded || 0), 0);
                if (fines > 0) {
                  await deps.auditInTx(db, {
                    actionType: 'fine_modification',
                    actionTitle: 'Collection Late Fines Reverted',
                    module: 'Collections',
                    description: `Reverted ${fines} in late fines while deleting bank statement "${plan.filename}".`,
                    targetId: uploadId,
                    amount: fines,
                    metadata: { uploadId, finesReverted: fines },
                  });
                }
                await deps.auditInTx(db, {
                  actionType: 'bank_statement_delete',
                  actionTitle: 'Bank Statement Upload Deleted',
                  module: 'Collections',
                  description: `Deleted bank statement "${plan.filename}" (${plan.feeMonth}): ${plan.transactions} transactions, ${plan.paymentsToReverse} payment(s) reversed.`,
                  targetId: uploadId,
                  targetLabel: plan.filename,
                  month: plan.feeMonth,
                  metadata: { uploadId, collectionsReversed: plan.collections.length, amountReversed: plan.amountToReverse },
                });
              }
            },
          },
          result: null,
        };
      });
      return outcome;
    } catch (err: any) {
      if (err instanceof DryRun) return err.plan;
      if (err?.code === RETRY && attempt < 2) continue;
      if (err?.code === RETRY) throw new HttpError(409, 'This statement changed while it was being deleted. Nothing was changed; please try again.');
      throw err;
    }
  }
}

export type TxFilter = 'open' | 'all' | StatementTxStatus;

export async function listTransactions(
  db: Queryable,
  institutionId: string,
  uploadId: string,
  opts: { status?: TxFilter; q?: string } = {}
): Promise<StatementTxRow[]> {
  await getUpload(db, institutionId, uploadId);
  const status = opts.status || 'open';
  const statuses = status === 'open' ? ['pending', 'assigned'] : status === 'all' ? ['pending', 'assigned', 'applied', 'ignored', 'deposit'] : [status];
  const params: any[] = [institutionId, uploadId, statuses];
  let where = `t.institution_id = $1 AND t.upload_id = $2 AND t.status = ANY($3)`;
  if (opts.q && opts.q.trim()) {
    params.push(`%${opts.q.trim()}%`);
    where += ` AND (t.description ILIKE $4 OR t.reference ILIKE $4 OR s.name ILIKE $4 OR s.reg_no ILIKE $4)`;
  }
  const r = await db.query(`${TX_SELECT} WHERE ${where} ORDER BY t.txn_date, t.row_index`, params);
  return r.rows.map(mapTx);
}

// ---------------------------------------------------------------------------------------------
// Status transitions (pending <-> assigned, ignored, and re-opening a reversed application)
// ---------------------------------------------------------------------------------------------

async function assertTxMonthNotLocked(db: Queryable, institutionId: string, uploadId: string) {
  const u = await db.query(`SELECT fee_month FROM bank_statement_uploads WHERE id = $1 AND institution_id = $2`, [uploadId, institutionId]);
  if (u.rows.length > 0 && u.rows[0].fee_month) {
    if (await isMonthLocked(db, institutionId, u.rows[0].fee_month)) {
      throw new HttpError(423, `Fee books for ${u.rows[0].fee_month} are locked. An Admin must unlock the month first.`);
    }
  }
}

export async function lockTx(db: Queryable, institutionId: string, txId: string) {
  const r = await db.query(`SELECT * FROM bank_statement_transactions WHERE id = $1 AND institution_id = $2 FOR UPDATE`, [txId, institutionId]);
  if (r.rows.length === 0) throw new HttpError(404, 'Bank transaction not found.');
  await assertTxMonthNotLocked(db, institutionId, r.rows[0].upload_id);
  return r.rows[0];
}

export async function readTx(db: Queryable, institutionId: string, txId: string): Promise<StatementTxRow> {
  const r = await db.query(`${TX_SELECT} WHERE t.id = $1 AND t.institution_id = $2`, [txId, institutionId]);
  return mapTx(r.rows[0]);
}

export const EDITABLE = new Set(['pending', 'assigned']);

/** Saves the operator's choice of how this bank credit is recorded (Bank Deposit / Online Transfer). */
export async function setPaymentMode(deps: ServiceDeps, institutionId: string, actor: Actor, txId: string, mode: string): Promise<StatementTxRow> {
  if (!PAYMENT_MODES.has(mode)) throw new HttpError(400, 'Unknown payment method.');
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (!EDITABLE.has(t.status)) throw new HttpError(409, `This transaction is already ${t.status}; its payment method can no longer be changed.`);
    const before = effectivePaymentMode(t);
    await db.query(`UPDATE bank_statement_transactions SET payment_mode = $1 WHERE id = $2 AND institution_id = $3`, [mode, txId, institutionId]);
    await event(db, institutionId, actor, { uploadId: t.upload_id, txnId: txId, action: 'payment_mode', detail: { from: before, to: mode } });
    return readTx(db, institutionId, txId);
  });
}

export async function assignStudent(
  deps: ServiceDeps,
  institutionId: string,
  actor: Actor,
  txId: string,
  studentId: string,
  split?: { duesAmount?: number; fineAmount?: number },
  /** Set when the operator matched this credit by scanning a voucher QR code. It must be this student's voucher. */
  scannedVoucherNo?: string
): Promise<StatementTxRow> {
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (!EDITABLE.has(t.status)) throw new HttpError(409, `This transaction is already ${t.status} and can no longer be reassigned.`);
    const s = await db.query(`SELECT id FROM students WHERE id = $1 AND institution_id = $2`, [studentId, institutionId]);
    if (s.rows.length === 0) throw new HttpError(404, 'That student does not exist.');

    const upload = await getUpload(db, institutionId, t.upload_id);
    const vRes = await db.query(
      `SELECT id, voucher_no, due_date, late_fee_rate, net_due, amount_paid, status
       FROM vouchers
       WHERE institution_id = $1 AND student_id = $2 AND month = $3 AND status <> 'Reversed'`,
      [institutionId, studentId, upload.feeMonth]
    );
    const v = vRes.rows[0] || null;
    const amount = num(t.amount);

    // The QR note is only kept when the scanned voucher really is this student's voucher for the month.
    const scanned = scannedVoucherNo ? String(scannedVoucherNo).trim() : '';
    if (scanned && (!v || String(v.voucher_no).toLowerCase() !== scanned.toLowerCase())) {
      throw new HttpError(409, `The scanned voucher ${scanned} does not belong to this student's voucher for ${upload.feeMonth}.`);
    }
    const matchedVia = scanned ? 'qr' : null;
    const matchedVoucherNo = scanned ? String(v.voucher_no) : null;

    let dues = amount;
    let fine = 0;

    if (split?.duesAmount !== undefined && split?.fineAmount !== undefined) {
      dues = Math.max(0, num(split.duesAmount));
      fine = Math.max(0, num(split.fineAmount));
      if (dues + fine > amount + 0.01) {
        throw new HttpError(400, `The sum of base dues (${dues}) and fine (${fine}) cannot exceed the credit amount (${amount}).`);
      }
    } else if (v) {
      const outstanding = Math.max(0, Number(v.net_due) - Number(v.amount_paid));
      const vDueDate = v.due_date ? String(v.due_date).trim().slice(0, 10) : null;
      const txDate = t.txn_date ? String(t.txn_date).trim().slice(0, 10) : null;
      const lateRate = Number(v.late_fee_rate || 0);

      if (vDueDate && txDate && txDate > vDueDate && lateRate > 0) {
        dues = Math.min(outstanding, amount);
        fine = Math.min(lateRate, Math.max(0, amount - dues));
      } else {
        dues = Math.min(outstanding, amount);
        fine = 0;
      }
    }

    await db.query(
      `UPDATE bank_statement_transactions
       SET status='assigned', student_id=$1, assigned_by=$2, assigned_by_name=$3, assigned_at=NOW(),
           voucher_id=$4, dues_amount=$5, fine_amount=$6, matched_via=$9, matched_voucher_no=$10
       WHERE id=$7 AND institution_id=$8`,
      [studentId, actor.id, actor.name, v?.id ?? null, dues, fine, txId, institutionId, matchedVia, matchedVoucherNo]
    );
    await event(db, institutionId, actor, {
      uploadId: t.upload_id,
      txnId: txId,
      action: 'assign',
      from: t.student_id,
      to: studentId,
      detail: { voucherId: v?.id ?? null, duesAmount: dues, fineAmount: fine, ...(matchedVia ? { matchedVia, matchedVoucherNo } : {}) }
    });
    return readTx(db, institutionId, txId);
  });
}

export async function updateTxSplit(
  deps: ServiceDeps,
  institutionId: string,
  actor: Actor,
  txId: string,
  duesAmount: number,
  fineAmount: number
): Promise<StatementTxRow> {
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (t.status !== 'assigned') {
      throw new HttpError(409, 'Only assigned transactions can have their dues/fine split updated.');
    }
    const amount = num(t.amount);
    const dues = Math.max(0, num(duesAmount));
    const fine = Math.max(0, num(fineAmount));
    if (dues + fine > amount + 0.01) {
      throw new HttpError(400, `The sum of base dues (${dues}) and fine (${fine}) cannot exceed the credit amount (${amount}).`);
    }
    await db.query(
      `UPDATE bank_statement_transactions
       SET dues_amount = $1, fine_amount = $2
       WHERE id = $3 AND institution_id = $4`,
      [dues, fine, txId, institutionId]
    );
    await event(db, institutionId, actor, {
      uploadId: t.upload_id,
      txnId: txId,
      action: 'update_split',
      detail: { duesAmount: dues, fineAmount: fine }
    });
    return readTx(db, institutionId, txId);
  });
}

export async function unassignStudent(deps: ServiceDeps, institutionId: string, actor: Actor, txId: string): Promise<StatementTxRow> {
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (t.status !== 'assigned') {
      if (t.status === 'pending') return readTx(db, institutionId, txId);
      throw new HttpError(409, `This transaction is already ${t.status}.`);
    }
    await db.query(
      `UPDATE bank_statement_transactions
       SET status='pending', student_id=NULL, assigned_by=NULL, assigned_by_name=NULL, assigned_at=NULL,
           voucher_id=NULL, dues_amount=NULL, fine_amount=NULL, matched_via=NULL, matched_voucher_no=NULL
       WHERE id=$1 AND institution_id=$2`,
      [txId, institutionId]
    );
    await event(db, institutionId, actor, { uploadId: t.upload_id, txnId: txId, action: 'unassign', from: t.student_id });
    return readTx(db, institutionId, txId);
  });
}

export async function ignoreTransaction(deps: ServiceDeps, institutionId: string, actor: Actor, txId: string, reason?: string): Promise<StatementTxRow> {
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (!EDITABLE.has(t.status)) throw new HttpError(409, `This transaction is already ${t.status}.`);
    await db.query(
      `UPDATE bank_statement_transactions
       SET status='ignored', student_id=NULL, assigned_by=NULL, assigned_by_name=NULL, assigned_at=NULL,
           ignore_reason=$1, ignored_by=$2, ignored_at=NOW()
       WHERE id=$3 AND institution_id=$4`,
      [(reason || '').trim().slice(0, 500) || null, actor.id, txId, institutionId]
    );
    await event(db, institutionId, actor, { uploadId: t.upload_id, txnId: txId, action: 'ignore', from: t.student_id, detail: { reason: reason || null } });
    return readTx(db, institutionId, txId);
  });
}

export async function unignoreTransaction(deps: ServiceDeps, institutionId: string, actor: Actor, txId: string): Promise<StatementTxRow> {
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (t.status !== 'ignored') throw new HttpError(409, 'Only an ignored transaction can be restored.');
    await db.query(
      `UPDATE bank_statement_transactions SET status='pending', ignore_reason=NULL, ignored_by=NULL, ignored_at=NULL WHERE id=$1 AND institution_id=$2`,
      [txId, institutionId]
    );
    await event(db, institutionId, actor, { uploadId: t.upload_id, txnId: txId, action: 'unignore' });
    return readTx(db, institutionId, txId);
  });
}

/**
 * An applied transaction whose collection has since been reversed/deleted in Collections is put back to
 * "assigned" (same student) so it can be applied again. A still-valid application can never be reopened.
 */
export async function reopenTransaction(deps: ServiceDeps, institutionId: string, actor: Actor, txId: string): Promise<StatementTxRow> {
  return deps.withTx(async (db) => {
    const t = await lockTx(db, institutionId, txId);
    if (t.status !== 'applied') throw new HttpError(409, 'Only an applied transaction can be reopened.');
    const col = await db.query(`SELECT 1 FROM collections WHERE id = $1 AND institution_id = $2`, [t.collection_id, institutionId]);
    if (col.rows.length > 0) {
      throw new HttpError(409, 'Its collection still exists. Reverse the collection in Collections first, then reopen it here.');
    }
    await db.query(
      `UPDATE bank_statement_transactions
       SET status='assigned', collection_id=NULL, payment_txn_id=NULL, voucher_id=NULL, applied_by=NULL, applied_by_name=NULL, applied_at=NULL
       WHERE id=$1 AND institution_id=$2`,
      [txId, institutionId]
    );
    await event(db, institutionId, actor, { uploadId: t.upload_id, txnId: txId, action: 'reopen', to: t.student_id, detail: { collectionId: t.collection_id } });
    return readTx(db, institutionId, txId);
  });
}

// ---------------------------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------------------------

/** Top suggestions for every open transaction of an upload (one fragment lookup for the whole batch). */
export async function suggestionsForUpload(db: Queryable, institutionId: string, uploadId: string, limit = 5): Promise<Record<string, Suggestion[]>> {
  const upload = await getUpload(db, institutionId, uploadId);
  const ctx = await loadMonthVouchers(db, institutionId, upload.feeMonth);
  const rows = (
    await db.query(
      `SELECT id, txn_date, amount, description, reference, status, student_id FROM bank_statement_transactions
       WHERE institution_id = $1 AND upload_id = $2 AND status IN ('pending','assigned','applied')`,
      [institutionId, uploadId]
    )
  ).rows;
  const assignedBy = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.student_id && (r.status === 'assigned' || r.status === 'applied')) {
      const s = assignedBy.get(r.student_id) || new Set<string>();
      s.add(r.id);
      assignedBy.set(r.student_id, s);
    }
  }
  const elsewhere = (txId: string) => {
    const out = new Set<string>();
    for (const [studentId, txs] of assignedBy) if ([...txs].some((id) => id !== txId)) out.add(studentId);
    return out;
  };
  const open = rows
    .filter((r) => r.status === 'pending' || r.status === 'assigned')
    .map((r) => ({ id: r.id, amount: num(r.amount), date: r.txn_date, description: r.description, reference: r.reference }));
  const result = await suggestForTransactions(db, institutionId, ctx, open, elsewhere, limit);
  return Object.fromEntries(result);
}

/** Suggestions for one transaction, optionally filtered by what the operator typed in the search box. */
export async function suggestionsForTransaction(
  deps: ServiceDeps,
  institutionId: string,
  txId: string,
  q?: string,
  limit = 8
): Promise<Suggestion[]> {
  const db = deps.pool;
  const t = (await db.query(`SELECT * FROM bank_statement_transactions WHERE id = $1 AND institution_id = $2`, [txId, institutionId])).rows[0];
  if (!t) throw new HttpError(404, 'Bank transaction not found.');
  const upload = await getUpload(db, institutionId, t.upload_id);
  const ctx = await loadMonthVouchers(db, institutionId, upload.feeMonth);
  const assigned = new Set<string>(
    (
      await db.query(
        `SELECT DISTINCT student_id FROM bank_statement_transactions
         WHERE institution_id = $1 AND upload_id = $2 AND id <> $3 AND status IN ('assigned','applied') AND student_id IS NOT NULL`,
        [institutionId, t.upload_id, txId]
      )
    ).rows.map((r: any) => r.student_id)
  );
  const amount = num(t.amount);

  if (!q || !q.trim()) {
    const m = await suggestForTransactions(
      db,
      institutionId,
      ctx,
      [{ id: txId, amount, date: t.txn_date, description: t.description, reference: t.reference }],
      () => assigned,
      limit
    );
    return m.get(txId) || [];
  }

  const ids = await deps.searchStudentIds(institutionId, q.trim(), 20);
  if (ids.length === 0) return [];
  const rows = await lookupFragments(db, institutionId, lookupTexts(t.description, t.reference || undefined).map((f) => f.text));
  const history = scoreHistory(rows);
  const students = await loadStudents(db, institutionId, ids);
  const out: Suggestion[] = [];
  for (const id of ids) {
    const st = students.get(id);
    if (!st) continue;
    const v = ctx.vouchers.get(id) || null;
    const { score, reasons, suggestedDues, suggestedFine, isOverdue } = scoreCandidate(
      amount,
      { history: history.get(id) || null, voucher: v, assignedInUpload: assigned.has(id) },
      t.txn_date
    );
    out.push(
      toSuggestion(
        st,
        score,
        reasons.length ? reasons : ['Matches your search'],
        v,
        assigned.has(id),
        suggestedDues,
        suggestedFine,
        isOverdue
      )
    );
  }
  // Search order (best text match first) is the tie-breaker; signals reorder within it.
  const order = new Map(ids.map((id, i) => [id, i]));
  out.sort((a, b) => b.score - a.score || (order.get(a.studentId) ?? 0) - (order.get(b.studentId) ?? 0));
  return out.slice(0, limit * 2);
}

/** What a scanned voucher QR code means for one bank credit: the student to assign, or why it cannot be used. */
export type ScanLookup = { ok: true; suggestion: Suggestion } | { ok: false; reason: string };

/**
 * Turns a scanned voucher number into the student for this bank credit, as if the operator had typed the student in.
 * The voucher validity rules apply (reversed, carried forward, not the student's latest, wrong month). A voucher that is
 * already paid is allowed (a duplicate payment becomes advance credit), as is a student already assigned elsewhere in
 * the statement; both stay visible on the suggestion.
 */
export async function scanLookupForTransaction(deps: ServiceDeps, institutionId: string, txId: string, rawCode: string): Promise<ScanLookup> {
  const db = deps.pool;
  const code = cleanScanCode(rawCode);
  if (!code) return { ok: false, reason: 'Empty scan.' };
  const t = (await db.query(`SELECT * FROM bank_statement_transactions WHERE id = $1 AND institution_id = $2`, [txId, institutionId])).rows[0];
  if (!t) throw new HttpError(404, 'Bank transaction not found.');
  const upload = await getUpload(db, institutionId, t.upload_id);

  // The generic voucher rules (unknown, reversed, carried, locked month, not the latest) come from the one shared lookup.
  const found = await resolveScannedVoucher(db, institutionId, code);
  if ('reason' in found) return { ok: false, reason: found.reason };
  const v = { id: found.voucher.voucherId, voucher_no: found.voucher.voucherNo, student_id: found.voucher.studentId, month: found.voucher.month };
  if (v.month !== upload.feeMonth) {
    return { ok: false, reason: `${v.voucher_no} is a ${v.month} voucher, but this statement is for ${upload.feeMonth}.` };
  }
  const ctx = await loadMonthVouchers(db, institutionId, upload.feeMonth);
  const hint = ctx.vouchers.get(v.student_id) || null;
  if (!hint || hint.voucherId !== v.id) return { ok: false, reason: `${v.voucher_no} is not the student's voucher for this statement's month.` };
  if (!hint.payable) return { ok: false, reason: hint.blockedReason || `${v.voucher_no} cannot accept payment.` };

  const assigned = new Set<string>(
    (
      await db.query(
        `SELECT DISTINCT student_id FROM bank_statement_transactions
         WHERE institution_id = $1 AND upload_id = $2 AND id <> $3 AND status IN ('assigned','applied') AND student_id IS NOT NULL`,
        [institutionId, t.upload_id, txId]
      )
    ).rows.map((r: any) => r.student_id)
  );
  const st = (await loadStudents(db, institutionId, [v.student_id])).get(v.student_id);
  if (!st) return { ok: false, reason: 'The student for this voucher no longer exists.' };
  const rows = await lookupFragments(db, institutionId, lookupTexts(t.description, t.reference || undefined).map((f) => f.text));
  const history = scoreHistory(rows);
  const { score, reasons, suggestedDues, suggestedFine, isOverdue } = scoreCandidate(
    num(t.amount),
    { history: history.get(v.student_id) || null, voucher: hint, assignedInUpload: assigned.has(v.student_id) },
    t.txn_date
  );
  return {
    ok: true,
    suggestion: toSuggestion(st, score, ['Matched by scanned voucher ' + v.voucher_no, ...reasons], hint, assigned.has(v.student_id), suggestedDues, suggestedFine, isOverdue),
  };
}

// ---------------------------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------------------------

/** Bank credits that came through a transfer channel are recorded as Online Transfer, the rest as Bank Deposit. */
export function inferPaymentMode(description: string): 'OnlineTransfer' | 'BankDeposit' {
  return /\b(IBFT|RAAST|ONLINE|MOBILE|APP|1LINK|INTERNET|IB|TRANSFER|TRF|NIFT)\b/i.test(description) ? 'OnlineTransfer' : 'BankDeposit';
}

export async function previewApply(db: Queryable, institutionId: string, uploadId: string, txIds?: string[]): Promise<ApplyPreview> {
  const upload = await getUpload(db, institutionId, uploadId);
  const params: any[] = [institutionId, uploadId];
  let extra = '';
  if (txIds && txIds.length > 0) {
    params.push(txIds);
    extra = ` AND t.id = ANY($3)`;
  }
  const rows = (
    await db.query(`${TX_SELECT} WHERE t.institution_id = $1 AND t.upload_id = $2 AND t.status = 'assigned'${extra} ORDER BY t.txn_date, t.row_index`, params)
  ).rows;
  const monthLocked = await isMonthLocked(db, institutionId, upload.feeMonth);
  const ctx = await loadMonthVouchers(db, institutionId, upload.feeMonth);

  const out: ApplyPreviewRow[] = rows.map((r) => {
    const amount = num(r.amount);
    const v = r.student_id ? ctx.vouchers.get(r.student_id) : undefined;
    let blocked: string | null = null;
    if (!r.s_name) blocked = 'The assigned student no longer exists.';
    else if (monthLocked) blocked = `Fee books for ${upload.feeMonth} are locked.`;
    else if (!v) blocked = `${r.s_name} has no fee voucher for ${upload.feeMonth}. Generate the voucher first.`;
    else if (v.status === 'Reversed') blocked = `Voucher ${v.voucherNo} is reversed.`;
    else if (!v.payable) blocked = v.blockedReason;
    const outstanding = v ? v.outstanding : null;

    let duesAmount = r.dues_amount !== null && r.dues_amount !== undefined ? num(r.dues_amount) : amount;
    let fineAmount = r.fine_amount !== null && r.fine_amount !== undefined ? num(r.fine_amount) : 0;

    if (r.dues_amount === null || r.dues_amount === undefined) {
      if (v) {
        const isLate = !!(v.dueDate && r.txn_date && r.txn_date.slice(0, 10) > v.dueDate.slice(0, 10));
        const lateFee = Number(v.lateFeeRate || 0);
        if (isLate && lateFee > 0) {
          duesAmount = Math.min(v.outstanding, amount);
          fineAmount = Math.min(lateFee, Math.max(0, amount - duesAmount));
        } else {
          duesAmount = Math.min(v.outstanding, amount);
          fineAmount = 0;
        }
      }
    }

    const totalAllocated = duesAmount + fineAmount;
    const excess = Math.max(0, Math.round((amount - totalAllocated) * 100) / 100);

    return {
      txId: r.id,
      rowIndex: r.row_index,
      date: r.txn_date,
      amount,
      description: r.description,
      studentId: r.student_id,
      studentName: r.s_name || null,
      studentRegNo: r.s_reg_no || null,
      voucherId: v?.voucherId ?? null,
      voucherNo: v?.voucherNo ?? null,
      outstanding,
      duesAmount,
      fineAmount,
      excess,
      paymentMode: effectivePaymentMode(r),
      matchedVia: r.matched_via === 'qr' ? 'qr' : null,
      ready: blocked === null,
      blockedReason: blocked,
    };
  });
  const ready = out.filter((r) => r.ready);
  const money = (n: number) => Math.round(n * 100) / 100;
  const totals = {
    duesTotal: money(ready.reduce((n, r) => n + r.duesAmount, 0)),
    fineTotal: money(ready.reduce((n, r) => n + r.fineAmount, 0)),
    fineCount: ready.filter((r) => r.fineAmount > 0).length,
    excessTotal: money(ready.reduce((n, r) => n + r.excess, 0)),
    excessCount: ready.filter((r) => r.excess > 0).length,
    partialCount: ready.filter((r) => r.excess <= 0 && r.outstanding !== null && r.duesAmount < r.outstanding).length,
  };
  return {
    feeMonth: upload.feeMonth,
    monthLocked,
    rows: out,
    readyCount: ready.length,
    blockedCount: out.length - ready.length,
    readyTotal: Math.round(ready.reduce((s, r) => s + r.amount, 0) * 100) / 100,
    totals,
  };
}

export async function applyAssigned(
  deps: ServiceDeps,
  institutionId: string,
  actor: Actor,
  uploadId: string,
  opts: { txIds?: string[] } = {}
): Promise<ApplyResult> {
  if (!deps.receivePayments) throw new Error('Bank statements: receivePayments is not wired.');
  const upload = await getUpload(deps.pool, institutionId, uploadId);
  if (upload.feeMonth && (await isMonthLocked(deps.pool, institutionId, upload.feeMonth))) {
    throw new HttpError(423, `Fee books for ${upload.feeMonth} are locked. An Admin must unlock the month before fee collections can be applied.`);
  }
  const preview = await previewApply(deps.pool, institutionId, uploadId, opts.txIds);
  const ready = preview.rows.filter((r) => r.ready);
  const skipped = preview.rows.filter((r) => !r.ready).map((r) => ({ txId: r.txId, reason: r.blockedReason || 'Not ready' }));
  if (ready.length === 0) {
    throw new HttpError(409, preview.rows.length === 0 ? 'No assigned transactions to apply.' : `Nothing is ready to apply. ${skipped[0]?.reason || ''}`.trim());
  }

  const rowsById = new Map(ready.map((r) => [r.txId, r]));
  const payments = ready.map((r) => ({
    id: `txn-bs-${r.txId}`,
    voucherId: r.voucherId as string,
    amount: r.amount,
    fineAdded: r.fineAmount > 0 ? r.fineAmount : undefined,
    paymentMode: r.paymentMode, // each row's own method: the operator's choice, else the guess from the narration
    referenceNo: undefined as string | undefined,
    notes: `Bank statement ${upload.filename}: ${r.description.slice(0, 160)}${r.matchedVia === 'qr' ? ' [matched by voucher QR]' : ''}`,
    date: r.date,
  }));
  // The bank's own reference (when it printed one) is kept as the payment's reference number.
  const refs = (await deps.pool.query(`SELECT id, reference FROM bank_statement_transactions WHERE institution_id = $1 AND id = ANY($2)`, [institutionId, ready.map((r) => r.txId)])).rows;
  const refById = new Map(refs.map((r: any) => [r.id, r.reference as string | null]));
  payments.forEach((p, i) => {
    p.referenceNo = refById.get(ready[i].txId) || undefined;
  });

  const earliest = ready.map((r) => r.date).sort()[0];
  const result = await deps.receivePayments(
    institutionId,
    {
      payments,
      date: earliest,
      collectionNotes: `Bank statement ${upload.filename} (${upload.feeMonth}): ${ready.length} payment(s)`,
      isBulkImport: true,
      source: 'bank',
    },
    {
      // Runs inside the SAME database transaction as the voucher/collection writes: either the payments are
      // recorded AND the bank rows are marked applied, or neither happens.
      afterWrites: async (db, res) => {
        // Serialise with a delete of this statement (which reverses its collections): whoever locks the upload first wins.
        const alive = await db.query(`SELECT 1 FROM bank_statement_uploads WHERE institution_id = $1 AND id = $2 FOR UPDATE`, [institutionId, uploadId]);
        if (alive.rows.length === 0) {
          throw new HttpError(409, 'This statement was deleted while the payments were being posted. Nothing was recorded.');
        }
        const ids = ready.map((r) => r.txId);
        const upd = await db.query(
          `UPDATE bank_statement_transactions t
           SET status = 'applied', collection_id = $1, payment_txn_id = u.pid, voucher_id = u.vid,
               applied_by = $2, applied_by_name = $3, applied_at = NOW()
           FROM unnest($4::text[], $5::text[], $6::text[], $7::text[]) AS u(id, pid, vid, sid)
           WHERE t.id = u.id AND t.institution_id = $8 AND t.status = 'assigned' AND t.student_id = u.sid`,
          [
            res.collection.id, actor.id, actor.name,
            ids, ids.map((id) => `txn-bs-${id}`), ids.map((id) => rowsById.get(id)!.voucherId), ids.map((id) => rowsById.get(id)!.studentId),
            institutionId,
          ]
        );
        if ((upd.rowCount ?? 0) !== ids.length) {
          throw Object.assign(
            new Error('Some transactions were changed by someone else while applying. Nothing was recorded — reload and try again.'),
            { httpStatus: 409 }
          );
        }

        // Historical fragments: only operator-verified (applied) transactions may teach the suggestion engine.
        const full = (await db.query(`SELECT id, description, reference, student_id FROM bank_statement_transactions WHERE institution_id = $1 AND id = ANY($2)`, [institutionId, ids])).rows;
        const frag = new Map<string, { student: string; text: string; kind: string; src: string; hits: number }>();
        for (const t of full) {
          for (const f of extractFragments(t.description, t.reference || undefined)) {
            const key = `${t.student_id}\u0000${f.text}`;
            const cur = frag.get(key);
            if (cur) cur.hits++;
            else frag.set(key, { student: t.student_id, text: f.text, kind: f.kind, src: t.id, hits: 1 });
          }
        }
        if (frag.size > 0) {
          const list = [...frag.values()];
          await db.query(
            `INSERT INTO bank_statement_fragments (institution_id, student_id, fragment, kind, hits, source_txn_id)
             SELECT $1, u.student, u.fragment, u.kind, u.hits, u.src
             FROM unnest($2::text[], $3::text[], $4::text[], $5::int[], $6::text[]) AS u(student, fragment, kind, hits, src)
             ON CONFLICT (institution_id, student_id, fragment)
             DO UPDATE SET hits = bank_statement_fragments.hits + EXCLUDED.hits, last_seen_at = NOW()`,
            [institutionId, list.map((x) => x.student), list.map((x) => x.text), list.map((x) => x.kind), list.map((x) => x.hits), list.map((x) => x.src)]
          );
        }

        for (const id of ids) {
          await event(db, institutionId, actor, {
            uploadId, txnId: id, action: 'apply', to: rowsById.get(id)!.studentId,
            detail: { collectionId: res.collection.id, collectionNo: res.collection.collectionNo, voucherId: rowsById.get(id)!.voucherId, amount: rowsById.get(id)!.amount },
          });
        }
        if (deps.auditInTx) {
          await deps.auditInTx(db, {
            actionType: 'bank_statement_apply',
            actionTitle: 'Bank Statement Payments Applied',
            module: 'Collections',
            description: `Applied ${ids.length} bank-statement payment(s) from ${upload.filename} for ${upload.feeMonth} (${res.collection.collectionNo}).`,
            targetId: res.collection.collectionNo,
            targetLabel: `${ids.length} payment(s) from ${upload.filename}`,
            month: upload.feeMonth,
            amount: res.collection.totalAmount,
            metadata: { uploadId, transactionIds: ids },
          });
        }
      },
    }
  );

  return {
    collectionId: result.collection.id,
    collectionNo: result.collection.collectionNo,
    appliedCount: ready.length,
    totalAmount: result.collection.totalAmount,
    skipped,
  };
}
