// The contract between the core module and a bank-statement parser.
// A new bank layout means a new adapter file and one line in adapters/registry.ts — nothing else.

export interface StatementInput {
  filename: string;
  mimeType?: string;
  buffer: Buffer;
}

export interface ParseContext {
  /** The fee month the operator chose (YYYY-MM). Adapters normally ignore it. */
  feeMonth: string;
}

/** One credit line, already normalised. Debits never leave an adapter. */
export interface ParsedTransaction {
  /** YYYY-MM-DD */
  date: string;
  /** Positive credit amount. */
  amount: number;
  description: string;
  reference?: string;
  /** Running balance after this line, when the statement prints one. */
  balance?: number;
  /** Position among ALL rows of the statement (for display and debugging). */
  rowIndex: number;
  /** Whatever the adapter saw, kept verbatim so a better adapter can be written from real data. */
  raw: Record<string, unknown>;
}

/** Every row of the sheet (credit or debit), in chronological order. Used for the balance chain and for linking uploads. */
export interface LedgerRow {
  date: string;
  /** Minor units (cents/paisa). */
  credit: number;
  debit: number;
  balance: number;
  rowIndex: number;
}

/** What the strict table check measured. Stored with the upload. */
export interface ChainSummary {
  rowCount: number;
  creditCount: number;
  debitCount: number;
  /** Balance before the first row, in minor units. */
  openingBalance: number;
  /** Balance after the last row, in minor units. */
  closingBalance: number;
  /** Balance printed on the first row, in minor units. */
  firstBalance: number;
  creditTotal: number;
  debitTotal: number;
  firstDate: string;
  lastDate: string;
  /** Row order in the file. */
  order: 'ascending' | 'descending';
}

export interface ParsedStatement {
  adapterId: string;
  adapterVersion: string;
  bankName?: string;
  accountNumber?: string;
  periodFrom?: string;
  periodTo?: string;
  /** Credit lines only. */
  transactions: ParsedTransaction[];
  /** Things the operator should know. */
  warnings: string[];
  stats: { rowsSeen: number; credits: number; debitsSkipped: number; unreadable: number };
  /** All rows, chronological, with balances. */
  ledger: LedgerRow[];
  chain: ChainSummary;
}

export interface StatementAdapter {
  /** Stable identifier, stored with every upload ("generic-pdf", "generic-csv", ...). */
  readonly id: string;
  /** Bump when parsing behaviour changes; stored with every upload. */
  readonly version: string;
  readonly label: string;
  readonly formats: ReadonlyArray<'csv' | 'xlsx'>;
  /** Is this file's real content the right kind (not just its extension)? */
  detect(input: StatementInput): Promise<number>;
  /** Must throw AdapterError (with a readable message) when the file does not pass the upload policy. */
  parse(input: StatementInput, ctx: ParseContext): Promise<ParsedStatement>;
}

export class AdapterError extends Error {
  /** Every problem found, first one first. `message` shows the first and how many more there are. */
  readonly problems: string[];
  constructor(message: string, problems?: string[]) {
    const list = problems && problems.length > 0 ? problems : [message];
    super(list.length > 1 ? `${list[0]} (and ${list.length - 1} more problem${list.length - 1 === 1 ? '' : 's'} in this file)` : list[0]);
    this.name = 'AdapterError';
    this.problems = list;
  }
}
