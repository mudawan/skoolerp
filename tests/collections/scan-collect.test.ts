import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { qrModules, qrRuns, readScannedVoucherNo } from '../../src/utils/voucherQr';
import {
  precheckScan, loadScanSettings, saveScanSettings, scanSettingsKey, hasSavedScanDate, looksLikeScannerBurst, voucherRemaining, bankCameraKey, loadBankCameraPref, saveBankCameraPref, isSettled, rowBaseAmount, todayISO,
} from '../../src/utils/scanCollect';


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

// ---- What the screen itself checks (everything else is the server's call) ---------------------------
test('the screen only checks for an empty scan and a voucher already in the list', () => {
  const inList = [{ voucherNo: 'VCH-A' }];
  assert.deepEqual(precheckScan('  vch-b \r\n', inList), { ok: true, code: 'vch-b' });
  assert.match((precheckScan('vch-a', inList) as any).reason, /already in the list/);
  assert.match((precheckScan('   ', inList) as any).reason, /Empty/);
});

test('an already-paid voucher needs a typed amount; an open one collects its balance', () => {
  const paid = { netDue: 3000, amountPaid: 3000 };
  const open = { netDue: 3000, amountPaid: 1000 };
  assert.equal(isSettled(paid), true);
  assert.equal(rowBaseAmount(paid, ''), 0);
  assert.equal(rowBaseAmount(paid, '1500'), 1500);
  assert.equal(isSettled(open), false);
  assert.equal(voucherRemaining(open), 2000);
  assert.equal(rowBaseAmount(open, '999'), 2000); // a typed amount is ignored while a balance remains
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

test('hasSavedScanDate distinguishes explicit used dates from empty or missing dates, and todayISO matches local calendar date', () => {
  const now = new Date();
  const expectedLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  assert.equal(todayISO(), expectedLocal);

  const st = memory();
  assert.equal(hasSavedScanDate(st, 's1'), false);
  saveScanSettings(st, 's1', { date: '', mode: 'SchoolCashier', muted: true, cameraId: '' });
  assert.equal(hasSavedScanDate(st, 's1'), false);
  assert.equal(loadScanSettings(st, 's1').date, expectedLocal, 'empty stored date falls back to local system today');
  saveScanSettings(st, 's1', { date: '2026-10-31', mode: 'SchoolCashier', muted: true, cameraId: '' });
  assert.equal(hasSavedScanDate(st, 's1'), true);
  assert.equal(hasSavedScanDate(undefined, 's1'), false);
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

test('a second (duplicate) payment on a paid voucher is accepted by the server', { skip }, async () => {
  await pool.query(`UPDATE vouchers SET amount_paid=net_due, status='Paid' WHERE id=$1`, [`${I}-va`]);
  const res = await receivePayments(I, {
    date: '2026-11-08',
    payments: [{ voucherId: `${I}-va`, amount: 500, paymentMode: 'SchoolCashier', date: '2026-11-08' }],
  });
  assert.equal(res.collection.totalAmount, 500);
});

test('the bank scan popup remembers whether the camera was in use', () => {
  const mem: Record<string, string> = {};
  const storage = { getItem: (k: string) => (k in mem ? mem[k] : null), setItem: (k: string, v: string) => void (mem[k] = v) };
  const k = bankCameraKey('inst-1');
  assert.equal(loadBankCameraPref(storage, k), false); // never used: off
  saveBankCameraPref(storage, k, true);
  assert.equal(loadBankCameraPref(storage, k), true);
  assert.equal(loadBankCameraPref(storage, bankCameraKey('inst-2')), false); // per school
  saveBankCameraPref(storage, k, false);
  assert.equal(loadBankCameraPref(storage, k), false);
  assert.equal(loadBankCameraPref(undefined, k), false); // storage unavailable
});

test('the shared server lookup applies one set of voucher rules', { skip }, async () => {
  const { resolveScannedVoucher } = await import('../../server/voucher-scan');
  const ins = (id: string, no: string, student: string, month: string, status: string, net = 3000, paid = 0, inst = I) =>
    pool.query(`INSERT INTO vouchers (id, institution_id, voucher_no, student_id, month, net_due, amount_paid, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, inst, no, student, month, net, paid, status]);
  const stu = (id: string, inst = I) =>
    pool.query(`INSERT INTO students (id, institution_id, name, reg_no, father_name, class_id, status) VALUES ($1,$2,$1,$1,'F',$3,'Active')`, [id, inst, `${inst}-c`]);
  for (const x of ['r1', 'r2', 'r3', 'r4', 'r5']) await stu(`${I}-${x}`);
  await pool.query(`INSERT INTO institutions (id, name, code) VALUES ('inst-other','Other','OTHER1') ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ('inst-other-c','inst-other','C') ON CONFLICT DO NOTHING`);
  await stu('other-s', 'inst-other');
  await ins('rv1', 'RES-1', `${I}-r1`, '2026-11', 'Issued');
  await ins('rv2', 'RES-2', `${I}-r2`, '2026-11', 'Reversed');
  await ins('rv3', 'RES-3', `${I}-r3`, '2026-10', 'Carried');
  await ins('rv4a', 'RES-4a', `${I}-r4`, '2026-10', 'Issued');
  await ins('rv4b', 'RES-4b', `${I}-r4`, '2026-11', 'Issued');
  await ins('rv5', 'RES-5', `${I}-r5`, '2026-11', 'Paid', 3000, 3000);
  await ins('rvo', 'RES-OTHER', 'other-s', '2026-11', 'Issued', 3000, 0, 'inst-other');

  const ok: any = await resolveScannedVoucher(pool, I, '  res-1\r\n');
  assert.equal(ok.ok, true);
  assert.deepEqual([ok.voucher.voucherNo, ok.voucher.studentName, ok.voucher.className, ok.voucher.month, ok.voucher.netDue, ok.voucher.amountPaid],
    ['RES-1', `${I}-r1`, 'C', '2026-11', 3000, 0]);
  const why = async (c: string) => ((await resolveScannedVoucher(pool, I, c)) as any).reason as string;
  assert.match(await why(''), /Empty/);
  assert.match(await why('NOPE'), /No voucher/);
  assert.match(await why('RES-OTHER'), /No voucher/); // another school's voucher is invisible
  assert.match(await why('RES-2'), /reversed/);
  assert.match(await why('RES-3'), /carried forward/);
  assert.match(await why('RES-4a'), /latest voucher/);
  assert.equal(((await resolveScannedVoucher(pool, I, 'RES-4b')) as any).ok, true);
  assert.equal(((await resolveScannedVoucher(pool, I, 'RES-5')) as any).ok, true, 'an already-paid voucher is allowed');

  await pool.query(`INSERT INTO locked_months (institution_id, month, locked_by, locked_by_name) VALUES ($1,'2026-11','t','t') ON CONFLICT DO NOTHING`, [I]);
  assert.match(await why('RES-1'), /locked/);
  await pool.query(`DELETE FROM locked_months WHERE institution_id=$1`, [I]);
  await pool.query(`DELETE FROM institutions WHERE id='inst-other'`);
});
