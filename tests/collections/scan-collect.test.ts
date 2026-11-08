import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { qrModules, qrRuns, readScannedVoucherNo } from '../../src/utils/voucherQr';
import {
  checkScannedVoucher, loadScanSettings, saveScanSettings, scanSettingsKey, looksLikeScannerBurst, voucherRemaining, todayISO,
} from '../../src/utils/scanCollect';

const mk = (id: string, no: string, student: string, month: string, net: number, paid: number, status: string): any =>
  ({ id, voucherNo: no, studentId: student, month, netDue: net, amountPaid: paid, status });
const unlocked = () => false;

// ---- QR code ---------------------------------------------------------------------------------------
test('the QR drawn for a voucher number decodes back to exactly that number', () => {
  for (const no of ['vch-1791212042993-4960', 'V-0001', 'vch-1-2']) {
    const m = qrModules(no);
    const scale = 6, quiet = 4, size = (m.length + quiet * 2) * scale;
    const px = new Uint8ClampedArray(size * size * 4).fill(255);
    for (const r of qrRuns(no)) {
      for (let y = 0; y < scale; y++)
        for (let x = 0; x < r.len * scale; x++) {
          const o = (((r.row + quiet) * scale + y) * size + (r.col + quiet) * scale + x) * 4;
          px[o] = px[o + 1] = px[o + 2] = 0;
        }
    }
    assert.equal(jsQR(px, size, size)?.data, no);
  }
});

test('scanner noise around a code is removed', () => {
  assert.equal(readScannedVoucherNo('  vch-1-2\r\n'), 'vch-1-2');
  assert.equal(readScannedVoucherNo('\u0002vch-1-2\u0003'), 'vch-1-2');
});

// ---- Which scans may enter the list ----------------------------------------------------------------
const list = [
  mk('a', 'vch-A', 's1', '2026-11', 3000, 0, 'Issued'),
  mk('b', 'vch-B', 's2', '2026-11', 3000, 1000, 'Partial'),
  mk('c', 'vch-C', 's3', '2026-11', 3000, 3000, 'Paid'),
  mk('d', 'vch-D', 's4', '2026-11', 3000, 0, 'Reversed'),
  mk('e', 'vch-E', 's5', '2026-10', 3000, 0, 'Carried'),
  mk('f', 'vch-F', 's6', '2026-10', 3000, 0, 'Issued'),
  mk('g', 'vch-G', 's6', '2026-11', 3500, 0, 'Issued'),
];
const chk = (code: string, inList: string[] = [], locked: (m: string) => boolean = unlocked) =>
  checkScannedVoucher(code, list, inList, locked);

test('a good scan is accepted, case and spaces ignored, and shows the remaining balance', () => {
  const r: any = chk('  VCH-b ');
  assert.equal(r.ok, true);
  assert.equal(voucherRemaining(r.voucher), 2000);
});

test('refused scans give a reason and add nothing', () => {
  const why = (code: string, inList: string[] = [], locked?: (m: string) => boolean) => (chk(code, inList, locked) as any).reason as string;
  assert.match(why('nope'), /No voucher/);
  assert.match(why('vch-A', ['a']), /already in the list/);
  assert.match(why('vch-C'), /already paid/);
  assert.match(why('vch-D'), /reversed/);
  assert.match(why('vch-E'), /carried forward/);
  assert.match(why('vch-F'), /latest voucher/);
  assert.match(why('vch-A', [], (m) => m === '2026-11'), /closed/);
  assert.match(why('   '), /Empty/);
});

// ---- Remembered date and mode ----------------------------------------------------------------------
const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

test('date and mode come back in the next session, per school', () => {
  const st = memory();
  const k1 = scanSettingsKey('school-1'), k2 = scanSettingsKey('school-2');
  saveScanSettings(st, k1, { date: '2026-10-31', mode: 'BankDeposit' as any, muted: true, cameraId: 'cam-2' });
  const back = loadScanSettings(st, k1);
  assert.deepEqual(back, { date: '2026-10-31', mode: 'BankDeposit', muted: true, cameraId: 'cam-2' });
  assert.equal(loadScanSettings(st, k2).date, todayISO(), 'another school starts fresh');
});

test('damaged or missing saved settings fall back safely', () => {
  const st = memory();
  assert.equal(loadScanSettings(st, 'x').date, todayISO());
  st.setItem('x', '{not json');
  assert.equal(loadScanSettings(st, 'x').date, todayISO());
  st.setItem('x', JSON.stringify({ date: 'yesterday', mode: 'Barter' }));
  const s = loadScanSettings(st, 'x');
  assert.equal(s.date, todayISO());
  assert.notEqual(s.mode, 'Barter');
  assert.equal(loadScanSettings(undefined, 'x').date, todayISO());
});

// ---- Scanner versus typing -------------------------------------------------------------------------
test('a fast burst of keys is a scanner, a person typing is not', () => {
  const scan = Array.from({ length: 22 }, (_, i) => i * 8);
  const typed = Array.from({ length: 22 }, (_, i) => i * 180);
  assert.equal(looksLikeScannerBurst(scan), true);
  assert.equal(looksLikeScannerBurst(typed), false);
  assert.equal(looksLikeScannerBurst([0, 5, 10]), false, 'too short to tell');
});

// ---- Real PostgreSQL: scanned vouchers with fines are recorded all-or-nothing, with no rounding -------
const URL = process.env.TEST_DATABASE_URL;
const skip = !URL;
if (URL) process.env.DATABASE_URL = URL;
const I = 'inst-scan-test';
let dbService: any, receivePayments: any, pool: any;

before(async () => {
  if (skip) return;
  ({ dbService } = await import('../../server/db'));
  ({ receivePayments } = await import('../../server/collections-core'));
  await dbService.init();
  pool = dbService.pgPool;
  await pool.query(`DELETE FROM institutions WHERE id = $1`, [I]);
  await pool.query(`INSERT INTO institutions (id, name, code) VALUES ($1,'Scan Test','SCANTEST')`, [I]);
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'C')`, [`${I}-c`, I]);
  for (const s of ['a', 'b']) {
    await pool.query(`INSERT INTO students (id, institution_id, name, reg_no, father_name, class_id, status) VALUES ($1,$2,$1,$1,'F',$3,'Active')`, [`${I}-${s}`, I, `${I}-c`]);
    await pool.query(
      `INSERT INTO vouchers (id, institution_id, voucher_no, student_id, month, net_due, amount_paid, status)
       VALUES ($1,$2,$1,$3,'2026-11',3000,0,'Issued')`, [`${I}-v${s}`, I, `${I}-${s}`]);
    await pool.query(
      `INSERT INTO voucher_particulars (id, voucher_id, kind, label, amount, sort_order) VALUES ($1,$2,'Tuition','Tuition Fee',3000,0)`,
      [`${I}-p${s}`, `${I}-v${s}`]);
  }
});
after(async () => {
  if (skip) return;
  await pool.query(`DELETE FROM institutions WHERE id = $1`, [I]);
  await pool.end();
});
const vrow = async (id: string) => {
  const v = (await pool.query(`SELECT net_due, amount_paid, status FROM vouchers WHERE id=$1`, [id])).rows[0];
  v.particulars = (await pool.query(`SELECT kind, label, amount FROM voucher_particulars WHERE voucher_id=$1`, [id])).rows.map((p: any) => ({ ...p, amount: Number(p.amount) }));
  return v;
};

test('a fine entered at scan time is added to the voucher and the voucher closes as Paid', { skip }, async () => {
  const res = await receivePayments(I, {
    date: '2026-11-07',
    payments: [
      { voucherId: `${I}-va`, amount: 3150, paymentMode: 'SchoolCashier', fineAdded: 150, notes: 'Scan collection' },
      { voucherId: `${I}-vb`, amount: 3000, paymentMode: 'SchoolCashier', notes: 'Scan collection' },
    ],
  });
  assert.equal(res.transactions.length, 2);
  const a = await vrow(`${I}-va`), b = await vrow(`${I}-vb`);
  assert.equal(Number(a.net_due), 3150);
  assert.equal(Number(a.amount_paid), 3150);
  assert.equal(a.status, 'Paid');
  assert.equal(a.particulars.find((p: any) => p.kind === 'Fine').amount, 150);
  assert.equal(b.status, 'Paid');
  assert.equal(Number(b.net_due), 3000);
});

test('one refused voucher in the batch records nothing', { skip }, async () => {
  await pool.query(`UPDATE vouchers SET amount_paid=0, status='Issued', net_due=3000 WHERE id IN ($1,$2)`, [`${I}-va`, `${I}-vb`]);
  await pool.query(`UPDATE vouchers SET status='Reversed' WHERE id=$1`, [`${I}-vb`]);
  await assert.rejects(() => receivePayments(I, {
    date: '2026-11-07',
    payments: [
      { voucherId: `${I}-va`, amount: 3000, paymentMode: 'SchoolCashier' },
      { voucherId: `${I}-vb`, amount: 3000, paymentMode: 'SchoolCashier' },
    ],
  }), /Reversed/);
  const a = await vrow(`${I}-va`);
  assert.equal(Number(a.amount_paid), 0);
  assert.equal(a.status, 'Issued');
});

test('each scanned voucher keeps its own date and payment mode in one batch', { skip }, async () => {
  await pool.query(`UPDATE vouchers SET amount_paid=0, status='Issued', net_due=3000 WHERE id IN ($1,$2)`, [`${I}-va`, `${I}-vb`]);
  await pool.query(`DELETE FROM transactions WHERE institution_id=$1`, [I]);
  const res = await receivePayments(I, {
    date: '2026-11-08',
    payments: [
      { voucherId: `${I}-va`, amount: 3000, paymentMode: 'SchoolCashier', date: '2026-11-05' },
      { voucherId: `${I}-vb`, amount: 3000, paymentMode: 'BankDeposit', date: '2026-11-08' },
    ],
  });
  assert.equal(res.collection.date, '2026-11-08');
  const rows = (await pool.query(`SELECT voucher_id, date, payment_mode FROM transactions WHERE institution_id=$1 ORDER BY voucher_id`, [I])).rows;
  assert.deepEqual(rows.map((r: any) => [r.voucher_id, r.date, r.payment_mode]), [
    [`${I}-va`, '2026-11-05', 'SchoolCashier'],
    [`${I}-vb`, '2026-11-08', 'BankDeposit'],
  ]);
});
