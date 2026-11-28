/**
 * End-to-end check of backup and restore through the real HTTP endpoints (real server, real PostgreSQL).
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_bk node tests/e2e/backup.e2e.mjs
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }

const PORT = process.env.E2E_PORT || '3919';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin';
const PASS = 'Password1!x';
const CODE = 'E2EBK' + Math.floor(Math.random() * 9000 + 1000);

const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, DATABASE_URL: DB, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
process.on('exit', () => server.kill('SIGTERM'));
const pool = new pg.Pool({ connectionString: DB });
const ok = (n) => console.log('  ok  ' + n);

try {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/api/auth/me')).status < 500) break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  const reg = await (await fetch(BASE + '/api/auth/register-institution', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schoolName: 'E2E Backup School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }),
  })).json();
  assert.ok(reg.success, JSON.stringify(reg));
  const I = (await pool.query(`SELECT id FROM institutions WHERE code = $1`, [CODE])).rows[0].id;
  const login = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS, institutionCode: CODE }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const H = { 'Content-Type': 'application/json', cookie, 'x-institution-id': I, Origin: BASE, 'x-client-id': 'e2e' };
  const call = async (method, url, body) => {
    const r = await fetch(BASE + url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };

  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Class B')`, [`${I}-c`, I]);
  const st = await call('POST', '/api/students/batch', { upserts: [{ name: 'Backup Kid', regNo: 'B1', studentNo: 'B1', classId: `${I}-c`, status: 'Active', gender: 'Male', fatherName: 'Dad', fatherNationalId: '35202-9999999-9', fatherPhone: '0300', monthlyDiscount: 0 }] });
  assert.ok(st.json.success, JSON.stringify(st.json));
  const csv = ['Date,Narration,Chq/Ref No,Debit,Credit,Balance', '01/11/2026,CASH DEPOSIT,FT1,,"4,000.00","10.00"'].join('\n');
  const up = await call('POST', '/api/bank-statements/uploads', { filename: 'bk.csv', mimeType: 'text/csv', contentBase64: Buffer.from(csv).toString('base64'), feeMonth: '2026-11' });
  assert.ok(up.json.success, JSON.stringify(up.json));

  // ---- export ----------------------------------------------------------------------------------------
  const exp = await fetch(BASE + '/api/backup/export', { headers: H });
  assert.equal(exp.status, 200);
  const backup = await exp.json();
  assert.equal(backup.format, 'skooler-backup');
  for (const t of ['students', 'families', 'users', 'bank_statement_files', 'bank_statement_uploads', 'bank_statement_transactions', 'system_sequences']) {
    assert.ok(backup.counts[t] >= 1, `${t} is in the backup (${backup.counts[t]})`);
  }
  assert.deepEqual(backup.notBackedUp, []);
  ok('export: includes bank statements, users, numbering counters and families');

  // ---- damage, then restore --------------------------------------------------------------------------
  await pool.query(`UPDATE students SET name = 'Damaged' WHERE institution_id = $1`, [I]);
  await pool.query(`DELETE FROM bank_statement_transactions WHERE institution_id = $1`, [I]);
  await pool.query(`UPDATE system_sequences SET last_value = 5000 WHERE institution_id = $1`, [I]);
  const rest = await call('POST', '/api/backup/restore', backup);
  assert.equal(rest.status, 200);
  assert.ok(rest.json.success, JSON.stringify(rest.json));
  assert.equal((await pool.query(`SELECT name FROM students WHERE institution_id = $1`, [I])).rows[0].name, 'Backup Kid');
  assert.equal((await pool.query(`SELECT count(*)::int n FROM bank_statement_transactions WHERE institution_id = $1`, [I])).rows[0].n, backup.counts.bank_statement_transactions);
  assert.ok((await pool.query(`SELECT max(last_value)::int m FROM system_sequences WHERE institution_id = $1`, [I])).rows[0].m < 5000, 'numbering counters are restored');
  ok('restore: students, bank statement entries and counters are back');

  const me = await fetch(BASE + '/api/auth/me', { headers: H });
  assert.equal(me.status, 200);
  ok('restore: the operator who restored is still signed in');

  const audit = (await pool.query(`SELECT action_title FROM audit_logs WHERE institution_id = $1 AND action_type = 'system_restore'`, [I])).rows;
  assert.equal(audit.length, 1);
  ok('restore: the restore is recorded in the audit log');

  // ---- a large body is accepted (the general 50 MB limit does not apply to restore) ------------------
  const big = JSON.parse(JSON.stringify(backup));
  big.tables.bank_statement_files[0].content = '\\x' + 'ab'.repeat(30 * 1024 * 1024); // ~60 MB of text
  big.tables.bank_statement_files[0].size_bytes = 30 * 1024 * 1024;
  const bigRes = await call('POST', '/api/backup/restore', big);
  assert.equal(bigRes.status, 200);
  assert.ok(bigRes.json.success, JSON.stringify(bigRes.json).slice(0, 300));
  ok('restore: a backup larger than 50 MB is accepted');

  console.log('\nbackup e2e: all checks passed');
} catch (e) {
  console.error('FAILED:', e.message);
  console.error(serverLog.slice(-1500));
  process.exitCode = 1;
} finally {
  await pool.end();
  server.kill('SIGTERM');
}
