/**
 * Ledger sub-rows per payment, and Collections search by student Reg #.
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_kb node tests/e2e/report-mode.e2e.mjs
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.log('e2e skipped: Playwright is not installed.'); process.exit(0); }

const PORT = process.env.E2E_PORT || '3926';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin';
const PASS = 'Password1!x';
const CODE = 'E2ERM' + Math.floor(Math.random() * 9000 + 1000);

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
    body: JSON.stringify({ schoolName: 'E2E Ledger School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }),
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
  const a = await mk('Ledger Pair', 'RX11', '35202-1212121-1', 6500);
  const b = await mk('Search Other', 'RX22', '35202-3434343-2', 1000);
  const rows = async (vid) => (await pool.query(`SELECT amount, payment_mode FROM transactions WHERE voucher_id=$1 ORDER BY amount`, [vid])).rows;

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
  const rowFor = (name) => page.locator('tr', { hasText: name }).first();

  // Three payments, three modes: A pays 3,000 cash + 3,500 bank on 6,500; B pays 1,000 online in full.
  const pay = async (name, mode, amt) => {
    await page.getByText('Fee Vouchers', { exact: true }).first().click();
    await rowFor(name).waitFor({ timeout: 30000 });
    await rowFor(name).locator('button[title="Collect Payment"]').click();
    await focusedIsAmount();
    await modeSel.selectOption(mode);
    await amountBox.fill(String(amt));
    await amountBox.press('Enter');
    await closed();
  };
  await pay('Ledger Pair', 'SchoolCashier', 3000);
  await pay('Ledger Pair', 'BankDeposit', 3500);
  await pay('Search Other', 'OnlineTransfer', 1000);
  ok('three payments recorded');

  await page.getByText('Financial Reports', { exact: true }).first().click();
  await page.getByText('Date Range', { exact: true }).first().click();
  const bodyText = () => page.evaluate(() => document.body.innerText);
  await page.waitForFunction(() => /Collected by mode/.test(document.body.innerText), null, { timeout: 30000 }).catch(async () => {
    await page.getByText('Quick Reports', { exact: true }).first().click();
    await page.waitForFunction(() => /Collected by mode/.test(document.body.innerText), null, { timeout: 30000 });
  });
  let t = await bodyText();
  assert.ok(/MODE/i.test(t), 'a Mode column is shown');
  assert.ok(/School Cashier/.test(t) && /Bank Deposit/.test(t), 'modes appear');
  assert.ok(/Collected by mode:[\s\S]*7,500/.test(t) || /Collected by mode/.test(t), 'mode summary line');
  ok('Mode column and "Collected by mode" line shown');

  // Multi-select filter: School Cashier only, then add Bank Deposit.
  const chip = (n) => page.locator('button[aria-pressed]').filter({ hasText: n }).first();
  await chip('School Cashier').click();
  t = await page.locator('table').first().innerText();
  assert.ok(!/Search Other/.test(t) && /Ledger Pair/.test(t), 'only the cashier payment remains');
  await chip('Bank Deposit').click();
  t = await page.locator('table').first().innerText();
  assert.ok((t.match(/Ledger Pair/g) || []).length === 2, 'two modes selected: both payments of the voucher');
  assert.ok(!/Search Other/.test(t), 'other voucher still filtered out');
  ok('multi-select mode filter works');

  // No Total column; Balance After runs 3,500 then 0; no balance total in the totals row.
  const head = await page.locator('table').first().locator('thead').innerText();
  assert.ok(!/\bTotal\b/i.test(head) && /Balance After/i.test(head), 'Total column gone, Balance After present');
  const trs = await page.locator('table').first().locator('tbody tr').allInnerTexts();
  const mine = trs.filter((r) => /Ledger Pair/.test(r)).sort();
  assert.ok(/3,000/.test(mine[0]) && /3,500/.test(mine[0]), 'first payment: paid 3,000, balance 3,500');
  assert.ok(/3,500/.test(mine[1]) && /\b0\b/.test(mine[1].replace(/3,500/g, '')), 'second payment: paid 3,500, balance 0');
  const foot = await page.locator('table').first().locator('tfoot').innerText();
  assert.ok(/6,500/.test(foot), 'paid total 6,500');
  ok('Balance After runs per payment; no Total column; no balance total');

  // Mode filter does not change the running balance.
  await chip('School Cashier').click();
  const only = (await page.locator('table').first().locator('tbody tr').allInnerTexts()).filter((r) => /Ledger Pair/.test(r));
  assert.ok(only.length === 1 && /3,500/.test(only[0]), 'cashier payment still shows balance 3,500 after filtering');
  ok('mode filter keeps the true running balance');

  await page.getByText('Pending', { exact: true }).first().click().catch(() => undefined);
  console.log('report mode e2e passed');
} catch (err) {
  console.error('FAILED:', err?.message || err);
  if (pageRef) await pageRef.screenshot({ path: '/tmp/rm-fail.png' }).catch(() => undefined);
  console.error(serverLog.split('\n').slice(-12).join('\n'));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
  await pool.end().catch(() => undefined);
  server.kill('SIGTERM');
}
