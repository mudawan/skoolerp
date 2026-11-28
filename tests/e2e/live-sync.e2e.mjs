/**
 * End-to-end check of live change announcements (second tab hears setup saves) through the real HTTP endpoints (real server, real PostgreSQL).
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_bk node tests/e2e/live-sync.e2e.mjs
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }

const PORT = process.env.E2E_PORT || '3921';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin';
const PASS = 'Password1!x';
const CODE = 'E2ELS' + Math.floor(Math.random() * 9000 + 1000);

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
    body: JSON.stringify({ schoolName: 'E2E Sync School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }),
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

  // A second tab (another computer) listens on the live channel for this school.
  const events = [];
  const ac = new AbortController();
  const sse = await fetch(`${BASE}/api/events?clientId=tabB&institutionId=${I}`, { headers: { cookie, 'x-institution-id': I }, signal: ac.signal });
  assert.equal(sse.status, 200);
  (async () => {
    const dec = new TextDecoder(); let buf = '';
    try { for await (const chunk of sse.body) { buf += dec.decode(chunk); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const m = buf.slice(0, i); buf = buf.slice(i + 2); if (m.startsWith('data: ')) events.push(JSON.parse(m.slice(6))); } } } catch { /* closed */ }
  })();
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (events.some(pred)) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  await waitFor((e) => e.type === 'handshake');

  // Saving a fee template (tab A, client id 'e2e') is announced to tab B.
  const before = events.length;
  const tpl = await call('POST', '/api/fee-templates/batch', { upserts: [{ id: `${I}-t1`, kind: 'Tuition', label: 'Tuition', defaultAmount: 1000, sortOrder: 1 }] });
  assert.ok(tpl.json.success, JSON.stringify(tpl.json));
  assert.ok(await waitFor((e) => e.type === 'db_mutation' && e.originClientId === 'e2e' && events.indexOf(e) >= before), 'template save announced');
  ok('fee template save is announced to other tabs, tagged with the saving tab');

  // A class save is announced too, once.
  const b2 = events.length;
  const cls = await call('POST', '/api/classes/batch', { upserts: [{ id: `${I}-c9`, name: 'Class Nine' }] });
  assert.ok(cls.json.success, JSON.stringify(cls.json));
  assert.ok(await waitFor((e) => e.type === 'db_mutation' && events.indexOf(e) >= b2));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(events.slice(b2).filter((e) => e.type === 'db_mutation').length, 1, 'announced exactly once');
  ok('class save announced exactly once');

  // A failed save is not announced.
  const b3 = events.length;
  const bad = await call('POST', '/api/classes/batch', { upserts: [5] });
  assert.ok(bad.status >= 400);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(events.length, b3, 'failed save not announced');
  ok('a rejected save is not announced');

  // Voucher actions that already announce themselves are not doubled (revision-based dedupe).
  ac.abort();
  console.log('live sync e2e passed');
} catch (err) {
  console.error('FAILED:', err?.message || err);
  console.error(serverLog.split('\n').slice(-15).join('\n'));
  process.exitCode = 1;
} finally {
  await pool.end().catch(() => undefined);
  server.kill('SIGTERM');
}
