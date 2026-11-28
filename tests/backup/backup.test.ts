// Backup / restore against a REAL PostgreSQL. Run with:
//   TEST_DATABASE_URL=postgres://user:pw@host:5432/db node --import tsx --test tests/backup/backup.test.ts
// Skipped when TEST_DATABASE_URL is not set. Use a throwaway database: the test creates and deletes its own institutions.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const URL = process.env.TEST_DATABASE_URL;
const skip = !URL;
if (URL) process.env.DATABASE_URL = URL;

let dbService: any, schema: any, backup: any;
let pool: any;
const I = 'inst-bk-test-1';
const OTHER = 'inst-bk-test-2';
const FILE = Buffer.from([0, 1, 2, 250, 251, 252, 255, 0, 77]);

const dump = async (inst: string) => (await backup.exportBackup(pool, inst)).tables;

before(async () => {
  if (skip) return;
  ({ dbService } = await import('../../server/db'));
  schema = await import('../../server/bank-statements/schema');
  backup = await import('../../server/backup');
  await dbService.init();
  await dbService.withTx((c: any) => schema.ensureBankStatementSchema(c));
  pool = (dbService as any).pgPool;
  for (const i of [I, OTHER]) {
    await dbService.deleteInstitution(i); // also clears tables that have no foreign key to institutions
    await pool.query(`INSERT INTO institutions (id, name, code, settings) VALUES ($1,$2,$3,$4)`, [i, `Test ${i}`, i.slice(-8), JSON.stringify({ voucherTitle: 'Original' })]);
  }
  // A little of everything the school owns, including the tables a hand-written list tends to forget.
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Class 5')`, [`${I}-c`, I]);
  await pool.query(`INSERT INTO families (id, institution_id, family_no, head_name, father_national_id) VALUES ($1,$2,'FAM-1','Head One','35202-1')`, [`${I}-f`, I]);
  await pool.query(
    `INSERT INTO students (id, institution_id, name, reg_no, father_name, father_national_id, class_id, family_id, status) VALUES ($1,$2,'Ali','R1','Khan','35202-1',$3,$4,'Active')`,
    [`${I}-s`, I, `${I}-c`, `${I}-f`]
  );
  await pool.query(`INSERT INTO vouchers (id, institution_id, voucher_no, student_id, month, net_due, amount_paid, status) VALUES ($1,$2,'FE-1',$3,'2026-09',5000,1000,'Partial')`, [`${I}-v`, I, `${I}-s`]);
  await pool.query(`INSERT INTO voucher_particulars (id, voucher_id, kind, label, amount, sort_order) VALUES ($1,$2,'Tuition','Tuition Fee',5000,0)`, [`${I}-p`, `${I}-v`]);
  await pool.query(`INSERT INTO collections (id, institution_id, collection_no, date, total_amount, transaction_count, source, created_at) VALUES ($1,$2,'COL2026-1','2026-11-02',1000,1,'bank','2026-11-02T07:08:09.123456Z')`, [`${I}-col`, I]);
  await pool.query(
    `INSERT INTO transactions (id, institution_id, txn_no, collection_id, voucher_id, student_id, month, amount, payment_mode, date, created_at)
     VALUES ($1,$2,'TXN1',$3,$4,$5,'2026-09',1000,'SchoolCashier','2026-11-02','2026-11-02T07:08:09.654321Z')`,
    [`${I}-t`, I, `${I}-col`, `${I}-v`, `${I}-s`]
  );
  await pool.query(`INSERT INTO bank_statement_files (id, institution_id, file_hash, filename, size_bytes, content) VALUES ($1,$2,$3,'st.xlsx',$4,$5)`, [`${I}-bf`, I, 'a'.repeat(64), FILE.length, FILE]);
  await pool.query(`INSERT INTO bank_statement_uploads (id, institution_id, file_hash, filename, fee_month, parse_status, file_id) VALUES ($1,$2,$3,'st.xlsx','2026-11','parsed',$4)`, [`${I}-bu`, I, 'a'.repeat(64), `${I}-bf`]);
  await pool.query(`INSERT INTO bank_statement_transactions (id, institution_id, upload_id, txn_date, amount, fingerprint, status) VALUES ($1,$2,$3,'2026-11-03',1000,$4,'deposit')`, [`${I}-bt`, I, `${I}-bu`, 'b'.repeat(64)]);
  await pool.query(`INSERT INTO bank_statement_deposit_links (institution_id, bank_txn_id, payment_txn_id, linked_by) VALUES ($1,$2,$3,'u1')`, [I, `${I}-bt`, `${I}-t`]);
  await pool.query(`INSERT INTO bank_statement_events (institution_id, action) VALUES ($1,'upload')`, [I]);
  await pool.query(`INSERT INTO users (id, institution_id, username, password_hash, full_name, role) VALUES ($1,$2,'admin1','hash-1','Admin One','admin')`, [`${I}-u`, I]);
  await pool.query(`INSERT INTO system_sequences (institution_id, prefix, year, last_value) VALUES ($1,'COL','2026',41)`, [I]);
  await pool.query(`INSERT INTO audit_logs (id, institution_id, action_type) VALUES ($1,$2,'test')`, [`${I}-a`, I]);
  await pool.query(`INSERT INTO locked_months (institution_id, month) VALUES ($1,'2026-08')`, [I]);
  // Daily attendance and write-offs must travel in the backup too.
  await pool.query(`INSERT INTO attendance_records (id, institution_id, student_id, class_id, date, status, remark, marked_by_name) VALUES ($1,$2,$3,$4,'2026-11-02','Absent','Sick','Teacher')`, [`${I}-ar`, I, `${I}-s`, `${I}-c`]);
  await pool.query(`INSERT INTO attendance_days (institution_id, class_id, date, taken_by_name) VALUES ($1,$2,'2026-11-02','Teacher')`, [I, `${I}-c`]);
  await pool.query(`INSERT INTO attendance_holidays (institution_id, date, name, type) VALUES ($1,'2026-11-09','Holiday','Public')`, [I]);
  await pool.query(`INSERT INTO attendance_working_days (institution_id, date, name) VALUES ($1,'2026-11-14','Make-up day')`, [I]);
  await pool.query(`INSERT INTO attendance_settings (institution_id, off_days) VALUES ($1,'[0,6]'::jsonb)`, [I]);
  await pool.query(`INSERT INTO voucher_write_offs (id, institution_id, write_off_no, student_id, month, date, amount, reason) VALUES ($1,$2,'WO2026-1',$3,'2026-11','2026-11-20',4000,'Left school')`, [`${I}-wo`, I, `${I}-s`]);
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Other class')`, [`${OTHER}-c`, OTHER]);
});

after(async () => {
  if (skip) return;
  for (const i of [I, OTHER]) await dbService.deleteInstitution(i);
  await pool.end();
});

test('completeness: every table in the database is backed up or knowingly excluded', { skip }, async () => {
  const plan = await backup.planBackup(pool);
  assert.deepEqual(plan.unclassified, [], `Add these tables to the backup or to EXCLUDED_TABLES in server/backup.ts: ${plan.unclassified.join(', ')}`);
  for (const t of ['students', 'vouchers', 'voucher_particulars', 'collections', 'transactions', 'users', 'system_sequences', 'audit_logs',
    'bank_statement_files', 'bank_statement_uploads', 'bank_statement_transactions', 'bank_statement_deposit_links', 'bank_statement_events', 'bank_statement_fragments']) {
    assert.ok(plan.tables.includes(t), `${t} is in the backup`);
  }
  assert.ok(!plan.tables.includes('user_sessions'), 'sign-in sessions are not backed up');
  // Parents come before the tables that point at them.
  const at = (t: string) => plan.tables.indexOf(t);
  assert.ok(at('families') < at('students') && at('students') < at('vouchers') && at('vouchers') < at('voucher_particulars'));
  assert.ok(at('bank_statement_files') < at('bank_statement_uploads') && at('bank_statement_uploads') < at('bank_statement_transactions'));
});

test('export contains this school only, with every column', { skip }, async () => {
  const b = await backup.exportBackup(pool, I);
  assert.equal(b.format, 'skooler-backup');
  assert.equal(b.counts.students, 1);
  assert.equal(b.counts.bank_statement_files, 1);
  assert.equal(b.counts.voucher_particulars, 1);
  assert.equal(b.counts.bank_statement_deposit_links, 1);
  assert.equal(b.counts.users, 1);
  assert.equal(b.counts.system_sequences, 1);
  assert.equal(b.tables.classes.length, 1, 'the other school\'s class is not included');
  assert.equal(b.tables.users[0].password_hash, 'hash-1');
  assert.equal(b.tables.collections[0].source, 'bank');
  assert.deepEqual(b.notBackedUp, []);
});

test('export, damage, restore gives back identical data, and leaves other schools alone', { skip }, async () => {
  const before = await dump(I);
  const otherBefore = await dump(OTHER);
  const saved = JSON.parse(JSON.stringify(await backup.exportBackup(pool, I))); // as it travels in a file

  // Damage: change, delete and add rows in several tables.
  await pool.query(`UPDATE students SET name = 'Changed', version = version + 5 WHERE institution_id = $1`, [I]);
  await pool.query(`DELETE FROM bank_statement_deposit_links WHERE institution_id = $1`, [I]);
  await pool.query(`DELETE FROM transactions WHERE institution_id = $1`, [I]);
  await pool.query(`DELETE FROM attendance_records WHERE institution_id = $1`, [I]);
  await pool.query(`DELETE FROM voucher_write_offs WHERE institution_id = $1`, [I]);
  await pool.query(`UPDATE system_sequences SET last_value = 999 WHERE institution_id = $1`, [I]);
  await pool.query(`UPDATE institutions SET settings = $2 WHERE id = $1`, [I, JSON.stringify({ voucherTitle: 'Damaged' })]);
  await pool.query(`INSERT INTO classes (id, institution_id, name) VALUES ($1,$2,'Junk')`, [`${I}-junk`, I]);

  const out = await dbService.restoreInstitutionBackup(I, saved);
  assert.equal(out.success, true, out.error);
  assert.equal(out.restored.bank_statement_files, 1);
  assert.equal(out.restored.attendance_records, 1);
  assert.equal(out.restored.attendance_days, 1);
  assert.equal(out.restored.attendance_holidays, 1);
  assert.equal(out.restored.attendance_working_days, 1);
  assert.equal(out.restored.attendance_settings, 1);
  assert.equal(out.restored.voucher_write_offs, 1);

  assert.deepEqual(await dump(I), before, 'every table is exactly as it was');
  assert.deepEqual(await dump(OTHER), otherBefore, 'the other school is untouched');
  const file = (await pool.query(`SELECT content FROM bank_statement_files WHERE id = $1`, [`${I}-bf`])).rows[0].content;
  assert.ok(Buffer.compare(file, FILE) === 0, 'the stored statement file is byte-for-byte the same');
  const txn = (await pool.query(`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') AS c FROM transactions WHERE id = $1`, [`${I}-t`])).rows[0].c;
  assert.equal(txn, '2026-11-02T07:08:09.654321', 'timestamps are not reset to the restore time');
  const inst = (await pool.query(`SELECT settings FROM institutions WHERE id = $1`, [I])).rows[0].settings;
  assert.equal(inst.voucherTitle, 'Original', 'school settings are restored too');
});

test('a backup that cannot be restored changes nothing', { skip }, async () => {
  const before = await dump(I);
  const bad = JSON.parse(JSON.stringify(await backup.exportBackup(pool, I)));
  bad.tables.vouchers[0].student_id = 'no-such-student'; // breaks a foreign key part-way through the restore
  const out = await dbService.restoreInstitutionBackup(I, bad);
  assert.equal(out.success, false);
  assert.match(out.error, /Nothing was changed/);
  assert.deepEqual(await dump(I), before, 'the school\'s data is exactly as it was');
});

test('users: ones the backup has are kept in place, others are removed', { skip }, async () => {
  const saved = JSON.parse(JSON.stringify(await backup.exportBackup(pool, I)));
  await pool.query(`INSERT INTO users (id, institution_id, username, password_hash, full_name, role) VALUES ($1,$2,'extra','h','Extra','operator')`, [`${I}-u2`, I]);
  await pool.query(`INSERT INTO user_sessions (session_token, user_id, institution_id, expires_at) VALUES ('t1',$1,$2,NOW() + interval '1 day')`, [`${I}-u`, I]);
  const out = await dbService.restoreInstitutionBackup(I, saved);
  assert.equal(out.success, true, out.error);
  const users = (await pool.query(`SELECT id FROM users WHERE institution_id = $1 ORDER BY id`, [I])).rows.map((r: any) => r.id);
  assert.deepEqual(users, [`${I}-u`]);
  const sessions = (await pool.query(`SELECT 1 FROM user_sessions WHERE session_token = 't1'`)).rowCount;
  assert.equal(sessions, 1, 'the signed-in user stays signed in');
});
