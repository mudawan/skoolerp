/**
 * Keyboard-only fee collection: open Record Payment, type a student, Enter, Enter -> recorded.
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_kb node tests/e2e/keyboard-collect.e2e.mjs
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.log('e2e skipped: Playwright is not installed.'); process.exit(0); }

const PORT = process.env.E2E_PORT || '3922';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin';
const PASS = 'Password1!x';
const CODE = 'E2EKB' + Math.floor(Math.random() * 9000 + 1000);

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
    body: JSON.stringify({ schoolName: 'E2E Keyboard School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }),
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
  const a = await mk('Kiran Alpha', 'K1', '35202-5555555-1', 2000);
  const b = await mk('Zoya Beta', 'K2', '35202-6666666-2', 3000);
  const c = await mk('Mona Gamma', 'K3', '35202-7777777-3', 1500);
  const paid = async (vid) => (await pool.query(`SELECT amount_paid, status FROM vouchers WHERE id=$1`, [vid])).rows[0];
  const txCount = async () => Number((await pool.query(`SELECT COUNT(*) n FROM transactions WHERE institution_id=$1`, [I])).rows[0].n);

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  pageRef = page;
  await page.goto(BASE + '/');
  const inputs = await page.$$('input');
  await inputs[0].fill(USER); await inputs[1].fill(PASS); await inputs[2].fill(CODE);
  await page.click('text=Sign In to Workspace');
  await page.getByText('Collections', { exact: true }).first().waitFor({ timeout: 60000 });
  await page.getByText('Collections', { exact: true }).first().click();
  await page.locator('#btn-record-payment').waitFor({ timeout: 30000 });
  const searchBox = page.getByPlaceholder('Search by student name, Reg #, voucher #, class...');
  const amountBox = page.locator('input[data-collect-amount]');
  const open = async () => { await page.locator('#btn-record-payment').click(); await searchBox.waitFor(); };

  // 1. caret starts in the search box; type, Enter, Enter records the full balance.
  await open();
  assert.ok(await searchBox.evaluate((el) => el === document.activeElement), 'search box has focus on open');
  ok('modal opens with the caret in the student search');
  await page.keyboard.type('Kiran');
  await page.keyboard.press('Enter');
  await amountBox.waitFor();
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-collect-amount'));
  assert.equal(await amountBox.inputValue(), '2000');
  assert.equal(await txCount(), 0, 'first Enter only selected the voucher');
  ok('first Enter selects the voucher and moves focus to the amount (balance prefilled)');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('input[data-collect-amount]'), null, { timeout: 15000 });
  let v = await paid(a.vid);
  assert.equal(Number(v.amount_paid), 2000); assert.equal(v.status, 'Paid');
  assert.equal(await txCount(), 1);
  ok('second Enter records the full balance and closes the modal');

  // 2. partial: type over the selected amount, Enter.
  await open();
  await page.keyboard.type('Zoya');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-collect-amount'));
  await page.keyboard.type('1200');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('input[data-collect-amount]'), null, { timeout: 15000 });
  v = await paid(b.vid);
  assert.equal(Number(v.amount_paid), 1200); assert.equal(v.status, 'Partial');
  ok('typing over the selected amount records a partial payment');

  // 3. a held-down Enter picks the voucher but does not also record.
  await open();
  await page.keyboard.type('Mona');
  await page.keyboard.down('Enter'); await page.keyboard.down('Enter'); await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await new Promise((r) => setTimeout(r, 800));
  v = await paid(c.vid);
  assert.equal(Number(v.amount_paid), 0, 'held Enter did not record');
  assert.equal(await txCount(), 2);
  ok('a held-down Enter selects but never records');
  await page.keyboard.press('Escape');

  // 4. a fully paid voucher does not record on Enter.
  await open();
  await page.keyboard.type('Kiran');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-collect-amount'));
  await page.keyboard.press('Enter');
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(await txCount(), 2, 'no payment for a zero balance');
  ok('a fully paid voucher records nothing on Enter');
  console.log('keyboard collect e2e passed');
} catch (err) {
  console.error('FAILED:', err?.message || err);
  if (pageRef) await pageRef.screenshot({ path: '/tmp/kb-fail.png' }).catch(() => undefined);
  console.error(serverLog.split('\n').slice(-12).join('\n'));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
  await pool.end().catch(() => undefined);
  server.kill('SIGTERM');
}
