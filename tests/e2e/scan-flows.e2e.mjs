/**
 * End-to-end check of both voucher-scan flows through the real app: real server, real PostgreSQL, real browser.
 *
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e npm run test:e2e
 *
 * The database must be disposable: the test registers its own school in it. Without E2E_DATABASE_URL, or without
 * Playwright installed, the test says so and exits successfully, so it never blocks a normal `npm test`.
 * (Needs: npm i -D playwright && npx playwright install chromium)
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) {
  console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.');
  process.exit(0);
}
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.log('e2e skipped: Playwright is not installed (npm i -D playwright && npx playwright install chromium).');
  process.exit(0);
}

const PORT = process.env.E2E_PORT || '3917';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin';
const PASS = 'Password1!x';
const CODE = 'E2ESCAN' + Math.floor(Math.random() * 9000 + 1000);

const now = new Date();
const monthOf = (offset) => {
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const M = monthOf(0);
const PREV = monthOf(-1);

// ---- start the real server ---------------------------------------------------------------------------
const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, DATABASE_URL: DB, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
const stop = () => server.kill('SIGTERM');
process.on('exit', stop);

const waitUp = async () => {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(BASE + '/api/auth/me')).status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('server did not start:\n' + serverLog.slice(-2000));
};

const pool = new pg.Pool({ connectionString: DB });
let browser;
const steps = [];
const ok = (name) => {
  steps.push(name);
  console.log('  ok  ' + name);
};

try {
  await waitUp();

  // ---- a fresh school with a few vouchers, set up through the real registration endpoint -------------
  const reg = await (await fetch(BASE + '/api/auth/register-institution', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schoolName: 'E2E Scan School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }),
  })).json();
  assert.ok(reg.success, 'registration failed: ' + JSON.stringify(reg));
  const inst = (await pool.query(`SELECT id, code FROM institutions WHERE code = $1`, [CODE])).rows[0];
  assert.ok(inst, 'institution not found');
  const I = inst.id;

  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Class E2E') ON CONFLICT DO NOTHING`, [`${I}-c`, I]);
  const stu = async (k, name) =>
    pool.query(`INSERT INTO students (id, institution_id, name, reg_no, father_name, class_id, status) VALUES ($1,$2,$3,$4,'Father',$5,'Active')`, [`${I}-${k}`, I, name, `E2E-${k}`, `${I}-c`]);
  const vch = async (k, no, student, month, status, net, paid) => {
    await pool.query(
      `INSERT INTO vouchers (id, institution_id, voucher_no, student_id, month, net_due, amount_paid, status, due_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [`${I}-v${k}`, I, no, `${I}-${student}`, month, net, paid, status, `${month}-28`]
    );
    await pool.query(`INSERT INTO voucher_particulars (id, voucher_id, kind, label, amount, sort_order) VALUES ($1,$2,'Tuition','Tuition Fee',$3,0)`, [`${I}-p${k}`, `${I}-v${k}`, net]);
  };
  for (const [k, n] of [['a', 'Asma Ali'], ['b', 'Bilal Baig'], ['c', 'Chand Cheema'], ['d', 'Daniyal Dar'], ['e', 'Eman Esa']]) await stu(k, n);
  await vch('a', 'E2E-A', 'a', M, 'Issued', 3000, 0); // plain collection with a late fine
  await vch('b', 'E2E-B', 'b', M, 'Issued', 4000, 0); // matched from the bank statement
  await vch('c', 'E2E-C', 'c', M, 'Paid', 3000, 3000); // already paid: a duplicate payment
  await vch('d1', 'E2E-D1', 'd', PREV, 'Issued', 3000, 0); // older voucher of a student with a newer one
  await vch('d2', 'E2E-D2', 'd', M, 'Issued', 3000, 0);
  await vch('e', 'E2E-E', 'e', M, 'Reversed', 3000, 0);

  // ---- sign in through the real login form ----------------------------------------------------------
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/');
  const inputs = await page.$$('input');
  await inputs[0].fill(USER);
  await inputs[1].fill(PASS);
  await inputs[2].fill(CODE);
  await page.click('text=Sign In to Workspace');
  await page.getByText('Collections', { exact: true }).first().waitFor({ timeout: 60000 });
  ok('signed in');

  // ---- Scan & Collect --------------------------------------------------------------------------------
  await page.getByText('Collections', { exact: true }).first().click();
  await page.click('#btn-scan-collect');
  const scan = page.locator('input[aria-label="Scan voucher"]');
  const send = async (code) => {
    await scan.click();
    await page.keyboard.type(code, { delay: 5 });
    await page.keyboard.press('Enter');
  };
  const alertText = async () => (await page.getByRole('alert').first().innerText().catch(() => '')) || '';
  const refused = async (code, re) => {
    await send(code);
    await page.getByText(re).first().waitFor({ timeout: 10000 });
  };

  await send('e2e-a');
  await page.getByText('E2E-A', { exact: true }).waitFor({ timeout: 10000 });
  ok('scan: a good voucher joins the list (case ignored)');
  await refused('E2E-A', /already in the list/);
  ok('scan: the same voucher twice is refused');
  await refused('E2E-D1', /latest voucher/);
  ok("scan: an older voucher of a student with a newer one is refused by the server");
  await refused('E2E-E', /reversed/);
  ok('scan: a reversed voucher is refused');
  await refused('NO-SUCH', /No voucher/);
  ok('scan: an unknown code is refused');

  await send('E2E-C');
  await page.getByText('Already paid').first().waitFor({ timeout: 10000 });
  ok('scan: an already-paid voucher is accepted and asks for an amount');

  await page.locator('input[aria-label="Fine for E2E-A"]').fill('200');
  const recordBtn = page.getByRole('button', { name: /^Record \d/ });
  await recordBtn.click(); // the paid voucher has no amount yet
  await page.getByText(/Enter the amount received/).first().waitFor({ timeout: 10000 });
  ok('record: blocked until the already-paid voucher has an amount');
  await page.locator('input[aria-label="Amount received for E2E-C"]').fill('500');
  await recordBtn.click();
  await page.getByText(/Recorded 2 collection/).first().waitFor({ timeout: 20000 });
  ok('record: the batch is recorded');

  const row = async (no) => (await pool.query(`SELECT net_due, amount_paid, status FROM vouchers WHERE institution_id=$1 AND voucher_no=$2`, [I, no])).rows[0];
  const a = await row('E2E-A');
  assert.equal(Number(a.amount_paid), 3200, 'A paid its balance plus the fine');
  assert.equal(Number(a.net_due), 3200, 'the fine is on the voucher');
  assert.equal(a.status, 'Paid');
  const c = await row('E2E-C');
  assert.equal(Number(c.amount_paid), 3500, 'C took the duplicate payment');
  const notes = (await pool.query(`SELECT notes FROM transactions WHERE institution_id=$1 ORDER BY created_at`, [I])).rows.map((r) => r.notes);
  assert.ok(notes.some((n) => /Scan collection for E2E-A/.test(n)));
  ok('database: balances, fine and notes are as expected');

  // ---- Bank statement: match a credit by scanning ---------------------------------------------------
  const csv = ['Date,Narration,Chq/Ref No,Debit,Credit,Balance', `01/${M.slice(5)}/${M.slice(0, 4)},CASH DEPOSIT UNKNOWN PAYER,FT777,,"4,000.00","10.00"`].join('\n');
  const upRes = await ctx.request.post(`${BASE}/api/bank-statements/uploads`, {
    headers: { 'x-institution-id': I, Origin: BASE, 'x-client-id': 'e2e' },
    data: { filename: 'e2e.csv', mimeType: 'text/csv', contentBase64: Buffer.from(csv).toString('base64'), feeMonth: M },
  });
  const upBody = await upRes.json();
  assert.ok(upBody.success, 'upload failed: ' + JSON.stringify(upBody));
  await page.reload();
  await page.getByText('Bank Statements', { exact: true }).first().click();
  await page.getByText('e2e.csv').first().click();
  const qrIcon = page.getByRole('button', { name: 'Match by scanning the voucher QR code' }).first();
  await qrIcon.waitFor({ timeout: 20000 });
  await qrIcon.click();
  const bscan = page.locator('input[aria-label="Scan voucher"]');
  await bscan.waitFor();
  assert.equal(await bscan.evaluate((el) => el === document.activeElement), true, 'the cursor starts in the scan field');
  await bscan.fill('E2E-D1');
  await page.keyboard.press('Enter');
  await page.getByText(/is a .* voucher, but this statement is for|latest voucher/).first().waitFor({ timeout: 10000 });
  ok('bank: a voucher that cannot take payment shows its reason');
  await bscan.fill('E2E-B');
  await page.keyboard.press('Enter');
  // The popup's own proof that the scan resolved (the student's name also appears behind it as a suggestion).
  await page.getByText('Matched by scanned voucher E2E-B').waitFor({ timeout: 10000 });
  ok('bank: a good scan shows the student');
  await page.keyboard.press('Enter');
  await page.getByText('QR', { exact: true }).first().waitFor({ timeout: 10000 });
  const t = (await pool.query(`SELECT student_id, status, matched_via, matched_voucher_no FROM bank_statement_transactions WHERE institution_id=$1`, [I])).rows[0];
  assert.equal(t.status, 'assigned');
  assert.equal(t.student_id, `${I}-b`);
  assert.equal(t.matched_via, 'qr');
  assert.equal(t.matched_voucher_no, 'E2E-B');
  ok('bank: Enter assigns the student and the credit carries the QR note');

  // ---- Bank statement: a credit that is the school cashier's deposit ---------------------------------
  const cashierRow = (k, student, voucher, amount, day) =>
    pool.query(
      `INSERT INTO transactions (id, institution_id, txn_no, voucher_id, student_id, month, amount, payment_mode, date) VALUES ($1,$2,$3,$4,$5,$6,$7,'SchoolCashier',$8)`,
      [`${I}-cash-${k}`, I, `CASH-${k}`, `${I}-v${voucher}`, `${I}-${student}`, M, amount, `${M}-${day}`]
    );
  await cashierRow(1, 'a', 'a', 3000, '02');
  await cashierRow(2, 'b', 'b', 2000, '02');
  await cashierRow(3, 'c', 'c', 4500, '03');
  const snap = async () => (await pool.query(`SELECT (SELECT COUNT(*) FROM transactions WHERE institution_id=$1) AS n, (SELECT COALESCE(SUM(amount),0) FROM transactions WHERE institution_id=$1) AS s, (SELECT COALESCE(SUM(amount_paid),0) FROM vouchers WHERE institution_id=$1) AS p, (SELECT COUNT(*) FROM collections WHERE institution_id=$1) AS c`, [I])).rows[0];
  const moneyBefore = await snap();
  const csv2 = ['Date,Narration,Chq/Ref No,Debit,Credit,Balance', `05/${M.slice(5)}/${M.slice(0, 4)},CASH DEPOSIT SCHOOL,FT801,,"5,000.00","20.00"`, `05/${M.slice(5)}/${M.slice(0, 4)},CASH DEPOSIT SCHOOL,FT802,,"4,500.00","30.00"`].join('\n');
  const up2 = await (await ctx.request.post(`${BASE}/api/bank-statements/uploads`, {
    headers: { 'x-institution-id': I, Origin: BASE, 'x-client-id': 'e2e' },
    data: { filename: 'e2e-cashier.csv', mimeType: 'text/csv', contentBase64: Buffer.from(csv2).toString('base64'), feeMonth: M },
  })).json();
  assert.ok(up2.success, 'second upload failed: ' + JSON.stringify(up2));
  await page.reload();
  await page.getByText('Bank Statements', { exact: true }).first().click();
  await page.getByText('e2e-cashier.csv').first().click();
  await page.getByText(/School cashier cash not yet matched to a bank deposit/).waitFor({ timeout: 20000 });
  ok('cashier: undeposited cashier cash is shown');
  const depBtn = page.getByRole('button', { name: "Mark as the school cashier's deposit" }).first();
  await depBtn.waitFor({ timeout: 20000 });
  await depBtn.click();
  await page.getByText('Matches', { exact: true }).waitFor({ timeout: 10000 });
  ok('cashier: the date whose payments equal the credit is offered and preselected');
  await page.keyboard.press('Enter');
  await page.getByText(/Recorded as the school cashier's deposit of/).waitFor({ timeout: 10000 });
  const first = (await pool.query(`SELECT t.status, (SELECT COUNT(*) FROM bank_statement_deposit_links l WHERE l.bank_txn_id = t.id) AS links FROM bank_statement_transactions t WHERE t.institution_id=$1 AND t.reference='FT801'`, [I])).rows[0];
  assert.equal(first.status, 'deposit');
  assert.equal(Number(first.links), 2);
  ok('cashier: Enter links the credit to that date\'s two payments');
  // The second credit by keyboard: C then Enter.
  await page.getByRole('listbox', { name: 'Collection dates' }).waitFor({ state: 'detached', timeout: 10000 }); // the picker closes once the screen has reloaded
  await page.getByRole('button', { name: /To Do \(1\)/ }).waitFor({ timeout: 10000 });
  await page.getByText('4,500').first().waitFor();
  await page.keyboard.press('c');
  await page.getByRole('listbox', { name: 'Collection dates' }).waitFor({ timeout: 10000 });
  await page.getByText('Matches', { exact: true }).waitFor({ timeout: 10000 });
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /Cashier Deposits \(2\)/ }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: /Cashier Deposits \(2\)/ }).click();
  await page.getByText(/Collected/).first().waitFor({ timeout: 10000 });
  const left = (await pool.query(`SELECT COUNT(*) AS n FROM bank_statement_transactions WHERE institution_id=$1 AND status='deposit'`, [I])).rows[0];
  assert.equal(Number(left.n), 2);
  ok('cashier: the second credit by keyboard; both show on the Cashier Deposits tab');
  assert.deepEqual(await snap(), moneyBefore);
  ok('cashier: no payments were created or changed by the deposit links');

  console.log(`\n${steps.length} end-to-end checks passed.`);
} catch (e) {
  console.error('\nE2E FAILED:', e?.message || e);
  if (browser) {
    try {
      const pages = browser.contexts().flatMap((c) => c.pages());
      if (pages[0]) await pages[0].screenshot({ path: 'e2e-failure.png' });
      console.error('Screenshot saved to e2e-failure.png');
    } catch { /* ignore */ }
  }
  console.error('\nServer log (tail):\n' + serverLog.slice(-1500));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await pool.end().catch(() => undefined);
  stop();
}
