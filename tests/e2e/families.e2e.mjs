/**
 * End-to-end check of the family rules: real server, real PostgreSQL, real browser.
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_fam node tests/e2e/families.e2e.mjs
 * Rules: a student always has a family; the family's father National ID is the student's;
 * a family with students cannot be deleted.
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.log('e2e skipped: Playwright is not installed.'); process.exit(0); }

const PORT = process.env.E2E_PORT || '3918';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin';
const PASS = 'Password1!x';
const CODE = 'E2EFAM' + Math.floor(Math.random() * 9000 + 1000);

const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, DATABASE_URL: DB, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
process.on('exit', () => server.kill('SIGTERM'));
const waitUp = async () => {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/api/auth/me')).status < 500) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('server did not start:\n' + serverLog.slice(-2000));
};
const pool = new pg.Pool({ connectionString: DB });
let browser;
let pageRef;
const ok = (name) => console.log('  ok  ' + name);

try {
  await waitUp();
  const reg = await (await fetch(BASE + '/api/auth/register-institution', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schoolName: 'E2E Family School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }),
  })).json();
  assert.ok(reg.success, 'registration failed: ' + JSON.stringify(reg));
  const I = (await pool.query(`SELECT id FROM institutions WHERE code = $1`, [CODE])).rows[0].id;
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Class F') ON CONFLICT DO NOTHING`, [`${I}-c`, I]);

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  pageRef = page;
  await page.goto(BASE + '/');
  const inputs = await page.$$('input');
  await inputs[0].fill(USER); await inputs[1].fill(PASS); await inputs[2].fill(CODE);
  await page.click('text=Sign In to Workspace');
  await page.getByText('Families', { exact: true }).first().waitFor({ timeout: 60000 });
  ok('signed in');

  const signInIfAsked = async () => {
    const btn = page.getByText('Sign In to Workspace');
    if (await btn.isVisible().catch(() => false)) {
      const ins = await page.$$('input');
      await ins[0].fill(USER); await ins[1].fill(PASS); await ins[2].fill(CODE);
      await btn.click();
    }
    await page.getByText('Families', { exact: true }).first().waitFor({ timeout: 60000 });
  };
  const hdr = { 'x-institution-id': I, Origin: BASE, 'x-client-id': 'e2e' };
  const post = async (url, data) => (await ctx.request.post(BASE + url, { headers: hdr, data })).json();
  const del = async (url) => ({ status: (await ctx.request.delete(BASE + url, { headers: hdr })).status() });
  const stuRow = async (reg) => (await pool.query(`SELECT * FROM students WHERE institution_id=$1 AND reg_no=$2`, [I, reg])).rows[0];
  const famRow = async (id) => (await pool.query(`SELECT * FROM families WHERE id=$1`, [id])).rows[0];
  const base = (n, reg, cnic) => ({ name: n, regNo: reg, studentNo: reg, classId: `${I}-c`, status: 'Active', gender: 'Male', fatherName: 'Father ' + n, fatherNationalId: cnic, fatherPhone: '0300', monthlyDiscount: 0 });

  // ---- server: a student saved without a family gets one ---------------------------------------------
  let r = await post('/api/students/batch', { upserts: [base('Ali One', 'F1', '35202-1111111-1')] });
  assert.ok(r.success, JSON.stringify(r));
  const f1 = (await stuRow('F1')).family_id;
  assert.ok(f1, 'a new family was created for the student');
  assert.equal((await famRow(f1)).father_national_id, '35202-1111111-1');
  ok('server: a student saved with no family gets a new family from the father ID');

  r = await post('/api/students/batch', { upserts: [base('Ali Two', 'F2', '3520211111111')] }); // same ID, no dashes
  assert.ok(r.success, JSON.stringify(r));
  assert.equal((await stuRow('F2')).family_id, f1, 'same ID (without dashes) joins the same family');
  r = await post('/api/students/batch', { upserts: [base('Bea Three', 'F3', '35202-2222222-2')] });
  const f2 = (await stuRow('F3')).family_id;
  assert.notEqual(f2, f1);
  ok('server: the same father ID, formatted differently, joins the same family');

  r = await post('/api/students/batch', { upserts: [base('No ID', 'F9', '')] });
  assert.equal(r.success, false);
  assert.match(r.error || '', /Father National ID is required/);
  ok('server: a student without a father ID is refused');

  // ---- server: a family with students cannot be deleted ----------------------------------------------
  const d1 = await del(`/api/families/${f1}`);
  assert.equal(d1.status, 409);
  const d2 = await post('/api/families/batch', { deleteIds: [f1] });
  assert.equal(d2.success, false);
  assert.match(d2.error || '', /Move the students/);
  assert.ok(await famRow(f1), 'the family is still there');
  ok('server: deleting a family that has students is refused (single and batch)');

  const empty = await post('/api/families', { headName: 'Empty Head', fatherNationalId: '35202-3333333-3', contactPhone: '0300' });
  assert.ok(empty.success, JSON.stringify(empty));
  assert.equal((await del(`/api/families/${empty.item.id}`)).status, 200);
  ok('server: an empty family can be deleted');

  // ---- UI: link moves the student and sets the family father ID ---------------------------------------
  await page.reload(); // the page loaded before the records above were created
  await page.waitForTimeout(1500);
  await signInIfAsked();
  await page.getByText('Families', { exact: true }).first().click();
  await page.getByPlaceholder(/Search family #/).fill('35202-1111111-1');
  await page.getByRole('button', { name: /Manage/ }).first().click();
  await page.getByPlaceholder(/Search student by name/).fill('Bea');
  await page.getByRole('button', { name: /Bea Three/ }).first().click();
  await page.getByRole('button', { name: /^Link$/ }).click();
  await page.getByText('Move student to this family').waitFor({ timeout: 10000 });
  assert.ok(await page.getByText('35202-2222222-2').first().isVisible(), 'confirmation shows the old father ID');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.waitForFunction(() => !document.body.innerText.includes('Move student to this family'), null, { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 1500));
  const s3 = await stuRow('F3');
  assert.equal(s3.family_id, f1);
  assert.equal(s3.father_national_id, '35202-1111111-1');
  assert.equal(await page.getByRole('button', { name: /^Remove$/ }).count(), 0, 'there is no Remove button');
  ok('ui: linking moves the student and sets the father ID to the family\'s (after confirmation); no Remove button');
  await page.getByRole('button', { name: 'Done' }).click();

  // ---- UI: deleting a family with students is refused on screen --------------------------------------
  await page.getByTitle('Delete Family Record').first().click().catch(() => {});
  await page.getByText(/still has \d+ student/).first().waitFor({ timeout: 10000 });
  assert.ok(await famRow(f1));
  ok('ui: deleting a family with students shows why it cannot');

  // ---- UI: editing the family father ID updates its students ------------------------------------------
  await page.getByTitle('Edit Family Record').first().click();
  const cnicInput = page.getByPlaceholder('e.g. ID-123456');
  await cnicInput.fill('35202-5555555-5');
  await page.getByText(/Saving also changes the Father National ID on the 3 students/).waitFor({ timeout: 5000 }).catch(() => {});
  await page.getByRole('button', { name: /Save|Update/ }).last().click();
  await new Promise((r) => setTimeout(r, 2000));
  for (const reg of ['F1', 'F2', 'F3']) assert.equal((await stuRow(reg)).father_national_id, '35202-5555555-5', reg);
  assert.equal((await famRow(f1)).father_national_id, '35202-5555555-5');
  ok('ui: changing a family father ID changes it on every student in the family');

  // ---- UI: student form, father ID no family has -> choose ---------------------------------------------
  await page.reload();
  await page.waitForTimeout(1500);
  await signInIfAsked();
  await page.getByText('Students', { exact: true }).first().click();
  await page.getByPlaceholder(/Search by student name/).fill('Ali Two');
  await page.getByTitle('Edit Student').first().click();
  const fcnic = page.locator('#student-form input[required][placeholder="e.g. ID-123456"]');
  await fcnic.fill('35202-7777777-7');
  await page.getByRole('button', { name: 'Save Student Updates' }).click();
  await page.getByText('No family has this Father National ID').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: /Create a new family and move this student/ }).click();
  await new Promise((r) => setTimeout(r, 2500));
  const s2 = await stuRow('F2');
  assert.notEqual(s2.family_id, f1);
  assert.equal(s2.father_national_id, '35202-7777777-7');
  assert.equal((await famRow(s2.family_id)).father_national_id, '35202-7777777-7');
  assert.equal((await stuRow('F1')).family_id, f1, 'the old family keeps its other students');
  ok('ui: a new father ID with no family asks, and "new family" moves only this student');

  await page.getByPlaceholder(/Search by student name/).fill('Ali One').catch(() => {});
  await page.getByTitle('Edit Student').first().click();
  await page.locator('#student-form input[required][placeholder="e.g. ID-123456"]').fill('35202-8888888-8');
  await page.getByRole('button', { name: 'Save Student Updates' }).click();
  await page.getByText('No family has this Father National ID').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: /Correct the ID for the whole family/ }).click();
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal((await famRow(f1)).father_national_id, '35202-8888888-8');
  assert.equal((await stuRow('F1')).father_national_id, '35202-8888888-8');
  assert.equal((await stuRow('F3')).father_national_id, '35202-8888888-8');
  ok('ui: "correct for the whole family" changes the family and every student in it');

  console.log('\nfamilies e2e: all checks passed');
} catch (e) {
  console.error('FAILED:', e.message);
  if (process.env.E2E_SHOT) await pageRef?.screenshot({ path: process.env.E2E_SHOT }).catch(() => {});
  console.error(serverLog.slice(-1500));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await pool.end();
  server.kill('SIGTERM');
}
