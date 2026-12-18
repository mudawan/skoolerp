// Types shared by the Bank Statement Collections Loader's server and screen.
// Nothing here may import from either side: it is plain data shapes and tiny helpers.

export const FEE_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `duplicate` rows exist only to record that an upload contained an already-known transaction. */
export type StatementTxStatus = 'pending' | 'assigned' | 'applied' | 'ignored' | 'duplicate' | 'deposit';

export type PaymentMode = 'BankDeposit' | 'OnlineTransfer' | 'SchoolCashier';

export interface AdapterInfo {
  id: string;
  version: string;
  label: string;
  formats: Array<'csv' | 'xlsx'>;
}

export interface StatementUploadSummary {
  id: string;
  feeMonth: string;
  filename: string;
  adapterId: string | null;
  adapterVersion: string | null;
  bankName: string | null;
  accountNumber: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  parseStatus: 'parsed' | 'failed';
  parseError: string | null;
  warnings: string[];
  /** Another upload of byte-identical content existed before this one. */
  totalCredits: number;
  newCount: number;
  duplicateCount: number;
  uploadedBy: string | null;
  uploadedByName: string | null;
  uploadedAt: string;
  fileFormat: 'xlsx' | 'csv' | null;
  bankAccountId: string | null;
  bankAccountLabel: string | null;
  openingBalance: number | null;
  closingBalance: number | null;
  debitTotal: number | null;
  creditTotal: number | null;
  rowCount: number | null;
  /** How this statement chained onto earlier ones for the account. */
  chainStatus: 'first' | 'legacy' | 'continues' | 'overlaps' | 'catch-up' | 'within' | null;
  counts: { pending: number; assigned: number; applied: number; ignored: number; deposit: number };
  amounts: { pending: number; assigned: number; applied: number; ignored: number; deposit: number };
}

export interface StatementTxRow {
  id: string;
  uploadId: string;
  rowIndex: number;
  date: string;
  amount: number;
  description: string;
  reference: string | null;
  balance: number | null;
  status: StatementTxStatus;
  studentId: string | null;
  studentName: string | null;
  studentRegNo: string | null;
  studentClass: string | null;
  studentStatus: string | null;
  ignoreReason: string | null;
  assignedByName: string | null;
  assignedAt: string | null;
  appliedByName: string | null;
  appliedAt: string | null;
  /** How this payment will be (or was) recorded. A guess from the narration until the operator chooses. */
  paymentMode: PaymentMode;
  /** True while paymentMode is only the guess from the narration (nothing chosen/saved yet). */
  paymentModeGuessed: boolean;
  /** 'qr' when the student was matched by scanning a voucher QR code; null for any other assignment. */
  matchedVia: 'qr' | null;
  /** The voucher number that was scanned, when matchedVia is 'qr'. */
  matchedVoucherNo: string | null;
  /** Set when this credit is a cashier deposit: the collection date it covers and what it is linked to now. */
  deposit?: { date: string | null; count: number; total: number; /** Linked payments changed or disappeared since. */ broken: boolean } | null;
  collectionId: string | null;
  collectionNo: string | null;
  /** Applied, but the collection it created has since been deleted/reversed. */
  collectionMissing: boolean;
  duesAmount?: number | null;
  fineAmount?: number | null;
  voucherDueDate?: string | null;
  voucherLateFeeRate?: number | null;
  isOverdue?: boolean;
}

export interface VoucherHint {
  voucherId: string;
  voucherNo: string;
  month: string;
  status: string;
  outstanding: number;
  /** False when the voucher cannot take a payment (carried, reversed, or a later voucher exists). */
  payable: boolean;
  blockedReason: string | null;
  dueDate?: string | null;
  lateFeeRate?: number;
}

export interface Suggestion {
  studentId: string;
  name: string;
  regNo: string;
  className: string | null;
  fatherName: string | null;
  status: string;
  score: number;
  reasons: string[];
  voucher: VoucherHint | null;
  assignedInUpload: boolean;
  suggestedDues?: number;
  suggestedFine?: number;
  isOverdue?: boolean;
}

export interface ApplyPreviewRow {
  txId: string;
  rowIndex: number;
  date: string;
  amount: number;
  description: string;
  studentId: string | null;
  studentName: string | null;
  studentRegNo: string | null;
  voucherId: string | null;
  voucherNo: string | null;
  outstanding: number | null;
  duesAmount: number;
  fineAmount: number;
  /** Amount above what the voucher still owes; the fee engine holds it as advance credit. */
  excess: number;
  paymentMode: PaymentMode;
  matchedVia: 'qr' | null;
  ready: boolean;
  blockedReason: string | null;
}

export interface ApplyPreview {
  feeMonth: string;
  monthLocked: boolean;
  rows: ApplyPreviewRow[];
  readyCount: number;
  blockedCount: number;
  readyTotal: number;
  /** Totals over the rows that are ready, so the confirmation can summarise without listing every student. */
  totals: { duesTotal: number; fineTotal: number; fineCount: number; excessTotal: number; excessCount: number; partialCount: number };
}

export interface ApplyResult {
  collectionId: string;
  collectionNo: string;
  appliedCount: number;
  totalAmount: number;
  skipped: Array<{ txId: string; reason: string }>;
}

/** What deleting a statement will do (computed by the server; same code as the delete itself). */
export interface DeletePlan {
  uploadId: string;
  filename: string;
  feeMonth: string;
  transactions: number;
  appliedRows: number;
  collections: Array<{ id: string; collectionNo: string; totalAmount: number; paymentCount: number }>;
  paymentsToReverse: number;
  amountToReverse: number;
  studentCount: number;
  monthsTouched: string[];
  lockedMonths: string[];
  foreignPayments: number;
  blockedReason: string | null;
}

/** One SchoolCashier payment belonging to a collection date candidate. */
export interface CashierDepositPayment {
  id: string;
  studentName: string | null;
  studentRegNo: string | null;
  amount: number;
  collectionNo: string | null;
}

/** SchoolCashier payments of one collection date that no deposit covers yet. */
export interface CashierDepositGroup {
  date: string;
  count: number;
  total: number;
  /** The date's total equals the bank credit exactly. */
  exact: boolean;
  payments: CashierDepositPayment[];
}

export type CashierPaymentSortField = 'collectionNo' | 'studentRegNo' | 'studentName' | 'amount';
export type CashierPaymentSortDir = 'asc' | 'desc';

const compareText = (a: string | null | undefined, b: string | null | undefined, dir: CashierPaymentSortDir): number => {
  const sa = (a ?? '').trim();
  const sb = (b ?? '').trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  const cmp = sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
  return dir === 'asc' ? cmp : -cmp;
};

/** Sort a collection date's cashier payments for display without mutating the input array. */
export function sortCashierPayments<T extends CashierDepositPayment>(
  payments: readonly T[],
  field: CashierPaymentSortField,
  dir: CashierPaymentSortDir = 'asc'
): T[] {
  return [...payments].sort((a, b) => {
    let cmp = 0;
    if (field === 'amount') {
      cmp = dir === 'asc' ? a.amount - b.amount : b.amount - a.amount;
    } else if (field === 'collectionNo') {
      cmp = compareText(a.collectionNo, b.collectionNo, dir);
    } else if (field === 'studentRegNo') {
      cmp = compareText(a.studentRegNo, b.studentRegNo, dir);
    } else {
      cmp = compareText(a.studentName, b.studentName, dir);
    }
    if (cmp !== 0) return cmp;
    const tieCol = compareText(a.collectionNo, b.collectionNo, 'asc');
    if (tieCol !== 0) return tieCol;
    return a.id.localeCompare(b.id);
  });
}

export interface CashierUndeposited {
  count: number;
  total: number;
  oldestDate: string | null;
}

export type StatementTxTab = 'open' | 'applied' | 'deposit' | 'ignored';
export type StatementTxSortField = 'rowIndex' | 'date' | 'amount' | 'narration' | 'allocation' | 'paymentMode' | 'fee' | 'fine';

const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  BankDeposit: 'Bank Deposit',
  OnlineTransfer: 'Online Transfer',
  SchoolCashier: 'School Cashier',
};

const statementColumnValue = (
  tx: StatementTxRow,
  field: StatementTxSortField,
  tab: StatementTxTab
): string | number | null => {
  switch (field) {
    case 'rowIndex':
      return tx.rowIndex;
    case 'date':
      return tx.date || null;
    case 'amount':
      return tx.amount;
    case 'narration':
      return (tx.description || tx.reference || '').trim() || null;
    case 'allocation':
      if (tab === 'open') return tx.studentName || null;
      if (tab === 'applied') return tx.studentName || tx.collectionNo || null;
      if (tab === 'deposit') return tx.deposit?.date || tx.ignoreReason || null;
      return tx.ignoreReason || 'Excluded from fee collections';
    case 'paymentMode':
      return tab === 'ignored' ? null : PAYMENT_MODE_LABEL[tx.paymentMode] || tx.paymentMode;
    case 'fee':
      return tx.status === 'assigned' || tx.status === 'applied' ? tx.duesAmount ?? tx.amount : null;
    case 'fine':
      return tx.status === 'assigned' || tx.status === 'applied' ? tx.fineAmount ?? 0 : null;
  }
};

/** Sort parsed bank statement transaction rows without mutating the input array. */
export function sortStatementRows<T extends StatementTxRow>(
  rows: readonly T[],
  field: StatementTxSortField | null,
  dir: CashierPaymentSortDir = 'asc',
  tab: StatementTxTab = 'open'
): T[] {
  if (!field) return [...rows];
  return [...rows].sort((a, b) => {
    const av = statementColumnValue(a, field, tab);
    const bv = statementColumnValue(b, field, tab);
    const aEmpty = av === null || av === undefined || av === '';
    const bEmpty = bv === null || bv === undefined || bv === '';
    if (aEmpty && bEmpty) return a.rowIndex - b.rowIndex;
    if (aEmpty) return 1;
    if (bEmpty) return -1;
    let cmp: number;
    if (typeof av === 'number' && typeof bv === 'number') {
      cmp = dir === 'asc' ? av - bv : bv - av;
    } else {
      cmp = compareText(String(av), String(bv), dir);
    }
    if (cmp !== 0) return cmp;
    return a.rowIndex - b.rowIndex;
  });
}

