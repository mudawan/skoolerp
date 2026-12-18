import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseDate } from '../../server/bank-statements/parse-utils';
import { fingerprintAll } from '../../server/bank-statements/fingerprint';
import { genericCsvAdapter, genericXlsxAdapter } from '../../server/bank-statements/adapters/table-adapter';
import { selectAdapter } from '../../server/bank-statements/adapters/registry';
import { AdapterError } from '../../server/bank-statements/types';
import { checkContinuity, type UploadAnchor } from '../../server/bank-statements/continuity';
import ExcelJS from 'exceljs';

const input = (filename: string, buffer: Buffer) => ({ filename, buffer });
const ctx = { feeMonth: '2026-09' };

// ---------------------------------------------------------------------------------------------
test('parseAmount reads the money formats banks print', () => {
  assert.deepEqual(parseAmount('1,234.50'), { value: 1234.5, sign: null });
  assert.deepEqual(parseAmount('1.234,50'), { value: 1234.5, sign: null });
  assert.deepEqual(parseAmount('12,500'), { value: 12500, sign: null });
  assert.deepEqual(parseAmount('12,50'), { value: 12.5, sign: null });
  assert.deepEqual(parseAmount('1,200,000'), { value: 1200000, sign: null });
  assert.deepEqual(parseAmount('(500.00)'), { value: 500, sign: 'dr' });
  assert.deepEqual(parseAmount('-500'), { value: 500, sign: 'dr' });
  assert.deepEqual(parseAmount('2,000.00 CR'), { value: 2000, sign: 'cr' });
  assert.deepEqual(parseAmount('Rs. 2,000'), { value: 2000, sign: null });
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('abc'), null);
});

test('parseDate reads the date formats banks print', () => {
  assert.equal(parseDate('2026-09-14'), '2026-09-14');
  assert.equal(parseDate('14/09/2026'), '2026-09-14');
  assert.equal(parseDate('14-09-26'), '2026-09-14');
  assert.equal(parseDate('14-Sep-2026'), '2026-09-14');
  assert.equal(parseDate('14 September 2026'), '2026-09-14');
  assert.equal(parseDate('Sep 14, 2026'), '2026-09-14');
  assert.equal(parseDate('09/14/2026'), '2026-09-14'); // month-first inferred: 14 can't be a month
  assert.equal(parseDate('03/04/2026'), '2026-04-03'); // ambiguous: day-first by default
  assert.equal(parseDate('03/04/2026', 'MDY'), '2026-03-04');
  assert.equal(parseDate(46279), '2026-09-14'); // Excel serial
  assert.equal(parseDate('31/02/2026'), null);
  assert.equal(parseDate('hello'), null);
});

// ---------------------------------------------------------------------------------------------
test('fingerprints: same account/date/amount/balance = same identity whatever the narration says; anything else differs', () => {
  const base = { date: '2026-09-01', amount: 5000, balance: 105000, description: 'IBFT FROM ALI KHAN', rowIndex: 1, raw: {} };
  const a = fingerprintAll('acct1', [base]);
  const b = fingerprintAll('acct1', [{ ...base, description: 'ibft from ali khan lahore (re-wrapped)', reference: 'X1', rowIndex: 9 }]);
  assert.equal(b[0].fingerprint, a[0].fingerprint, 'narration/reference/row number are not part of the identity');
  assert.notEqual(fingerprintAll('acct2', [base])[0].fingerprint, a[0].fingerprint, 'different account');
  assert.notEqual(fingerprintAll('acct1', [{ ...base, amount: 5000.01 }])[0].fingerprint, a[0].fingerprint, 'different amount');
  assert.notEqual(fingerprintAll('acct1', [{ ...base, balance: 105000.01 }])[0].fingerprint, a[0].fingerprint, 'different balance');
  assert.notEqual(fingerprintAll('acct1', [{ ...base, date: '2026-09-02' }])[0].fingerprint, a[0].fingerprint, 'different date');
  assert.throws(() => fingerprintAll('acct1', [{ ...base, balance: undefined }]));
});

// ---------------------------------------------------------------------------------------------
const H = 'Date,Description,Reference,Debit,Credit,Balance';
const csvOf = (...rows: string[]) => Buffer.from([H, ...rows].join('\n'));
const GOOD = [
  '01/09/2026,"IBFT FROM ALI KHAN, LAHORE",REF001,,"5,000.00","105,000.00"',
  '02/09/2026,ATM WITHDRAWAL,,"2,000.00",,"103,000.00"',
  '02/09/2026,CASH DEPOSIT SARA AHMED,,,"12,500.50","115,500.50"',
];

test('CSV: fixed layout, preamble, quoted commas, summary rows, debits used only for the chain', async () => {
  const csv = [
    'Account Number: 0123456789012',
    '',
    'Date,Description,Reference,Debit,Credit,Balance',
    ',Opening Balance,,,,"100,000.00"',
    ...GOOD,
    ',Total,,2000.00,17500.50,',
    ',Closing Balance,,,,"115,500.50"',
  ].join('\n');
  const r = await genericCsvAdapter.parse(input('s.csv', Buffer.from(csv)), ctx);
  assert.equal(r.transactions.length, 2);
  assert.equal(r.stats.debitsSkipped, 1);
  assert.equal(r.accountNumber, '0123456789012');
  assert.deepEqual(r.transactions.map((t) => [t.date, t.amount]), [['2026-09-01', 5000], ['2026-09-02', 12500.5]]);
  assert.equal(r.transactions[0].description, 'IBFT FROM ALI KHAN, LAHORE');
  assert.equal(r.transactions[0].reference, 'REF001');
  assert.equal(r.transactions[0].balance, 105000);
  assert.equal(r.periodFrom, '2026-09-01');
  assert.equal(r.periodTo, '2026-09-02');
  assert.deepEqual(
    [r.chain.openingBalance, r.chain.closingBalance, r.chain.firstBalance, r.chain.creditTotal, r.chain.debitTotal, r.chain.rowCount],
    [10000000, 11550050, 10500000, 1750050, 200000, 3]
  );
});

test('CSV: semicolon delimiter and heading aliases (Narration / Withdrawal / Deposit)', async () => {
  const csv = ['Txn Date;Narration;Withdrawal;Deposit;Running Balance', '01-Sep-2026;IBFT A;;"3,000.00";"13,000.00"', '02-Sep-2026;CHEQUE;"900.00";;"12,100.00"'].join('\n');
  const r = await genericCsvAdapter.parse(input('s.csv', Buffer.from(csv)), ctx);
  assert.equal(r.transactions.length, 1);
  assert.equal(r.transactions[0].amount, 3000);
});

test('a newest-first file is read in time order and its chain still checks', async () => {
  const csv = csvOf(
    '02/09/2026,CASH DEPOSIT SARA AHMED,,,"12,500.50","115,500.50"',
    '02/09/2026,ATM WITHDRAWAL,,"2,000.00",,"103,000.00"',
    '01/09/2026,IBFT FROM ALI,,,"5,000.00","105,000.00"'
  );
  const r = await genericCsvAdapter.parse(input('s.csv', csv), ctx);
  assert.equal(r.chain.order, 'descending');
  assert.equal(r.chain.openingBalance, 10000000);
  assert.deepEqual(r.transactions.map((t) => t.amount), [5000, 12500.5]);
});

async function xlsxOf(rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Statement');
  ws.addRow(['Bank of Example']);
  ws.addRow(['Date', 'Description', 'Reference', 'Debit', 'Credit', 'Balance']);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test('Excel: dates as real dates, amounts as numbers; xlsx and csv of the same statement give identical identities', async () => {
  const xbuf = await xlsxOf([
    [new Date(Date.UTC(2026, 8, 1)), 'IBFT FROM ALI KHAN, LAHORE', 'REF001', null, 5000, 105000],
    [new Date(Date.UTC(2026, 8, 2)), 'ATM WITHDRAWAL', null, 2000, null, 103000],
    [new Date(Date.UTC(2026, 8, 2)), 'CASH DEPOSIT SARA AHMED', null, null, 12500.5, 115500.5],
  ]);
  assert.equal(await genericXlsxAdapter.detect(input('s.xlsx', xbuf)), 1);
  const x = await genericXlsxAdapter.parse(input('s.xlsx', xbuf), ctx);
  const c = await genericCsvAdapter.parse(input('s.csv', csvOf(...GOOD)), ctx);
  assert.deepEqual(
    fingerprintAll('a', x.transactions).map((t) => t.fingerprint),
    fingerprintAll('a', c.transactions).map((t) => t.fingerprint)
  );
  assert.deepEqual(x.chain, c.chain);
});

// ---------------------------------------------------------------------------------------------
const rejects = (buf: Buffer, re: RegExp) =>
  assert.rejects(() => genericCsvAdapter.parse(input('s.csv', buf), ctx), (e: any) => e instanceof AdapterError && re.test(e.message));

test('rejected: no column headings, and a missing Balance column', async () => {
  await rejects(Buffer.from('hello,world\n1,2'), /column headings/);
  await rejects(Buffer.from('Date,Description,Debit,Credit\n01/09/2026,X,,100'), /Missing required column: Balance/);
});

test('rejected: the old single Amount + Dr/Cr layout', async () => {
  await rejects(Buffer.from('Date,Description,Amount,Type,Balance\n01/09/2026,X,100,CR,100'), /Missing required columns?: .*Debit.*Credit/);
});

test('rejected, with the exact row and reason: blank description, both zero, both filled, text amount, blank balance, negative debit, bad date', async () => {
  await rejects(csvOf('01/09/2026,,,,"100.00","100.00"'), /Row 2: Description is blank/);
  await rejects(csvOf('01/09/2026,X,,,,"100.00"'), /Row 2: Credit and Debit are both zero or empty/);
  await rejects(csvOf('01/09/2026,X,,"10.00","20.00","100.00"'), /Row 2: Credit and Debit are both filled/);
  await rejects(csvOf('01/09/2026,X,,,"abc","100.00"'), /Row 2: Credit "abc" is not a number/);
  await rejects(csvOf('01/09/2026,X,,,"100.00",'), /Row 2: Balance is blank/);
  await rejects(csvOf('01/09/2026,X,,"-10.00",,"100.00"'), /Row 2: Debit is negative/);
  await rejects(csvOf('32/13/2026,X,,,"100.00","100.00"'), /Row 2: Date "32\/13\/2026" is not a valid date/);
  await rejects(csvOf('01/09/2026,X,,,"100.00","100.00"', ',free text line,,,,'), /Row 3: has text but no Date/);
});

test('rejected: a missing or edited row breaks the balance chain; unordered dates; no rows', async () => {
  await rejects(
    csvOf('01/09/2026,A,,,"5,000.00","105,000.00"', '02/09/2026,B,,,"12,500.00","200,000.00"'),
    /Row 3: Balance 200000.00 does not follow from the row before it \(expected 117500.00\)/
  );
  await rejects(
    csvOf('05/09/2026,A,,,"100.00","100.00"', '01/09/2026,B,,,"100.00","200.00"', '09/09/2026,C,,,"100.00","300.00"'),
    /dates are not in order/
  );
  await rejects(csvOf(), /No transaction rows/);
});

test('rejected: opening/closing balance rows that disagree with the transactions', async () => {
  const csv = [H, ',Opening Balance,,,,"90,000.00"', '01/09/2026,A,,,"5,000.00","105,000.00"'].join('\n');
  await rejects(Buffer.from(csv), /Opening Balance row says 90000.00/);
});

test('the message shows the first problem and counts the rest', async () => {
  await assert.rejects(
    () => genericCsvAdapter.parse(input('s.csv', csvOf('01/09/2026,,,,"1.00","1.00"', '02/09/2026,,,,"1.00","2.00"', '03/09/2026,,,,"1.00","3.00"')), ctx),
    (e: any) => e instanceof AdapterError && /^Row 2: Description is blank\. \(and 2 more problems in this file\)$/.test(e.message) && e.problems.length === 3
  );
});

// ---------------------------------------------------------------------------------------------
test('registry: only .xlsx and .csv, and the content must match the extension', async () => {
  const csv = csvOf(...GOOD);
  assert.equal((await selectAdapter(input('a.csv', csv))).id, 'table-csv');
  assert.equal((await selectAdapter(input('a.xlsx', await xlsxOf([])))).id, 'table-xlsx');
  for (const name of ['a.pdf', 'a.txt', 'a.xls', 'a']) {
    await assert.rejects(() => selectAdapter(input(name, csv)), (e: any) => e instanceof AdapterError && /Only Excel \(\.xlsx\) and CSV \(\.csv\)/.test(e.message));
  }
  const xbin = await xlsxOf([]);
  await assert.rejects(() => selectAdapter(input('a.csv', xbin)), /not a real CSV/);
  await assert.rejects(() => selectAdapter(input('a.xlsx', csv)), /not a real Excel/);
});

// ---------------------------------------------------------------------------------------------
const anchor = (over: Partial<UploadAnchor> = {}): UploadAnchor => ({
  id: 'u1', filename: 'nov.xlsx', periodFrom: '2026-11-01', periodTo: '2026-11-15',
  openingBalance: 100000, closingBalance: 150000, firstBalance: 120000, uploadedAt: '2026-11-16T00:00:00Z', ...over,
});
const chainOf = (firstDate: string, lastDate: string, openingBalance: number, closingBalance: number) =>
  ({ rowCount: 2, creditCount: 1, debitCount: 1, openingBalance, closingBalance, firstBalance: openingBalance + 1, creditTotal: 0, debitTotal: 0, firstDate, lastDate, order: 'ascending' } as any);
const row = (date: string, balance: number) => ({ date, credit: 0, debit: 0, balance, rowIndex: 2 });

test('continuity: first upload, legacy-only account, and what chains', () => {
  assert.equal(checkContinuity([], false, chainOf('2026-11-01', '2026-11-05', 0, 5), []).status, 'first');
  assert.equal(checkContinuity([], true, chainOf('2026-11-01', '2026-11-05', 0, 5), []).status, 'legacy');
  // starts from the last loaded balance
  assert.equal(checkContinuity([anchor()], false, chainOf('2026-11-16', '2026-11-20', 150000, 170000), []).status, 'continues');
  // overlaps the latest upload and passes through its closing balance on its last date
  assert.equal(checkContinuity([anchor()], false, chainOf('2026-11-10', '2026-11-20', 130000, 170000), [row('2026-11-15', 150000)]).status, 'overlaps');
  // a catch-up that ends on the earliest opening balance
  assert.equal(checkContinuity([anchor()], false, chainOf('2026-10-20', '2026-10-31', 90000, 100000), []).status, 'catch-up');
  // fully inside the loaded period
  assert.equal(checkContinuity([anchor()], false, chainOf('2026-11-03', '2026-11-08', 1, 2), []).status, 'within');
});

test('continuity: balances that do not continue are refused, with the numbers in the message', () => {
  const after = checkContinuity([anchor()], false, chainOf('2026-11-16', '2026-11-20', 149000, 170000), []);
  assert.equal(after.ok, false);
  assert.match(after.message!, /starts on 2026-11-16 from a balance of 1,490\.00.*last loaded balance for this account is 1,500\.00 on 2026-11-15/);
  const before = checkContinuity([anchor()], false, chainOf('2026-10-20', '2026-10-31', 90000, 99999), []);
  assert.equal(before.ok, false);
  assert.match(before.message!, /ends on 2026-10-31/);
  const across = checkContinuity([anchor()], false, chainOf('2026-11-10', '2026-11-20', 130000, 170000), [row('2026-11-15', 149999)]);
  assert.equal(across.ok, false);
  assert.match(across.message!, /balances do not agree/);
});
