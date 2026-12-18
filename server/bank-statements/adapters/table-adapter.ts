import ExcelJS from 'exceljs';
import { parseCsvLine, detectCsvDelimiter, stripBom } from '../../../src/utils/csv';
import {
  AdapterError,
  type LedgerRow,
  type ParsedStatement,
  type ParsedTransaction,
  type StatementAdapter,
  type StatementInput,
} from '../types';
import { fileExt, parseAmount, parseDate, toMinor } from '../parse-utils';

// The upload policy: ONE fixed layout, read from an .xlsx or a .csv by the same code, and checked strictly.
//   Required columns: Date | Description | Debit | Credit | Balance      Optional: Reference
// A file that breaks any rule is rejected as a whole (nothing is skipped or guessed) with the exact row and column.

type Cell = unknown;
export type Role = 'date' | 'description' | 'debit' | 'credit' | 'balance' | 'reference';
type ColumnMap = Partial<Record<Role, number>>;

export const REQUIRED_ROLES: Role[] = ['date', 'description', 'debit', 'credit', 'balance'];
export const ROLE_LABEL: Record<Role, string> = {
  date: 'Date',
  description: 'Description',
  debit: 'Debit',
  credit: 'Credit',
  balance: 'Balance',
  reference: 'Reference',
};

/** Accepted heading names per column (compared in lower case with every non-letter/digit removed). Add a bank's wording here. */
export const HEADER_ALIASES: Record<Role, string[]> = {
  date: ['date', 'txndate', 'transactiondate', 'postingdate', 'trandate', 'bookingdate'],
  description: ['description', 'narration', 'particulars', 'details', 'transactiondetails', 'remarks', 'transactiondescription'],
  debit: ['debit', 'debits', 'withdrawal', 'withdrawals', 'dr', 'debitamount', 'withdrawalamount', 'moneyout', 'paidout'],
  credit: ['credit', 'credits', 'deposit', 'deposits', 'cr', 'creditamount', 'depositamount', 'moneyin', 'paidin'],
  balance: ['balance', 'runningbalance', 'closingbalance', 'availablebalance', 'ledgerbalance'],
  reference: ['reference', 'ref', 'refno', 'chqrefno', 'chequeno', 'chequerefno', 'instrumentno', 'utr', 'txnid', 'transactionid', 'referencenumber', 'chqno'],
};

const clean = (v: Cell): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as any;
    if (Array.isArray(o.richText)) return o.richText.map((r: any) => r.text).join('').replace(/\s+/g, ' ').trim();
    if (o.result !== undefined) return clean(o.result);
    if (o.text !== undefined) return clean(o.text);
    return '';
  }
  return String(v).replace(/\s+/g, ' ').trim();
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function mapHeader(cells: Cell[]): ColumnMap {
  const map: ColumnMap = {};
  const taken = new Set<number>();
  (Object.keys(HEADER_ALIASES) as Role[]).forEach((role) => {
    const idx = cells.findIndex((c, i) => !taken.has(i) && HEADER_ALIASES[role].includes(norm(clean(c))));
    if (idx >= 0) {
      map[role] = idx;
      taken.add(idx);
    }
  });
  return map;
}

const missingRoles = (m: ColumnMap): Role[] => REQUIRED_ROLES.filter((r) => m[r] === undefined);

/** The first row (within 40) holding every required heading; else the closest row, for a helpful message. */
export function findHeader(rows: Cell[][]): { index: number; map: ColumnMap; complete: boolean } | null {
  const limit = Math.min(rows.length, 40);
  let best: { index: number; map: ColumnMap; found: number } | null = null;
  for (let i = 0; i < limit; i++) {
    const map = mapHeader(rows[i] || []);
    const found = REQUIRED_ROLES.length - missingRoles(map).length;
    if (found === REQUIRED_ROLES.length) return { index: i, map, complete: true };
    if (found >= 2 && (!best || found > best.found)) best = { index: i, map, found };
  }
  return best ? { index: best.index, map: best.map, complete: false } : null;
}

function findAccountNumber(rows: Cell[][], headerIndex: number): string | undefined {
  for (let i = 0; i < Math.min(headerIndex, 30); i++) {
    const line = (rows[i] || []).map(clean).join(' ');
    const m = line.match(/(?:account|a\/c|acct|iban)[^A-Za-z0-9]*(?:no\.?|number|#)?[^A-Za-z0-9]*([A-Z]{0,2}[0-9][A-Z0-9-]{6,33})/i);
    if (m) return m[1];
  }
  return undefined;
}

const MAX_PROBLEMS = 200;
const SUMMARY_ROW_RE = /^(grand total|total|sub ?total|opening|closing|brought forward|carried forward|b\/f|c\/f|page\s*\d|end of|continued)/i;

export interface TableParseOptions {
  adapterId: string;
  adapterVersion: string;
}

const money = (v: Cell): { empty: boolean; parsed: ReturnType<typeof parseAmount> } => {
  const text = typeof v === 'number' ? '' : clean(v);
  if (typeof v === 'number') return { empty: false, parsed: parseAmount(v) };
  return { empty: text === '' || /^[-–—]$/.test(text), parsed: text === '' ? null : parseAmount(text) };
};

/** Turns rows of cells (from a CSV or a worksheet) into a ParsedStatement, or throws an AdapterError listing every problem. */
export function parseTable(rows: Cell[][], opts: TableParseOptions): ParsedStatement {
  const header = findHeader(rows);
  if (!header) {
    const firstFilled = rows.find((r) => (r || []).some((c) => clean(c) !== ''));
    throw new AdapterError(
      `Could not find the column headings. The file needs the columns Date, Description, Debit, Credit and Balance (Reference is optional).` +
        (firstFilled ? ` The first row found was: ${(firstFilled || []).map(clean).filter(Boolean).slice(0, 8).join(' | ')}.` : '')
    );
  }
  if (!header.complete) {
    const miss = missingRoles(header.map).map((r) => ROLE_LABEL[r]);
    const found = (Object.keys(header.map) as Role[]).map((r) => ROLE_LABEL[r]);
    throw new AdapterError(
      `Missing required column${miss.length === 1 ? '' : 's'}: ${miss.join(', ')}. Found: ${found.join(', ') || 'none'}. ` +
        `Every statement needs Date, Description, Debit, Credit and Balance as separate columns. If the bank gives no Balance column, add it before uploading.`
    );
  }
  const { index: headerIndex, map } = header;
  const problems: string[] = [];
  const problem = (msg: string) => {
    if (problems.length < MAX_PROBLEMS) problems.push(msg);
  };

  type Row = { date: string; credit: number; debit: number; balance: number; rowIndex: number; description: string; reference: string; raw: Record<string, unknown> };
  const data: Row[] = [];
  let fileOpening: number | null = null;
  let fileClosing: number | null = null;
  const at = (row: Cell[], role: Role): Cell => (map[role] === undefined ? undefined : row[map[role] as number]);

  for (let r = headerIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (row.every((c) => clean(c) === '')) continue;
    const n = r + 1;
    const rawDate = at(row, 'date');
    const dateText = rawDate instanceof Date ? 'x' : typeof rawDate === 'number' ? 'x' : clean(rawDate);
    const dc = money(at(row, 'debit'));
    const cc = money(at(row, 'credit'));
    const bal = money(at(row, 'balance'));

    if (dateText === '') {
      // A row without a date is only allowed when it is a recognised summary line (Opening/Closing Balance, Total, Page n ...).
      const label = row.map(clean).find(Boolean) || '';
      if (SUMMARY_ROW_RE.test(label)) {
        if (/^opening/i.test(label) && bal.parsed && fileOpening === null && data.length === 0) {
          fileOpening = toMinor(bal.parsed.sign === 'dr' ? -bal.parsed.value : bal.parsed.value);
        } else if (/^closing/i.test(label) && bal.parsed) {
          fileClosing = toMinor(bal.parsed.sign === 'dr' ? -bal.parsed.value : bal.parsed.value);
        }
        continue;
      }
      if (!(dc.empty && cc.empty)) problem(`Row ${n}: Date is blank but the row has an amount.`);
      else problem(`Row ${n}: has text but no Date ("${row.map(clean).filter(Boolean).join(' ').slice(0, 40)}"). Remove the row or give it a date.`);
      continue;
    }

    const date = parseDate(rawDate instanceof Date ? rawDate : typeof rawDate === 'number' ? rawDate : dateText);
    let bad = false;
    if (!date) {
      problem(`Row ${n}: Date "${dateText}" is not a valid date.`);
      bad = true;
    }
    const description = clean(at(row, 'description'));
    if (!description) {
      problem(`Row ${n}: Description is blank.`);
      bad = true;
    }
    let debit = 0;
    let credit = 0;
    if (!dc.empty) {
      if (!dc.parsed) {
        problem(`Row ${n}: Debit "${clean(at(row, 'debit'))}" is not a number.`);
        bad = true;
      } else if (dc.parsed.sign === 'dr') {
        problem(`Row ${n}: Debit is negative. Debits must be entered as positive numbers.`);
        bad = true;
      } else debit = toMinor(dc.parsed.value);
    }
    if (!cc.empty) {
      if (!cc.parsed) {
        problem(`Row ${n}: Credit "${clean(at(row, 'credit'))}" is not a number.`);
        bad = true;
      } else if (cc.parsed.sign === 'dr') {
        problem(`Row ${n}: Credit is negative. Credits must be entered as positive numbers.`);
        bad = true;
      } else credit = toMinor(cc.parsed.value);
    }
    if (!bad) {
      if (debit === 0 && credit === 0) {
        problem(`Row ${n}: Credit and Debit are both zero or empty.`);
        bad = true;
      } else if (debit > 0 && credit > 0) {
        problem(`Row ${n}: Credit and Debit are both filled. A row is either a credit or a debit.`);
        bad = true;
      }
    }
    let balance = 0;
    if (bal.empty) {
      problem(`Row ${n}: Balance is blank.`);
      bad = true;
    } else if (!bal.parsed) {
      problem(`Row ${n}: Balance "${clean(at(row, 'balance'))}" is not a number.`);
      bad = true;
    } else balance = toMinor(bal.parsed.sign === 'dr' ? -bal.parsed.value : bal.parsed.value);
    if (bad || !date) continue;

    data.push({
      date,
      credit,
      debit,
      balance,
      rowIndex: n,
      description,
      reference: clean(at(row, 'reference')),
      raw: Object.fromEntries(row.map((c, i) => [String(i), clean(c)])),
    });
  }

  if (problems.length === 0 && data.length === 0) problem('No transaction rows were found below the column headings.');
  if (problems.length > 0) throw new AdapterError(problems[0], problems);

  // Order: the file must run oldest-to-newest or newest-to-oldest, not jumbled.
  const dates = data.map((d) => d.date);
  const asc = dates.every((d, i) => i === 0 || d >= dates[i - 1]);
  const desc = dates.every((d, i) => i === 0 || d <= dates[i - 1]);
  if (!asc && !desc) {
    const dir = dates[0] <= dates[dates.length - 1] ? 'ascending' : 'descending';
    const bad = data.find((d, i) => i > 0 && (dir === 'ascending' ? d.date < dates[i - 1] : d.date > dates[i - 1]));
    throw new AdapterError(
      `Row ${bad?.rowIndex}: dates are not in order. A statement must run ${dir === 'ascending' ? 'oldest to newest' : 'newest to oldest'} without gaps in sequence.`
    );
  }

  // Balance chain, in time order. Same-day rows keep the file's own order (reversed for a newest-first file).
  const chainProblems = (list: Row[]): string[] => {
    const out: string[] = [];
    for (let i = 1; i < list.length; i++) {
      const expected = list[i - 1].balance + list[i].credit - list[i].debit;
      if (expected !== list[i].balance) {
        out.push(
          `Row ${list[i].rowIndex}: Balance ${(list[i].balance / 100).toFixed(2)} does not follow from the row before it (expected ${(expected / 100).toFixed(2)}). A row may be missing, repeated or edited.`
        );
        if (out.length >= MAX_PROBLEMS) break;
      }
    }
    return out;
  };
  const fileOrder = data;
  const reversed = [...data].reverse();
  let order: 'ascending' | 'descending' = desc && !asc ? 'descending' : 'ascending';
  let chrono = order === 'ascending' ? fileOrder : reversed;
  let cp = chainProblems(chrono);
  if (cp.length > 0 && asc && desc) {
    // every row has the same date: the file might be newest-first
    const alt = chainProblems(reversed);
    if (alt.length === 0) {
      chrono = reversed;
      order = 'descending';
      cp = alt;
    }
  }
  if (cp.length > 0) throw new AdapterError(cp[0], cp);

  const first = chrono[0];
  const last = chrono[chrono.length - 1];
  const opening = first.balance - first.credit + first.debit;
  if (fileOpening !== null && fileOpening !== opening) {
    throw new AdapterError(
      `The Opening Balance row says ${(fileOpening / 100).toFixed(2)} but the first transaction starts from ${(opening / 100).toFixed(2)}.`
    );
  }
  if (fileClosing !== null && fileClosing !== last.balance) {
    throw new AdapterError(
      `The Closing Balance row says ${(fileClosing / 100).toFixed(2)} but the last transaction ends at ${(last.balance / 100).toFixed(2)}.`
    );
  }

  const txns: ParsedTransaction[] = [];
  chrono.forEach((d) => {
    if (d.credit <= 0) return;
    const t: ParsedTransaction = {
      date: d.date,
      amount: d.credit / 100,
      description: d.description,
      balance: d.balance / 100,
      rowIndex: d.rowIndex,
      raw: d.raw,
    };
    if (d.reference) t.reference = d.reference;
    txns.push(t);
  });
  const ledger: LedgerRow[] = chrono.map((d) => ({ date: d.date, credit: d.credit, debit: d.debit, balance: d.balance, rowIndex: d.rowIndex }));
  const creditCount = ledger.filter((l) => l.credit > 0).length;
  const warnings: string[] = [];
  if (txns.length === 0) warnings.push('This statement has no credit transactions.');

  return {
    adapterId: opts.adapterId,
    adapterVersion: opts.adapterVersion,
    accountNumber: findAccountNumber(rows, headerIndex),
    periodFrom: first.date,
    periodTo: last.date,
    transactions: txns,
    warnings,
    stats: { rowsSeen: ledger.length, credits: creditCount, debitsSkipped: ledger.length - creditCount, unreadable: 0 },
    ledger,
    chain: {
      rowCount: ledger.length,
      creditCount,
      debitCount: ledger.length - creditCount,
      openingBalance: opening,
      closingBalance: last.balance,
      firstBalance: first.balance,
      creditTotal: ledger.reduce((s, l) => s + l.credit, 0),
      debitTotal: ledger.reduce((s, l) => s + l.debit, 0),
      firstDate: first.date,
      lastDate: last.date,
      order,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------------------------

export function csvToRows(buffer: Buffer): string[][] {
  const text = stripBom(buffer.toString('utf8'));
  const lines = text.split(/\r?\n/);
  const first = lines.find((l) => l.trim() !== '') || '';
  const delimiter = detectCsvDelimiter(first);
  return lines.map((l) => (l.trim() === '' ? [] : parseCsvLine(l, [delimiter])));
}

const isZip = (b: Buffer) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;

export const genericCsvAdapter: StatementAdapter = {
  id: 'table-csv',
  version: '2.0.0',
  label: 'CSV statement',
  formats: ['csv'],
  async detect(input: StatementInput): Promise<number> {
    if (fileExt(input.filename) !== 'csv') return 0;
    if (isZip(input.buffer) || input.buffer.includes(0)) return 0; // an Excel/binary file renamed to .csv
    return 1;
  },
  async parse(input: StatementInput): Promise<ParsedStatement> {
    return parseTable(csvToRows(input.buffer), { adapterId: this.id, adapterVersion: this.version });
  },
};

// ---------------------------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------------------------

async function worksheetsToRows(buffer: Buffer): Promise<Cell[][][]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as any);
  } catch (err: any) {
    throw new AdapterError(`The Excel file could not be opened (${err?.message || 'unreadable'}). Save it as .xlsx and try again.`);
  }
  const out: Cell[][][] = [];
  wb.eachSheet((ws) => {
    const rows: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const cells: Cell[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        cells[col - 1] = cell.value;
      });
      rows[rowNumber - 1] = cells;
    });
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    out.push(rows);
  });
  return out;
}

export const genericXlsxAdapter: StatementAdapter = {
  id: 'table-xlsx',
  version: '2.0.0',
  label: 'Excel statement',
  formats: ['xlsx'],
  async detect(input: StatementInput): Promise<number> {
    if (fileExt(input.filename) !== 'xlsx') return 0;
    return isZip(input.buffer) ? 1 : 0;
  },
  async parse(input: StatementInput): Promise<ParsedStatement> {
    const sheets = await worksheetsToRows(input.buffer);
    // The first worksheet that has the column headings is the statement.
    for (const rows of sheets) {
      const h = findHeader(rows);
      if (h && h.complete) return parseTable(rows, { adapterId: this.id, adapterVersion: this.version });
    }
    // None is complete: report on the first sheet that is closest, so the message names the missing columns.
    return parseTable(sheets[0] || [], { adapterId: this.id, adapterVersion: this.version });
  },
};
