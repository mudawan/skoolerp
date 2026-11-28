/**
 * Attendance against a real server/DB (API level).
 *   E2E_DATABASE_URL=postgres://user:pw@localhost:5432/skooler_e2e_att node tests/e2e/attendance.e2e.mjs
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import pg from 'pg';

const DB = process.env.E2E_DATABASE_URL;
if (!DB) { console.log('e2e skipped: set E2E_DATABASE_URL to a disposable PostgreSQL database to run it.'); process.exit(0); }
const PORT = process.env.E2E_PORT || '3928';
const BASE = `http://localhost:${PORT}`;
const USER = 'e2eadmin', PASS = 'Password1!x';
const CODE = 'E2EAT' + Math.floor(Math.random() * 9000 + 1000);
const server = spawn('npx', ['tsx', 'server.ts'], { env: { ...process.env, DATABASE_URL: DB, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));
process.on('exit', () => server.kill('SIGTERM'));
const pool = new pg.Pool({ connectionString: DB });
const ok = (n) => console.log('  ok  ' + n);
const today = new Date().toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(BASE + '/api/auth/me')).status < 500) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }
  const reg = await (await fetch(BASE + '/api/auth/register-institution', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schoolName: 'E2E Att School', schoolCode: CODE, currency: 'Rs.', adminName: 'E2E Admin', adminUsername: USER, adminEmail: 'e2e@example.com', adminPassword: PASS }) })).json();
  assert.ok(reg.success, JSON.stringify(reg));
  const I = (await pool.query(`SELECT id FROM institutions WHERE code = $1`, [CODE])).rows[0].id;
  const c1 = `${I}-c1`, c2 = `${I}-c2`;
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Class A'),($3,$2,'Class B')`, [c1, I, c2]);
  const mk = (k, cls, status) => pool.query(`INSERT INTO students (id, institution_id, name, reg_no, student_no, class_id, status, gender) VALUES ($1,$2,$3,$4,$4,$5,$6,'Male')`, [`${I}-${k}`, I, 'Student ' + k, k, cls, status]);
  await mk('s1', c1, 'Active'); await mk('s2', c1, 'Active'); await mk('s3', c1, 'Left'); await mk('s4', c2, 'Active');
  const login = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS, institutionCode: CODE }) });
  const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const H = { 'Content-Type': 'application/json', cookie, 'x-institution-id': I };
  const call = async (m, u, b) => { const r = await fetch(BASE + u, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };

  let r = await call('PUT', '/api/attendance/settings', { offDays: [] }); // keep the tests independent of the weekday they run on
  assert.equal(r.s, 200, JSON.stringify(r.j));
  r = await call('GET', '/api/attendance/classes');
  assert.equal(r.s, 200); assert.equal(r.j.find((c) => c.id === c1).activeStudents, 2); ok('classes list with Active counts');
  r = await call('GET', `/api/attendance/sheet?classId=${c1}&date=${today}`);
  assert.equal(r.j.students.length, 2); assert.equal(r.j.taken, false); ok('sheet lists only Active students of the class');

  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: [{ studentId: `${I}-s1`, status: 'Present' }, { studentId: `${I}-s2`, status: 'Absent', remark: 'Sick' }] });
  assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.counts.Absent, 1); ok('sheet saved');
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: [{ studentId: `${I}-s1`, status: 'Present' }, { studentId: `${I}-s2`, status: 'Late' }] });
  assert.equal(r.s, 200); assert.equal(r.j.updated, 2);
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM attendance_records WHERE institution_id=$1 AND date=$2`, [I, today])).rows[0].n, 2); ok('re-save updates, no duplicates');
  r = await call('GET', `/api/attendance/sheet?classId=${c1}&date=${today}`);
  assert.equal(r.j.taken, true); assert.equal(r.j.students.find((s) => s.id === `${I}-s2`).status, 'Late'); ok('reopened day loads marks');

  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: [{ studentId: `${I}-s3`, status: 'Present' }] });
  assert.equal(r.s, 409); ok('non-active student rejected');
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: [{ studentId: `${I}-s4`, status: 'Present' }] });
  assert.equal(r.s, 409); ok('student of another class rejected');
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: [{ studentId: `${I}-s1`, status: 'Sick' }] });
  assert.equal(r.s, 400); ok('invalid status rejected');
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: addDays(today, 3), marks: [{ studentId: `${I}-s1`, status: 'Present' }] });
  assert.equal(r.s, 400); ok('future date rejected');

  r = await call('POST', '/api/attendance/holidays', { date: today, name: 'Test' });
  assert.equal(r.s, 409); ok('holiday refused on a day already taken');
  const hd = addDays(today, -1);
  r = await call('POST', '/api/attendance/holidays', { date: hd, name: 'Eid' });
  assert.equal(r.s, 200);
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: hd, marks: [{ studentId: `${I}-s1`, status: 'Present' }] });
  assert.equal(r.s, 409); ok('holiday blocks marking');

  r = await call('GET', `/api/attendance/day?date=${today}`);
  assert.equal(r.j.classes.find((c) => c.id === c1).taken, true); assert.equal(r.j.classes.find((c) => c.id === c2).taken, false); ok('day overview');
  r = await call('GET', `/api/attendance/register?classId=${c1}&month=${today.slice(0, 7)}`);
  assert.equal(r.j.daysTaken.includes(today), true); ok('register');
  r = await call('GET', `/api/attendance/summary?from=${addDays(today, -30)}&to=${today}`);
  assert.equal(r.j.find((x) => x.studentId === `${I}-s2`).late, 1); ok('range summary');

  await pool.query(`UPDATE students SET status='Left' WHERE id=$1`, [`${I}-s2`]);
  r = await call('GET', `/api/attendance/register?classId=${c1}&month=${today.slice(0, 7)}`);
  assert.ok(r.j.students.some((s) => s.id === `${I}-s2`)); ok('past records kept for a student who became inactive');

  // ---- Calendar: weekly off days, special working days, holiday ranges, missed days ----
  assert.equal((await call('DELETE', `/api/attendance/holidays/${hd}`)).s, 200);
  const wd = new Date(hd + 'T00:00:00Z').getUTCDay();
  assert.equal((await call('PUT', '/api/attendance/settings', { offDays: [0, 1, 2, 3, 4, 5, 6] })).s, 400); ok('cannot close every weekday');
  r = await call('PUT', '/api/attendance/settings', { offDays: [wd] });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  r = await call('GET', `/api/attendance/sheet?classId=${c1}&date=${hd}`);
  assert.equal(r.j.closed.kind, 'weekly-off'); ok('weekly off day is reported closed');
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: hd, marks: [{ studentId: `${I}-s1`, status: 'Present' }] });
  assert.equal(r.s, 409); ok('weekly off day blocks marking');
  r = await call('POST', '/api/attendance/working-days', { date: hd, name: 'Make-up day' });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  r = await call('GET', `/api/attendance/sheet?classId=${c1}&date=${hd}`);
  assert.equal(r.j.closed, null); assert.equal(r.j.specialWorking, 'Make-up day'); ok('special working day reopens it');
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: hd, marks: [{ studentId: `${I}-s1`, status: 'Absent' }] });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal((await call('DELETE', `/api/attendance/working-days/${hd}`)).s, 409); ok('cannot remove a working day that has attendance');
  r = await call('POST', '/api/attendance/working-days', { date: addDays(hd, 1), name: 'x' });
  assert.equal(r.s, 400); ok('a normal weekday cannot be made a special working day');
  r = await call('POST', '/api/attendance/holidays', { from: addDays(today, -10), to: addDays(today, -8), name: 'Vacation', type: 'School' });
  assert.equal(r.s, 200); assert.equal(r.j.count, 3);
  r = await call('GET', `/api/attendance/calendar?from=${addDays(today, -12)}&to=${today}`);
  assert.equal(r.j.holidays.length, 3); assert.deepEqual(r.j.offDays, [wd]); ok('holiday range expands to each day');
  r = await call('GET', `/api/attendance/missed?from=${addDays(today, -5)}&to=${addDays(today, -1)}`);
  assert.ok(r.j.missed.some((m) => m.classId === c2)); assert.ok(!r.j.missed.some((m) => m.classId === c1 && m.date === hd)); ok('missed days list');
  r = await call('DELETE', `/api/attendance/holidays?from=${addDays(today, -10)}&to=${addDays(today, -8)}`);
  assert.equal(r.j.removed, 3);
  r = await call('GET', `/api/attendance/summary?from=${addDays(today, -30)}&to=${today}`);
  assert.ok(r.j.find((x) => x.studentId === `${I}-s1`).absent >= 1); ok('special working day counts in the summary');
  await call('DELETE', `/api/attendance/sheet?classId=${c1}&date=${hd}`);
  await call('DELETE', `/api/attendance/working-days/${hd}`);
  r = await call('GET', `/api/attendance/summary?from=${addDays(today, -30)}&to=${today}`);
  await pool.query(`INSERT INTO attendance_records (id, institution_id, student_id, class_id, date, status) VALUES ('x1',$1,$2,$3,$4,'Absent')`, [I, `${I}-s1`, c1, hd]);
  r = await call('GET', `/api/attendance/summary?from=${hd}&to=${hd}`);
  assert.equal(r.j.length, 0); ok('marks on a weekly off day are not counted');
  await pool.query(`DELETE FROM attendance_records WHERE id='x1'`);

  // ---- Reports ----
  r = await call('GET', `/api/attendance/register?classId=${c1}&from=${addDays(today, -2)}&to=${today}`);
  assert.equal(r.s, 200); assert.equal(r.j.from, addDays(today, -2)); ok('register for a custom date range');
  r = await call('GET', `/api/attendance/register?classId=${c1}&from=${addDays(today, -80)}&to=${today}`);
  assert.equal(r.s, 400); ok('register range is capped');
  r = await call('GET', `/api/attendance/summary?from=${addDays(today, -30)}&to=${today}&streaks=1`);
  assert.ok(r.j.every((x) => typeof x.longestStreak === 'number')); ok('streaks in the absentees summary');
  r = await call('GET', `/api/attendance/trend?from=${addDays(today, -30)}&to=${today}&by=week`);
  assert.ok(Array.isArray(r.j) && r.j.length >= 1 && r.j[0].period); ok('trend by week');
  r = await call('GET', '/api/attendance/students?q=Student');
  assert.ok(r.j.length >= 3); ok('student search');
  r = await call('GET', `/api/attendance/statement?studentId=${I}-s1&from=${addDays(today, -30)}&to=${today}`);
  assert.equal(r.j.student.regNo, 's1'); assert.ok(Array.isArray(r.j.exceptions) && r.j.totals); ok('student statement');

  // ---- Limited login (Attendance Controller) and closed months ----
  const pwd = 'Controller1!x';
  r = await call('POST', '/api/users', { username: 'ctrl1', name: 'Controller', password: pwd, role: 'Custom', permissions: ['attendance.view', 'attendance.mark', 'attendance.report'] });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const lg = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'ctrl1', password: pwd, institutionCode: CODE }) });
  const ck = lg.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const CH = { 'Content-Type': 'application/json', cookie: ck, 'x-institution-id': I };
  const as = async (m, u, b) => { const x = await fetch(BASE + u, { method: m, headers: CH, body: b ? JSON.stringify(b) : undefined }); return { s: x.status, j: await x.json().catch(() => ({})) }; };
  const mk1 = [{ studentId: `${I}-s1`, status: 'Present' }];
  assert.equal((await as('GET', `/api/attendance/sheet?classId=${c1}&date=${today}`)).s, 200); ok('controller can open a class without student permissions');
  assert.equal((await as('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: mk1 })).s, 200); ok('controller can save today');
  assert.equal((await as('POST', '/api/attendance/sheet', { classId: c1, date: addDays(today, -3), marks: mk1 })).s, 403); ok('controller cannot save older than the window');
  assert.equal((await as('POST', '/api/attendance/holidays', { date: addDays(today, 5), name: 'x' })).s, 403); ok('controller cannot set holidays');
  assert.equal((await as('PUT', '/api/attendance/settings', { offDays: [0] })).s, 403); ok('controller cannot change weekly off days');
  assert.equal((await as('DELETE', `/api/attendance/sheet?classId=${c1}&date=${today}`)).s, 403); ok('controller cannot clear a day');
  // The fee-books lock is a different lock: it must not close attendance.
  await pool.query(`INSERT INTO locked_months (institution_id, month) VALUES ($1,$2)`, [I, today.slice(0, 7)]);
  assert.equal((await as('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: mk1 })).s, 200); ok('locking the fee books does not close attendance');
  await pool.query(`DELETE FROM locked_months WHERE institution_id = $1`, [I]);
  // The attendance lock has its own table and endpoints.
  assert.equal((await as('POST', '/api/attendance/locks', { month: today.slice(0, 7) })).s, 403); ok('controller cannot lock a month');
  r = await call('POST', '/api/attendance/locks', { month: today.slice(0, 7) });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal((await call('POST', '/api/attendance/locks', { month: '2026-13' })).s, 400); ok('invalid month refused');
  r = await call('GET', '/api/attendance/locks');
  assert.equal(r.j.length, 1); assert.equal(r.j[0].month, today.slice(0, 7)); ok('attendance lock listed');
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM locked_months WHERE institution_id=$1`, [I])).rows[0].n, 0); ok('fee-books lock untouched by the attendance lock');
  r = await as('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: mk1 });
  assert.equal(r.s, 403); assert.match(r.j.error, /closed/); ok('locked attendance month blocks the controller');
  r = await as('GET', `/api/attendance/sheet?classId=${c1}&date=${today}`);
  assert.equal(r.j.monthLocked, true);
  assert.equal((await call('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: mk1 })).s, 200); ok('admin (manage) can still change a locked month');
  assert.equal((await as('DELETE', `/api/attendance/locks/${today.slice(0, 7)}`)).s, 403);
  assert.equal((await call('DELETE', `/api/attendance/locks/${today.slice(0, 7)}`)).j.removed, 1);
  assert.equal((await as('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: mk1 })).s, 200); ok('unlocking reopens the month');

  // ---- Attendance start date: school and student ----
  const tomorrow = addDays(today, 1);
  assert.equal((await call('PUT', '/api/attendance/settings', { startDate: 'not-a-date' })).s, 400);
  assert.equal((await as('PUT', '/api/attendance/settings', { startDate: today })).s, 403); ok('controller cannot set the start date');
  r = await call('PUT', '/api/attendance/settings', { startDate: today });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  r = await call('GET', `/api/attendance/sheet?classId=${c1}&date=${addDays(today, -1)}`);
  assert.equal(r.j.beforeStart, true); assert.equal(r.j.startDate, today); assert.ok(r.j.students.every((x) => x.notStarted)); ok('dates before the school start are not markable');
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: addDays(today, -1), marks: mk1 });
  assert.equal(r.s, 409); assert.match(r.j.error, /starts on/); ok('saving before the school start is refused');
  r = await call('PUT', '/api/attendance/settings', { startDate: tomorrow });
  assert.equal(r.s, 409); assert.match(r.j.error, /already taken/); ok('start date cannot move past days already taken');
  // A student who joins later: own date, else the admission date.
  await pool.query(`UPDATE students SET attendance_start_date = $2 WHERE id = $1`, [`${I}-s1`, tomorrow]);
  r = await call('GET', `/api/attendance/sheet?classId=${c1}&date=${today}`);
  const s1 = r.j.students.find((x) => x.id === `${I}-s1`);
  assert.equal(s1.notStarted, true); assert.equal(s1.startFrom, tomorrow); ok('a student with a later own start date is not started');
  r = await call('POST', '/api/attendance/sheet', { classId: c1, date: today, marks: [{ studentId: `${I}-s1`, status: 'Present' }] });
  assert.equal(r.s, 409); assert.match(r.j.error, /had not started/); ok('marking a not-started student is refused');
  await pool.query(`UPDATE students SET attendance_start_date = NULL, admission_date = $2 WHERE id = $1`, [`${I}-s1`, tomorrow]);
  r = await call('GET', `/api/attendance/sheet?classId=${c1}&date=${today}`);
  assert.equal(r.j.students.find((x) => x.id === `${I}-s1`).startFrom, tomorrow); ok('admission date applies when no own start date is set');
  await pool.query(`UPDATE students SET admission_date = '12/05/2020' WHERE id = $1`, [`${I}-s1`]);
  r = await call('GET', `/api/attendance/sheet?classId=${c1}&date=${today}`);
  assert.equal(r.j.students.find((x) => x.id === `${I}-s1`).startFrom, today); ok('an old or non-ISO admission date does not push the start later than the school start');
  // Reports ignore anything before the student's start.
  await pool.query(`UPDATE students SET attendance_start_date = $2 WHERE id = $1`, [`${I}-s1`, tomorrow]);
  await pool.query(`INSERT INTO attendance_records (id, institution_id, student_id, class_id, date, status) VALUES ('x2',$1,$2,$3,$4,'Absent') ON CONFLICT DO NOTHING`, [I, `${I}-s1`, c1, today]);
  r = await call('GET', `/api/attendance/summary?from=${today}&to=${today}&studentId=${I}-s1`);
  assert.equal(r.j.length, 0); ok('range summary skips days before the student start');
  r = await call('GET', `/api/attendance/statement?studentId=${I}-s1&from=${today}&to=${today}`);
  assert.equal(r.j.totals.absent, 0); assert.equal(r.j.countedFrom, tomorrow); ok('statement counts from the student start');
  r = await call('GET', `/api/attendance/register?classId=${c1}&month=${today.slice(0, 7)}`);
  assert.equal(r.j.startDate, today); assert.equal(r.j.students.find((x) => x.id === `${I}-s1`).startFrom, tomorrow); ok('register carries each student start');
  await pool.query(`DELETE FROM attendance_records WHERE id='x2'`);
  await pool.query(`UPDATE students SET attendance_start_date = NULL, admission_date = NULL WHERE id = $1`, [`${I}-s1`]);
  r = await call('PUT', '/api/attendance/settings', { startDate: null });
  assert.equal(r.s, 200); assert.equal(r.j.startDate, null);
  r = await call('GET', `/api/attendance/calendar?from=${today}&to=${today}`);
  assert.equal(r.j.startDate, null); ok('start date can be cleared');

  r = await call('DELETE', `/api/attendance/sheet?classId=${c1}&date=${today}`);
  assert.equal(r.s, 200); ok('clear day');
  const audit = (await pool.query(`SELECT COUNT(*)::int n FROM audit_logs WHERE institution_id=$1 AND action_type='attendance_saved'`, [I])).rows[0].n;
  assert.ok(audit >= 5); ok('audit entry per save');
  console.log('PASS');
} catch (e) { console.error('FAIL', e.message); console.error(log.slice(-1500)); process.exitCode = 1; }
finally { server.kill('SIGTERM'); await pool.end(); }
