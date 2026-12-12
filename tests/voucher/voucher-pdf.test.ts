import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// jsPDF's ESM default export does not load under node:test, so bundle the generator with its ES build first.
const out = join(mkdtempSync(join(tmpdir(), 'vpdf-')), 'pdfgen.cjs');
execFileSync('npx', ['esbuild', 'src/utils/pdfGenerator.ts', '--bundle', '--platform=node', '--format=cjs',
  '--alias:jspdf=./node_modules/jspdf/dist/jspdf.es.js', `--outfile=${out}`, '--log-level=error'], { stdio: 'inherit' });
const { buildVoucherPdf } = createRequire(import.meta.url)(out);
import { formatLineItemAmount } from '../../src/utils/voucherTheme';

const voucher: any = {
  id: 'v1', voucherNo: 'V-0001', studentId: 's1', classId: 'c1', month: '2026-10',
  issueDate: '2026-10-01', dueDate: '2026-10-10', netDue: 12300, roundingMultiple: 10,
  particulars: [
    { kind: 'Tuition', label: 'Tuition Fee', amount: 12000 },
    { kind: 'Transport', label: 'Transport Fee', amount: 1500 },
    { kind: 'Discount', label: 'Discount in Fee', amount: -1200 },
  ],
};
const context: any = {
  institute: { name: 'Test School', address: '1 Main Rd', logoUrl: '' },
  bankAccounts: [{ active: true, isDefault: true, bankName: 'HBL', accountNumber: '123', title: 'Test School', instructionsLtr: 'Pay at any branch' }],
  students: [{ id: 's1', name: 'Ali Khan', fatherName: 'Khan Sr', regNo: 'R-77' }],
  classes: [{ id: 'c1', name: 'Class 5' }],
};

test('line item formatter keeps sign, no currency', () => {
  assert.equal(formatLineItemAmount(-1200), '-1,200');
  assert.equal(formatLineItemAmount(12000), '12,000');
});

test('voucher PDF is monochrome and has the required rows', () => {
  const doc = buildVoucherPdf(voucher, context);
  const raw = doc.output() as string;
  // colour operators: only grey/black (r==g==b)
  const colours = [...raw.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) (rg|RG)\b/g)];
  assert.ok(/ (g|G)\b/.test(raw), 'expected grey operators');
  assert.equal(colours.length, 0, 'no coloured rg/RG operators expected');
  for (const m of colours) assert.ok(m[1] === m[2] && m[2] === m[3], `non-grey colour ${m[0]}`);
  const text = raw;
  for (const t of ['BANK COPY', 'INSTITUTE COPY', 'STUDENT COPY', 'Student Name:', 'Father Name:', 'Registration No:', 'Class:', '-1,200', 'Amount ']) {
    assert.match(text, new RegExp(t.replace('(', '\\(')), t);
  }
  // order of student rows
  const i = ['Student Name:', 'Father Name:', 'Registration No:', 'Class:'].map((t) => text.indexOf(t));
  assert.deepEqual(i, [...i].sort((a, b) => a - b));
  // currency code only in header, net due, payable rows => exactly 3 per copy
  const code = 'USD';
  const n = (text.match(new RegExp(code, 'g')) || []).length;
  assert.equal(n, 9, `currency occurrences ${n}`);
  assert.ok(!/\(\s*-?USD 1,200|USD -1,200|USD 12,000/.test(text));
});

test('flex labels are cut by measured width, never by character count', () => {
  const wide = 'W'.repeat(34); // 34 characters but far wider than the room beside the amount
  const roomy = 'Registration Fee & Security Deposit'; // 35 characters, plenty of room
  const v: any = {
    ...voucher,
    particulars: [
      { kind: 'Tuition', label: 'Tuition Fee', amount: 12000 },
      { kind: 'Flex1', label: wide, amount: 1234567 },
      { kind: 'Flex2', label: roomy, amount: 500 },
    ],
  };
  const raw = buildVoucherPdf(v, context).output() as string;
  assert.ok(!raw.includes(wide), 'an over-wide label must be cut');
  assert.ok(raw.includes('W'.repeat(10)), 'the start of the label is kept');
  assert.ok(raw.includes(roomy), 'a label that fits is never cut just for its character count');
});

test('student ledger PDF prints one sub-row per payment when a voucher was paid in several goes', () => {
  const { generateStudentFeeLedgerDoc } = createRequire(import.meta.url)(out);
  const entry = (over: any) => ({
    serialNo: 1, month: '2026-10', monthLabel: 'October 2026', voucherNo: 'V-0001', collectionDate: '2026-10-12',
    txnNo: 'TXN2026-000002', paymentMode: 'BankDeposit', total: 6500, deposit: 6500, balance: 0, status: 'Paid', ...over,
  });
  const summary: any = { billed: 6500, openingBalance: 0, deposited: 6500, outstanding: 0, unpaidMonths: 0, oldestOpenMonth: '', cycles: 1 };
  const student: any = { id: 's1', name: 'Ali Khan', fatherName: 'Khan Sr', regNo: 'R-77', status: 'Active' };
  const two = entry({
    payments: [
      { date: '2026-10-05', txnNo: 'TXN2026-000001', paymentMode: 'SchoolCashier', amount: 3000 },
      { date: '2026-10-12', txnNo: 'TXN2026-000002', paymentMode: 'BankDeposit', referenceNo: 'REF77', amount: 3500 },
    ],
  });
  const raw = generateStudentFeeLedgerDoc(student, { id: 'c1', name: 'Class 5' }, [two], summary, context).output() as string;
  for (const t of ['2 payments', 'Multiple', 'TXN2026-000001', 'TXN2026-000002', 'School Cashier', 'Bank Deposit', '3,000', '3,500']) {
    assert.ok(raw.includes(t), `ledger PDF should contain "${t}"`);
  }
  const one = generateStudentFeeLedgerDoc(student, { id: 'c1', name: 'Class 5' }, [entry({ payments: [{ date: '2026-10-12', txnNo: 'TXN2026-000002', paymentMode: 'BankDeposit', amount: 6500 }] })], summary, context).output() as string;
  assert.ok(!one.includes('Multiple') && !one.includes('1 payments'), 'a single payment stays on one row');
});

test('collection report PDF has a MODE column and BALANCE AFTER, no TOTAL column', () => {
  const { buildFeeCollectionReportDoc } = createRequire(import.meta.url)(out);
  const base = { regNo: 'R-1', studentName: 'Ali Khan', className: 'Class 5', feeMonth: 'Oct 2026', total: 6500 };
  const rows = [
    { ...base, date: '2026-10-05', paymentMode: 'School Cashier', paid: 3000, balance: 3500 },
    { ...base, date: '2026-10-12', paymentMode: 'Bank Deposit', paid: 3500, balance: 0 },
  ];
  const withMode = buildFeeCollectionReportDoc(rows, context, 'Report').output() as string;
  for (const t of ['MODE', 'BALANCE AFTER', 'Bank Deposit', '3,500', '6,500']) {
    if (t === '6,500') assert.ok(withMode.includes('6,500'), 'paid total 6,500 is printed');
    else assert.ok(withMode.includes(t), `should contain ${t}`);
  }
  assert.ok(!withMode.includes('(TOTAL)') && !/\(TOTAL\)/.test(withMode), 'no TOTAL column header');
  const noMode = buildFeeCollectionReportDoc(rows.map(({ paymentMode, ...r }: any) => r), context, 'Report').output() as string;
  assert.ok(!noMode.includes('MODE') && noMode.includes('TOTAL'), 'unpaid-voucher lists keep TOTAL and have no mode');
});

test('voucher QR uses error correction Level H (30% recovery) and avoids the A4 half-fold on all three copies', async () => {
  const { default: QRCode } = await import('qrcode');
  const { qrModules } = await import('../../src/utils/voucherQr');
  const actual = qrModules('V-2026-0001');
  const expectedH = QRCode.create('V-2026-0001', { errorCorrectionLevel: 'H' });
  const n = expectedH.modules.size;
  assert.equal(actual.length, n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      assert.equal(actual[r][c], !!expectedH.modules.get(r, c), `mismatch at (${r},${c})`);
    }
  }

  // Verify QR filled rectangles in PDF lie inside the upper-right 16mm slot of each copy
  // Page A4 landscape: 297mm x 210mm (1mm = 72/25.4 pt). Copies start at x = 8, 104, 200 (colWidth = 88).
  const doc = buildVoucherPdf(voucher, context);
  const raw = doc.output() as string;
  const PT_PER_MM = 72 / 25.4;
  const pageH = doc.internal.pageSize.getHeight(); // 210mm
  const rects: { xMm: number; yTopMm: number }[] = [];
  // After "0. g" (black fill), jsPDF emits "<x> <yTopPdf> <w> <-h> re\nf" lines for QR runs.
  const qrBlockPattern = /0\.?0* g\n([\s\S]*?)(?=\n(?:[\d.]+ [gG]|Q|BT)\b)/g;
  for (const m of raw.matchAll(qrBlockPattern)) {
    for (const r of m[1].matchAll(/([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re\nf\b/g)) {
      const xMm = Number(r[1]) / PT_PER_MM;
      const yTopMm = pageH - Number(r[2]) / PT_PER_MM;
      const hMm = Math.abs(Number(r[4])) / PT_PER_MM;
      if (hMm < 2.5) rects.push({ xMm, yTopMm });
    }
  }
  assert.ok(rects.length > 0, 'expected filled black QR rectangles in voucher PDF');
  const copyStarts = [8, 104, 200];
  for (const colX of copyStarts) {
    // 16mm QR spans [colX + 69 .. colX + 85], top y spans [17.5 .. 33.5]
    const copyRects = rects.filter((r) => r.xMm >= colX + 68.5 && r.xMm <= colX + 85.5);
    assert.ok(copyRects.length >= 20, `expected QR modules in top-right of copy at x=${colX}`);
    for (const r of copyRects) {
      assert.ok(r.yTopMm >= 17 && r.yTopMm <= 34.5, `QR y=${r.yTopMm.toFixed(1)}mm outside top header`);
    }
  }
  // Ensure no QR rectangle crosses the 148.5mm vertical A4 half-fold or sits in the bottom area (>40mm)
  for (const r of rects) {
    assert.ok(Math.abs(r.xMm - 148.5) > 20, `QR module at x=${r.xMm.toFixed(1)}mm too close to A4 half-fold`);
    assert.ok(r.yTopMm < 40, `QR module at y=${r.yTopMm.toFixed(1)}mm must stay in top header`);
  }
});
