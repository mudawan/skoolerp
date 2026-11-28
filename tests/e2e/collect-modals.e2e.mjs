/**
 * The shared Record Fee Collection modal from Vouchers, Defaulters and the student ledger.
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_kb node tests/e2e/collect-modals.e2e.mjs
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.log('e2e skipped: Playwright is not installed.'); process.exit(0); }

const PORT = process.env.E2E_PORT || '3923';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin';
const PASS = 'Password1!x';
const CODE = 'E2ECM' + Math.floor(Math.random() * 9000 + 1000);

const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, DATABASE_URL: DB, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
process.on('exit', () => server.kill('SIGTERM'));
const pool = new pg.Pool({ connectionString: DB });
let browser, pageRef;
const ok = (n) => console.log('  ok  ' + n);

try {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/api/auth/me')).status < 500) break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  const reg = await (await fetch(BASE + '/api/auth/register-institution', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schoolName: 'E2E Modals School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }),
  })).json();
  assert.ok(reg.success, JSON.stringify(reg));
  const I = (await pool.query(`SELECT id FROM institutions WHERE code = $1`, [CODE])).rows[0].id;
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Class K')`, [`${I}-c`, I]);
  const month = new Date().toISOString().slice(0, 7);
  const mk = async (n, reg, cnic, net) => {
    const sid = `${I}-s-${reg}`;
    await pool.query(`INSERT INTO families (id, institution_id, family_no, head_name, father_national_id) VALUES ($1,$2,$3,$4,$5)`, [`${I}-f-${reg}`, I, `FAM-${reg}`, 'Father ' + n, cnic]);
    await pool.query(`INSERT INTO students (id, institution_id, name, reg_no, student_no, class_id, status, gender, father_name, father_national_id, family_id) VALUES ($1,$2,$3,$4,$4,$5,'Active','Male',$6,$7,$8)`, [sid, I, n, reg, `${I}-c`, 'Father ' + n, cnic, `${I}-f-${reg}`]);
    const vid = `${I}-v-${reg}`;
    await pool.query(`INSERT INTO vouchers (id, institution_id, voucher_no, student_id, month, class_id, issue_date, due_date, gross_total, net_due, amount_paid, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,0,'Issued')`, [vid, I, 'V-' + reg, sid, month, `${I}-c`, month + '-01', month + '-10', net]);
    await pool.query(`INSERT INTO voucher_particulars (id, voucher_id, kind, label, amount, sort_order) VALUES ($1,$2,'Tuition','Tuition',$3,0)`, [vid + '-p', vid, net]);
    return { sid, vid };
  };
  const a = await mk('Alpha Vouch', 'M1', '35202-1111111-1', 2000);
  const b = await mk('Beta Defl', 'M2', '35202-2222222-2', 3000);
  const c = await mk('Gamma Ledg', 'M3', '35202-3333333-3', 1500);
  const d = await mk('Delta Paid', 'M4', '35202-4444444-4', 1000);
  await pool.query(`UPDATE vouchers SET amount_paid = 1000, status = 'Paid' WHERE id = $1`, [d.vid]);
  const vrow = async (vid) => (await pool.query(`SELECT amount_paid, status FROM vouchers WHERE id=$1`, [vid])).rows[0];
  const lastTx = async (vid) => (await pool.query(`SELECT amount, payment_mode FROM transactions WHERE voucher_id=$1 ORDER BY created_at DESC NULLS LAST LIMIT 1`, [vid])).rows[0];
  const txCount = async () => Number((await pool.query(`SELECT COUNT(*) n FROM transactions WHERE institution_id=$1`, [I])).rows[0].n);

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const page = await ctx.newPage();
  pageRef = page;
  await page.goto(BASE + '/');
  const inputs = await page.$$('input');
  await inputs[0].fill(USER); await inputs[1].fill(PASS); await inputs[2].fill(CODE);
  await page.click('text=Sign In to Workspace');
  await page.getByText('Fee Vouchers', { exact: true }).first().waitFor({ timeout: 60000 });
  const amountBox = page.locator('input[data-collect-amount]');
  const modeSel = page.locator('select').filter({ has: page.locator('option[value="SchoolCashier"]') }).first();
  const focusedIsAmount = () => page.waitForFunction(() => document.activeElement?.hasAttribute('data-collect-amount'));
  const closed = () => page.waitForFunction(() => !document.querySelector('input[data-collect-amount]'), null, { timeout: 15000 });

  // 1. Vouchers view: caret in the amount, balance prefilled, pick School Cashier, Enter records.
  await page.getByText('Fee Vouchers', { exact: true }).first().click();
  const vrowFor = (name) => page.locator('tr', { hasText: name }).first();
  await vrowFor('Alpha Vouch').waitFor({ timeout: 30000 });
  await vrowFor('Alpha Vouch').locator('button[title="Collect Payment"]').click();
  await focusedIsAmount();
  assert.equal(await amountBox.inputValue(), '2000');
  await modeSel.selectOption('SchoolCashier');
  await amountBox.focus();
  await page.keyboard.press('Enter');
  await closed();
  assert.equal(Number((await vrow(a.vid)).amount_paid), 2000);
  assert.equal((await lastTx(a.vid)).payment_mode, 'SchoolCashier');
  ok('Vouchers view: caret in amount, Enter records, mode saved');

  // 2. Defaulters: opens on the remembered mode (School Cashier) and records with Enter.
  await page.getByText('Defaulters & Arrears', { exact: true }).first().click();
  await vrowFor('Beta Defl').waitFor({ timeout: 30000 });
  await vrowFor('Beta Defl').locator('button[title^="Collect"]').first().click();
  await focusedIsAmount();
  assert.equal(await modeSel.inputValue(), 'SchoolCashier', 'remembered mode');
  assert.equal(await amountBox.inputValue(), '3000');
  await page.keyboard.press('Enter');
  await closed();
  assert.equal(Number((await vrow(b.vid)).amount_paid), 3000);
  assert.equal((await lastTx(b.vid)).payment_mode, 'SchoolCashier');
  ok('Defaulters view: remembered mode, Enter records');

  // 3. Student ledger: Esc closes only the modal; Enter records.
  await page.getByText('Students', { exact: true }).first().click();
  await vrowFor('Gamma Ledg').waitFor({ timeout: 30000 });
  await vrowFor('Gamma Ledg').locator('button[title="View Fee Collections & Ledger in Reports"]').click();
  const deposit = page.locator('button[title="Deposit fee payment"]').first();
  await deposit.waitFor({ timeout: 30000 });
  await deposit.click();
  await focusedIsAmount();
  assert.equal(await amountBox.inputValue(), '1500');
  await page.keyboard.press('Escape');
  await closed();
  await deposit.waitFor();
  assert.equal(await txCount(), 2);
  ok('Student ledger: Esc closes only the collect modal');
  await deposit.click();
  await focusedIsAmount();
  await page.keyboard.press('Enter');
  await closed();
  assert.equal(Number((await vrow(c.vid)).amount_paid), 1500);
  ok('Student ledger: Enter records');

  // 4. Fully paid voucher: empty amount, Enter does nothing, typing an advance records it.
  await page.getByText('Fee Vouchers', { exact: true }).first().click();
  await vrowFor('Delta Paid').waitFor({ timeout: 30000 });
  await vrowFor('Delta Paid').locator('button[title="Record Additional / Advance Payment"]').click();
  await focusedIsAmount();
  assert.equal(await amountBox.inputValue(), '');
  await page.keyboard.press('Enter');
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(await txCount(), 3, 'no payment recorded for a blank amount');
  await page.keyboard.type('500');
  await page.keyboard.press('Enter');
  await closed();
  assert.equal(Number((await vrow(d.vid)).amount_paid), 1500);
  assert.equal(await txCount(), 4);
  ok('fully paid voucher: blank amount records nothing; a typed advance is recorded');
  console.log('collect modals e2e passed');
} catch (err) {
  console.error('FAILED:', err?.message || err);
  if (pageRef) await pageRef.screenshot({ path: '/tmp/cm-fail.png' }).catch(() => undefined);
  console.error(serverLog.split('\n').slice(-12).join('\n'));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
  await pool.end().catch(() => undefined);
  server.kill('SIGTERM');
}
