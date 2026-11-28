/**
 * Write-off + reversal against a real server/DB (API level).
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_wo node tests/e2e/write-off.e2e.mjs
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }
const PORT = process.env.E2E_PORT || '3927';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin', PASS = 'Password1!x';
const CODE = 'E2EWO' + Math.floor(Math.random() * 9000 + 1000);
const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, DATABASE_URL: DB, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));
process.on('exit', () => server.kill('SIGTERM'));
const pool = new pg.Pool({ connectionString: DB });
const ok = (n) => console.log('  ok  ' + n);
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(BASE + '/api/auth/me')).status < 500) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }
  const reg = await (await fetch(BASE + '/api/auth/register-institution', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schoolName: 'E2E WO School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }) })).json();
  assert.ok(reg.success, JSON.stringify(reg));
  const I = (await pool.query(`SELECT id FROM institutions WHERE code = $1`, [CODE])).rows[0].id;
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Class K')`, [`${I}-c`, I]);
  const sid = `${I}-s1`;
  await pool.query(`INSERT INTO families (id, institution_id, family_no, head_name, father_national_id) VALUES ($1,$2,'FAM-1','F','35202-1-1')`, [`${I}-f`, I]);
  await pool.query(`INSERT INTO students (id, institution_id, name, reg_no, student_no, class_id, status, gender, father_name, father_national_id, family_id) VALUES ($1,$2,'Left Student','WO1','WO1',$3,'Left','Male','F','35202-1-1',$4)`, [sid, I, `${I}-c`, `${I}-f`]);
  const mkV = async (k, month, net, paid, status, carry) => {
    const vid = `${I}-v-${k}`;
    await pool.query(`INSERT INTO vouchers (id, institution_id, voucher_no, student_id, month, class_id, issue_date, due_date, gross_total, net_due, amount_paid, status, carry_forward_month) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11,$12)`, [vid, I, 'V-' + k, sid, month, `${I}-c`, month + '-01', month + '-10', net, paid, status, carry]);
    await pool.query(`INSERT INTO voucher_particulars (id, voucher_id, kind, label, amount, sort_order) VALUES ($1,$2,'Tuition','Tuition',$3,0)`, [vid + '-p', vid, net]);
    return vid;
  };
  const aug = await mkV('aug', '2026-08', 3000, 0, 'Carried', '2026-09');
  const oct = await mkV('oct', '2026-10', 2000, 500, 'Partial', null);
  const login = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS, institutionCode: CODE }) });
  const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const H = { 'Content-Type': 'application/json', cookie, 'x-institution-id': I };
  const post = async (u, b) => { const r = await fetch(BASE + u, { method: 'POST', headers: H, body: JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };

  let r = await post(`/api/students/${sid}/write-off`, { expectedAmount: 9999, reason: 'x test', month: '2026-11', date: '2026-11-19' });
  assert.equal(r.s, 409, JSON.stringify(r.j)); ok('stale amount rejected (409)');
  r = await post(`/api/students/${sid}/write-off`, { expectedAmount: 4500, reason: '', month: '2026-11', date: '2026-11-19' });
  assert.ok(r.s >= 400); ok('empty reason rejected');
  r = await post(`/api/students/${sid}/write-off`, { expectedAmount: 4500, reason: 'Family relocated', month: '2026-11', date: '2026-11-19' });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.match(r.j.writeOff.writeOffNo, /^WO/); ok('write-off accepted, WO number ' + r.j.writeOff.writeOffNo);
  const st = async () => (await pool.query(`SELECT id,status,carry_forward_month,write_off_id FROM vouchers WHERE student_id=$1 ORDER BY month`, [sid])).rows;
  let rows = await st();
  assert.ok(rows.every((x) => x.status === 'Carried' && x.write_off_id)); ok('vouchers closed and tagged');
  assert.equal(rows[0].carry_forward_month, '2026-09');
  assert.equal((await pool.query(`SELECT status FROM students WHERE id=$1`, [sid])).rows[0].status, 'Left'); ok('student status untouched');
  r = await post(`/api/students/${sid}/write-off`, { expectedAmount: 4500, reason: 'again', month: '2026-11', date: '2026-11-19' });
  assert.equal(r.s, 409, JSON.stringify(r.j)); ok('second write-off refused (nothing owed)');
  const list = await (await fetch(BASE + '/api/write-offs', { headers: H })).json();
  assert.equal(list.length, 1); ok('register lists it');
  const rev = await post(`/api/write-offs/${list[0].id}/reverse`, { reason: 'Parent paid after all' });
  assert.equal(rev.s, 200, JSON.stringify(rev.j));
  rows = await st();
  assert.equal(rows[0].status, 'Carried'); assert.equal(rows[0].carry_forward_month, '2026-09'); assert.equal(rows[0].write_off_id, null);
  assert.equal(rows[1].status, 'Partial'); assert.equal(rows[1].carry_forward_month, null); ok('reversal restored exact earlier state');
  assert.equal((await post(`/api/write-offs/${list[0].id}/reverse`, { reason: 'twice' })).s, 409); ok('double reversal refused');
  console.log('PASS');
} catch (e) { console.error('FAIL', e.message); console.error(log.slice(-1500)); process.exitCode = 1; }
finally { server.kill('SIGTERM'); await pool.end(); }
