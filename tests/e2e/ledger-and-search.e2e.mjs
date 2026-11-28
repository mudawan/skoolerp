/**
 * Ledger sub-rows per payment, and Collections search by student Reg #.
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_kb node tests/e2e/ledger-and-search.e2e.mjs
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.log('e2e skipped: Playwright is not installed.'); process.exit(0); }

const PORT = process.env.E2E_PORT || '3924';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin';
const PASS = 'Password1!x';
const CODE = 'E2ELS2' + Math.floor(Math.random() * 9000 + 1000);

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

  // Two payments on one voucher: 3,000 school cashier, then 3,500 bank deposit.
  await page.getByText('Fee Vouchers', { exact: true }).first().click();
  await rowFor('Ledger Pair').waitFor({ timeout: 30000 });
  await rowFor('Ledger Pair').locator('button[title="Collect Payment"]').click();
  await focusedIsAmount();
  await modeSel.selectOption('SchoolCashier');
  await amountBox.fill('3000');
  await amountBox.press('Enter');
  await closed();
  await rowFor('Ledger Pair').locator('button[title="Collect Payment"]').click();
  await focusedIsAmount();
  await modeSel.selectOption('BankDeposit');
  await amountBox.fill('3500');
  await amountBox.press('Enter');
  await closed();
  const tx = await rows(a.vid);
  assert.deepEqual(tx.map((r) => [Number(r.amount), r.payment_mode]), [[3000, 'SchoolCashier'], [3500, 'BankDeposit']]);
  ok('two payments recorded: 3,000 cash then 3,500 bank');

  // Ledger: the voucher row keeps the totals, each payment gets its own sub-row.
  await page.getByText('Students', { exact: true }).first().click();
  await rowFor('Ledger Pair').waitFor({ timeout: 30000 });
  await rowFor('Ledger Pair').locator('button[title="View Fee Collections & Ledger in Reports"]').click();
  await page.getByText('2 payments', { exact: true }).waitFor({ timeout: 30000 });
  await page.getByText('Payment 1 of 2').waitFor();
  await page.getByText('Payment 2 of 2').waitFor();
  const body = await page.locator('table').filter({ hasText: 'Payment 1 of 2' }).first().innerText();
  assert.ok(/School Cashier/.test(body) && /Bank Deposit/.test(body), 'both modes shown');
  assert.ok(/3,000/.test(body) && /3,500/.test(body) && /6,500/.test(body), 'both amounts and the total shown');
  ok('ledger shows one sub-row per payment, with both modes and amounts');

  // Collections: search by student Reg #.
  await page.getByText('Collections', { exact: true }).first().click();
  const search = page.getByPlaceholder('Search by session #, date, notes, student Reg #...');
  await search.waitFor({ timeout: 30000 });
  const shown = async () => Number((await page.getByText(/session\(s\)/).first().innerText()).match(/Showing\s+(\d+)/)?.[1]);
  await page.waitForFunction(() => /Showing\s+[1-9]/.test(document.body.innerText));
  const all = await shown();
  assert.ok(all >= 2, `two sessions expected, saw ${all}`);
  await search.fill('RX11');
  await page.waitForFunction(() => /Showing\s+2\b/.test(document.body.innerText));
  await search.fill('RX22');
  await page.waitForFunction(() => /Showing\s+0\b/.test(document.body.innerText));
  await search.fill('zzz-no-such');
  await page.waitForFunction(() => /Showing\s+0\b/.test(document.body.innerText));
  ok('Collections search finds sessions by student Reg #');
  console.log('ledger and search e2e passed');
} catch (err) {
  console.error('FAILED:', err?.message || err);
  if (pageRef) await pageRef.screenshot({ path: '/tmp/ls2-fail.png' }).catch(() => undefined);
  console.error(serverLog.split('\n').slice(-12).join('\n'));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
  await pool.end().catch(() => undefined);
  server.kill('SIGTERM');
}
