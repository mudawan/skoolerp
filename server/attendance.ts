import { randomUUID } from 'node:crypto';
import {
  ATTENDANCE_MARK_WINDOW_DAYS,
  checkAttendanceDate,
  isAttendanceStatus,
  isValidIsoDate,
  makeCalendar,
  weekdayOf,
  datesBetween,
  DEFAULT_OFF_DAYS,
  absenceStreaks,
  monthDays,
  attendancePercent,
  weekStart,
  HOLIDAY_TYPES,
  WEEKDAY_NAMES,
  type AttendanceStatus,
  type DayCalendar,
  type HolidayType,
  effectiveStart,
} from '../src/utils/attendance';

type DbLike = {
  attendanceQuery: (sql: string, params: any[]) => Promise<any[]>;
  attendanceTransaction: <T>(fn: (client: any) => Promise<T>) => Promise<T>;
};

export interface Operator {
  id?: string;
  name?: string;
  canEditPast: boolean;
  /** attendance.manage: may change a day of a month that has been closed. */
  canManage?: boolean;
}

function httpError(message: string, httpStatus: number) {
  const err: any = new Error(message);
  err.httpStatus = httpStatus;
  return err;
}

export const utcToday = () => new Date().toISOString().slice(0, 10);

type Q = (sql: string, params: any[]) => Promise<any[]>;
const dbQ = (db: DbLike): Q => (sql, params) => db.attendanceQuery(sql, params);
const clientQ = (client: any): Q => async (sql, params) => (await client.query(sql, params)).rows;

export interface LoadedCalendar {
  /** The day the school starts counting attendance in the app (null: no limit). */
  startDate: string | null;
  offDays: number[];
  holidays: { date: string; name: string; type: string }[];
  workingDays: { date: string; name: string }[];
  cal: DayCalendar;
}

/** Weekly off days, holidays and special working days that touch from..to. */
export async function loadCalendar(q: Q, institutionId: string, from: string, to: string): Promise<LoadedCalendar> {
  const st = await q(`SELECT off_days, start_date FROM attendance_settings WHERE institution_id = $1`, [institutionId]);
  let offDays: number[] = DEFAULT_OFF_DAYS;
  const startDate: string | null = st.length && st[0].start_date ? String(st[0].start_date) : null;
  if (st.length) {
    const raw = st[0].off_days;
    offDays = (Array.isArray(raw) ? raw : JSON.parse(raw || '[]')).map(Number);
  }
  const holidays = (await q(
    `SELECT date, name, type FROM attendance_holidays WHERE institution_id = $1 AND date >= $2 AND date <= $3 ORDER BY date`,
    [institutionId, from, to]
  )).map((h) => ({ date: h.date, name: h.name, type: h.type }));
  const workingDays = (await q(
    `SELECT date, name FROM attendance_working_days WHERE institution_id = $1 AND date >= $2 AND date <= $3 ORDER BY date`,
    [institutionId, from, to]
  )).map((w) => ({ date: w.date, name: w.name }));
  return { startDate, offDays, holidays, workingDays, cal: makeCalendar({ offDays, holidays: holidays.map((h) => h.date), workingDays: workingDays.map((w) => w.date) }) };
}

/** Why a date is closed, or null when the school is open. */
export function closedInfo(c: LoadedCalendar, date: string): { kind: 'holiday' | 'weekly-off'; name: string } | null {
  const k = c.cal.kind(date);
  if (k === 'holiday') return { kind: 'holiday', name: c.holidays.find((h) => h.date === date)?.name || 'Holiday' };
  if (k === 'weekly-off') return { kind: 'weekly-off', name: `Weekly off (${WEEKDAY_NAMES[weekdayOf(date)]})` };
  return null;
}
/**
 * SQL for the first day a student's attendance counts (alias = the students table alias, startParam = the $n holding
 * the school's start date). Empty string means no limit. Must stay in step with effectiveStart() in src/utils/attendance.ts.
 */
const studentStartSql = (alias: string, startParam: number) =>
  `GREATEST(COALESCE($${startParam}::text, ''), COALESCE(NULLIF(${alias}.attendance_start_date, ''), CASE WHEN ${alias}.admission_date ~ '^\\d{4}-\\d{2}-\\d{2}' THEN LEFT(${alias}.admission_date, 10) END, ''))`;

const monthIsLocked = async (q: Q, institutionId: string, month: string) =>
  (await q(`SELECT 1 FROM attendance_locked_months WHERE institution_id = $1 AND month = $2`, [institutionId, month])).length > 0;

/** Active classes with their number of Active students, for the class picker. */
export async function listAttendanceClasses(db: DbLike, institutionId: string) {
  const rows = await db.attendanceQuery(
    `SELECT c.id, c.name, c.sort_order,
            (SELECT COUNT(*) FROM students s WHERE s.institution_id = c.institution_id AND s.class_id = c.id AND s.status = 'Active')::int AS active_students
       FROM classes c
      WHERE c.institution_id = $1 AND COALESCE(c.active, TRUE) = TRUE
      ORDER BY c.sort_order, c.name`,
    [institutionId]
  );
  return rows.map((r) => ({ id: r.id, name: r.name, activeStudents: r.active_students }));
}

/** The roster of a class for a date, with whatever has already been saved. */
export async function getAttendanceSheet(db: DbLike, institutionId: string, classId: string, date: string) {
  if (!isValidIsoDate(date)) throw httpError('Invalid date.', 400);
  const cls = await db.attendanceQuery(`SELECT id, name FROM classes WHERE institution_id = $1 AND id = $2`, [institutionId, classId]);
  if (!cls.length) throw httpError('Class not found.', 404);
  const students = await db.attendanceQuery(
    `SELECT id, reg_no, student_no, name, father_name, admission_date, attendance_start_date FROM students
      WHERE institution_id = $1 AND class_id = $2 AND status = 'Active'
      ORDER BY reg_no, name`,
    [institutionId, classId]
  );
  const marks = await db.attendanceQuery(
    `SELECT student_id, status, remark FROM attendance_records WHERE institution_id = $1 AND date = $2 AND student_id = ANY($3)`,
    [institutionId, date, students.map((s) => s.id)]
  );
  const day = await db.attendanceQuery(
    `SELECT taken_by_name, taken_at FROM attendance_days WHERE institution_id = $1 AND class_id = $2 AND date = $3`,
    [institutionId, classId, date]
  );
  const calendar = await loadCalendar(dbQ(db), institutionId, date, date);
  const monthLocked = await monthIsLocked(dbQ(db), institutionId, date.slice(0, 7));
  const byStudent = new Map(marks.map((m) => [m.student_id, m]));
  return {
    classId,
    className: cls[0].name,
    date,
    monthLocked,
    startDate: calendar.startDate,
    beforeStart: !!calendar.startDate && date < calendar.startDate,
    closed: closedInfo(calendar, date),
    specialWorking: calendar.cal.kind(date) === 'special-working' ? (calendar.workingDays[0]?.name || 'Working day') : null,
    taken: day.length > 0,
    takenBy: day.length ? day[0].taken_by_name : null,
    takenAt: day.length ? day[0].taken_at : null,
    students: students.map((s) => {
      const startFrom = effectiveStart(calendar.startDate, s.attendance_start_date, s.admission_date);
      return {
      id: s.id,
      regNo: s.reg_no,
      studentNo: s.student_no,
      name: s.name,
      fatherName: s.father_name,
      startFrom,
      notStarted: !!startFrom && date < startFrom,
      status: (byStudent.get(s.id)?.status as AttendanceStatus | undefined) || null,
      remark: byStudent.get(s.id)?.remark || '',
      };
    }),
  };
}

export interface SaveMark {
  studentId: string;
  status: string;
  remark?: string;
}

/** Saves the whole sheet of one class for one date atomically. */
export async function saveAttendanceSheet(
  db: DbLike,
  institutionId: string,
  input: { classId: string; date: string; marks: SaveMark[] },
  op: Operator
) {
  const rule = checkAttendanceDate(input.date, utcToday(), op.canEditPast);
  if (rule.ok === false) throw httpError(rule.error, rule.status);
  if (!Array.isArray(input.marks) || input.marks.length === 0) throw httpError('No attendance marks were sent.', 400);
  for (const m of input.marks) {
    if (!m || typeof m.studentId !== 'string' || !isAttendanceStatus(m.status)) throw httpError('Each mark needs a student and a valid status.', 400);
    if (m.remark != null && String(m.remark).length > 300) throw httpError('A remark can be at most 300 characters.', 400);
  }
  const ids = input.marks.map((m) => m.studentId);
  if (new Set(ids).size !== ids.length) throw httpError('A student appears more than once.', 400);

  return db.attendanceTransaction(async (client) => {
    const cls = await client.query(`SELECT id FROM classes WHERE institution_id = $1 AND id = $2`, [institutionId, input.classId]);
    if (!cls.rows.length) throw httpError('Class not found.', 404);
    if (!op.canManage && (await monthIsLocked(clientQ(client), institutionId, input.date.slice(0, 7)))) {
      throw httpError(`The month ${input.date.slice(0, 7)} is closed for attendance. Changing it needs the manage-attendance permission.`, 403);
    }
    const loaded = await loadCalendar(clientQ(client), institutionId, input.date, input.date);
    if (loaded.startDate && input.date < loaded.startDate) {
      throw httpError(`Attendance in the app starts on ${loaded.startDate}. Earlier dates cannot be marked.`, 409);
    }
    const closed = closedInfo(loaded, input.date);
    if (closed?.kind === 'holiday') throw httpError(`${input.date} is a holiday (${closed.name}). Remove the holiday first.`, 409);
    if (closed?.kind === 'weekly-off') throw httpError(`${input.date} is a ${closed.name.toLowerCase()}. Mark it as a working day in the Calendar first.`, 409);
    // Serialise saves of the same class and day.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`att:${institutionId}:${input.classId}:${input.date}`]);
    const roster = await client.query(
      `SELECT id, name, admission_date, attendance_start_date FROM students WHERE institution_id = $1 AND class_id = $2 AND status = 'Active' AND id = ANY($3)`,
      [institutionId, input.classId, ids]
    );
    if (roster.rows.length !== ids.length) {
      throw httpError('Some students are not active members of this class any more. Reload the class and try again.', 409);
    }
    const notStarted = roster.rows.filter((r: any) => {
      const from = effectiveStart(loaded.startDate, r.attendance_start_date, r.admission_date);
      return !!from && input.date < from;
    });
    if (notStarted.length) {
      const names = notStarted.slice(0, 3).map((r: any) => r.name).join(', ');
      throw httpError(`${names}${notStarted.length > 3 ? ' and more' : ''} had not started attendance on ${input.date}. Leave them out of the sheet.`, 409);
    }
    const existing = await client.query(
      `SELECT student_id FROM attendance_records WHERE institution_id = $1 AND date = $2 AND student_id = ANY($3)`,
      [institutionId, input.date, ids]
    );
    const had = new Set(existing.rows.map((r: any) => r.student_id));
    for (const m of input.marks) {
      await client.query(
        `INSERT INTO attendance_records (id, institution_id, student_id, class_id, date, status, remark, marked_by, marked_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (institution_id, student_id, date) DO UPDATE
           SET status = EXCLUDED.status, remark = EXCLUDED.remark, class_id = EXCLUDED.class_id,
               updated_by_name = $9, updated_at = NOW()`,
        [randomUUID(), institutionId, m.studentId, input.classId, input.date, m.status, (m.remark || '').trim() || null, op.id || null, op.name || null]
      );
    }
    await client.query(
      `INSERT INTO attendance_days (institution_id, class_id, date, taken_by, taken_by_name)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (institution_id, class_id, date) DO UPDATE SET taken_by = EXCLUDED.taken_by, taken_by_name = EXCLUDED.taken_by_name, taken_at = NOW()`,
      [institutionId, input.classId, input.date, op.id || null, op.name || null]
    );
    const counts: Record<string, number> = { Present: 0, Absent: 0, Late: 0, Leave: 0 };
    input.marks.forEach((m) => counts[m.status]++);
    return { saved: input.marks.length, updated: had.size, counts };
  });
}

/** Removes a class's attendance for a date (attendance.manage). */
export async function clearAttendanceDay(db: DbLike, institutionId: string, classId: string, date: string) {
  if (!isValidIsoDate(date)) throw httpError('Invalid date.', 400);
  return db.attendanceTransaction(async (client) => {
    const del = await client.query(
      `DELETE FROM attendance_records WHERE institution_id = $1 AND date = $2
         AND student_id IN (SELECT id FROM students WHERE institution_id = $1 AND class_id = $3)`,
      [institutionId, date, classId]
    );
    await client.query(`DELETE FROM attendance_days WHERE institution_id = $1 AND class_id = $2 AND date = $3`, [institutionId, classId, date]);
    return { removed: del.rowCount || 0 };
  });
}

/** One date across all classes: taken or not, counts and the list of absentees. */
export async function getDaySummary(db: DbLike, institutionId: string, date: string) {
  if (!isValidIsoDate(date)) throw httpError('Invalid date.', 400);
  const classes = await listAttendanceClasses(db, institutionId);
  const taken = await db.attendanceQuery(`SELECT class_id FROM attendance_days WHERE institution_id = $1 AND date = $2`, [institutionId, date]);
  const takenSet = new Set(taken.map((t) => t.class_id));
  const recs = await db.attendanceQuery(
    `SELECT r.class_id, r.status, r.remark, s.id AS student_id, s.reg_no, s.name
       FROM attendance_records r JOIN students s ON s.id = r.student_id AND s.institution_id = r.institution_id
      WHERE r.institution_id = $1 AND r.date = $2`,
    [institutionId, date]
  );
  const calendar = await loadCalendar(dbQ(db), institutionId, date, date);
  return {
    date,
    today: utcToday(),
    closed: closedInfo(calendar, date),
    classes: classes.map((c) => {
      const mine = recs.filter((r) => r.class_id === c.id);
      const n = (st: string) => mine.filter((r) => r.status === st).length;
      return {
        ...c,
        taken: takenSet.has(c.id),
        present: n('Present'),
        late: n('Late'),
        absent: n('Absent'),
        leave: n('Leave'),
        absentees: mine
          .filter((r) => r.status === 'Absent')
          .map((r) => ({ studentId: r.student_id, regNo: r.reg_no, name: r.name, remark: r.remark || '' })),
      };
    }),
  };
}

/** Register of one class for a month (`month`) or any range of up to 62 days (`from`..`to`). */
export async function getRegister(db: DbLike, institutionId: string, classId: string, p: { month?: string; from?: string; to?: string }) {
  let from: string;
  let to: string;
  if (p.month) {
    if (!/^\d{4}-\d{2}$/.test(p.month)) throw httpError('Invalid month.', 400);
    from = `${p.month}-01`;
    to = monthDays(p.month).slice(-1)[0];
  } else {
    from = p.from || '';
    to = p.to || '';
    if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) throw httpError('Invalid date range.', 400);
    if (datesBetween(from, to, 63).length > 62) throw httpError('A register can cover at most 62 days.', 400);
  }
  const marks = await db.attendanceQuery(
    `SELECT r.student_id, r.date, r.status FROM attendance_records r
      WHERE r.institution_id = $1 AND r.class_id = $2 AND r.date >= $3 AND r.date <= $4`,
    [institutionId, classId, from, to]
  );
  const students = await db.attendanceQuery(
    `SELECT id, reg_no, name, admission_date, attendance_start_date FROM students
      WHERE institution_id = $1 AND (id = ANY($3) OR (class_id = $2 AND status = 'Active'))
      ORDER BY reg_no, name`,
    [institutionId, classId, [...new Set(marks.map((m) => m.student_id))]]
  );
  const days = await db.attendanceQuery(
    `SELECT date FROM attendance_days WHERE institution_id = $1 AND class_id = $2 AND date >= $3 AND date <= $4 ORDER BY date`,
    [institutionId, classId, from, to]
  );
  const calendar = await loadCalendar(dbQ(db), institutionId, from, to);
  const byStudent: Record<string, Record<string, string>> = {};
  marks.forEach((m) => {
    (byStudent[m.student_id] ||= {})[m.date] = m.status;
  });
  return {
    classId,
    month: p.month || null,
    from,
    to,
    startDate: calendar.startDate,
    students: students.map((s) => ({ id: s.id, regNo: s.reg_no, name: s.name, startFrom: effectiveStart(calendar.startDate, s.attendance_start_date, s.admission_date) })),
    daysTaken: days.map((d) => d.date),
    today: utcToday(),
    offDays: calendar.offDays,
    holidays: calendar.holidays.map((h) => h.date),
    holidayNames: Object.fromEntries(calendar.holidays.map((h) => [h.date, h.name])),
    workingDays: calendar.workingDays.map((w) => w.date),
    marks: byStudent,
  };
}

/** SQL fragment (alias r) keeping only marks on days the school was open; `idx` is the $n holding the off days. */
const openDaySql = (idx: number) => `
        AND NOT EXISTS (SELECT 1 FROM attendance_holidays h WHERE h.institution_id = r.institution_id AND h.date = r.date)
        AND NOT (EXTRACT(DOW FROM r.date::date)::int = ANY($${idx}::int[])
                 AND NOT EXISTS (SELECT 1 FROM attendance_working_days w WHERE w.institution_id = r.institution_id AND w.date = r.date))`;

/**
 * Per-student counts over a date range (frequent absentees, student profile). Days the school was
 * closed are excluded. With `withStreaks`, also the longest and the current run of consecutive absences.
 */
export async function getRangeSummary(
  db: DbLike,
  institutionId: string,
  p: { from: string; to: string; classId?: string; studentId?: string; withStreaks?: boolean }
) {
  if (!isValidIsoDate(p.from) || !isValidIsoDate(p.to)) throw httpError('Invalid date range.', 400);
  const calendar = await loadCalendar(dbQ(db), institutionId, p.from, p.to);
  const params = [institutionId, p.from, p.to, p.classId || null, p.studentId || null, calendar.offDays, calendar.startDate];
  const rows = await db.attendanceQuery(
    `SELECT s.id AS student_id, s.reg_no, s.name, s.class_id, c.name AS class_name,
            COUNT(*) FILTER (WHERE r.status = 'Present')::int AS present,
            COUNT(*) FILTER (WHERE r.status = 'Late')::int AS late,
            COUNT(*) FILTER (WHERE r.status = 'Absent')::int AS absent,
            COUNT(*) FILTER (WHERE r.status = 'Leave')::int AS leave
       FROM attendance_records r
       JOIN students s ON s.id = r.student_id AND s.institution_id = r.institution_id
       LEFT JOIN classes c ON c.id = s.class_id
      WHERE r.institution_id = $1 AND r.date >= $2 AND r.date <= $3${openDaySql(6)}
        AND r.date >= ${studentStartSql('s', 7)}
        AND ($4::text IS NULL OR r.class_id = $4)
        AND ($5::text IS NULL OR r.student_id = $5)
      GROUP BY s.id, s.reg_no, s.name, s.class_id, c.name
      ORDER BY s.reg_no`,
    params
  );
  let streaks = new Map<string, { longest: number; current: number }>();
  if (p.withStreaks) {
    const recs = await db.attendanceQuery(
      `SELECT r.student_id, r.date, r.status FROM attendance_records r
        JOIN students s ON s.id = r.student_id AND s.institution_id = r.institution_id
        WHERE r.institution_id = $1 AND r.date >= $2 AND r.date <= $3${openDaySql(6)}
          AND r.date >= ${studentStartSql('s', 7)}
          AND ($4::text IS NULL OR r.class_id = $4)
          AND ($5::text IS NULL OR r.student_id = $5)
        ORDER BY r.student_id, r.date`,
      params
    );
    const by = new Map<string, { date: string; status: string }[]>();
    for (const r of recs) (by.get(r.student_id) || by.set(r.student_id, []).get(r.student_id)!).push({ date: r.date, status: r.status });
    streaks = new Map([...by].map(([id, list]) => [id, absenceStreaks(list)]));
  }
  return rows.map((r) => ({
    studentId: r.student_id,
    regNo: r.reg_no,
    name: r.name,
    classId: r.class_id,
    className: r.class_name || '',
    present: r.present,
    late: r.late,
    absent: r.absent,
    leave: r.leave,
    ...(p.withStreaks ? { longestStreak: streaks.get(r.student_id)?.longest || 0, currentStreak: streaks.get(r.student_id)?.current || 0 } : {}),
  }));
}

/** Attendance trend: totals per week (Monday start) or month, school-wide or for one class. */
export async function getTrend(
  db: DbLike,
  institutionId: string,
  p: { from: string; to: string; classId?: string; by?: string }
) {
  if (!isValidIsoDate(p.from) || !isValidIsoDate(p.to) || p.from > p.to) throw httpError('Invalid date range.', 400);
  if (datesBetween(p.from, p.to, 367).length > 366) throw httpError('A trend can cover at most 366 days.', 400);
  const by = p.by === 'month' ? 'month' : 'week';
  const calendar = await loadCalendar(dbQ(db), institutionId, p.from, p.to);
  const rows = await db.attendanceQuery(
    `SELECT r.date,
            COUNT(*) FILTER (WHERE r.status = 'Present')::int AS present,
            COUNT(*) FILTER (WHERE r.status = 'Late')::int AS late,
            COUNT(*) FILTER (WHERE r.status = 'Absent')::int AS absent,
            COUNT(*) FILTER (WHERE r.status = 'Leave')::int AS leave
       FROM attendance_records r
      JOIN students s ON s.id = r.student_id AND s.institution_id = r.institution_id
      WHERE r.institution_id = $1 AND r.date >= $2 AND r.date <= $3${openDaySql(5)}
        AND r.date >= ${studentStartSql('s', 6)}
        AND ($4::text IS NULL OR r.class_id = $4)
      GROUP BY r.date ORDER BY r.date`,
    [institutionId, p.from, p.to, p.classId || null, calendar.offDays, calendar.startDate]
  );
  const buckets = new Map<string, { present: number; late: number; absent: number; leave: number; days: number }>();
  for (const r of rows) {
    const key = by === 'month' ? r.date.slice(0, 7) : weekStart(r.date);
    const b = buckets.get(key) || { present: 0, late: 0, absent: 0, leave: 0, days: 0 };
    b.present += r.present; b.late += r.late; b.absent += r.absent; b.leave += r.leave; b.days++;
    buckets.set(key, b);
  }
  return [...buckets].map(([period, b]) => ({ period, ...b, percent: attendancePercent(b) }));
}

/** Finds students by name, registration number or father's name (for the statement picker). */
export async function searchAttendanceStudents(db: DbLike, institutionId: string, q: string) {
  const term = (q || '').trim();
  if (term.length < 2) return [];
  const rows = await db.attendanceQuery(
    `SELECT s.id, s.reg_no, s.name, s.father_name, s.status, c.name AS class_name
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
      WHERE s.institution_id = $1 AND (s.name ILIKE $2 OR s.reg_no ILIKE $2 OR s.father_name ILIKE $2)
      ORDER BY (s.status = 'Active') DESC, s.name LIMIT 20`,
    [institutionId, `%${term.replace(/[%_\\]/g, '')}%`]
  );
  return rows.map((r) => ({ id: r.id, regNo: r.reg_no, name: r.name, fatherName: r.father_name, status: r.status, className: r.class_name || '' }));
}

/** One student's attendance for a date range: totals, per-month counts and every non-present day. */
export async function getStudentStatement(db: DbLike, institutionId: string, studentId: string, from: string, to: string) {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) throw httpError('Invalid date range.', 400);
  const st = await db.attendanceQuery(
    `SELECT s.id, s.reg_no, s.name, s.father_name, s.status, s.admission_date, s.attendance_start_date, c.name AS class_name
       FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.institution_id = $1 AND s.id = $2`,
    [institutionId, studentId]
  );
  if (!st.length) throw httpError('Student not found.', 404);
  const calendar = await loadCalendar(dbQ(db), institutionId, from, to);
  const startFrom = effectiveStart(calendar.startDate, st[0].attendance_start_date, st[0].admission_date);
  const countedFrom = startFrom && startFrom > from ? startFrom : from;
  const recs = countedFrom > to ? [] : await db.attendanceQuery(
    `SELECT date, status, remark FROM attendance_records WHERE institution_id = $1 AND student_id = $2 AND date >= $3 AND date <= $4 ORDER BY date`,
    [institutionId, studentId, countedFrom, to]
  );
  const open = recs.filter((r) => !calendar.cal.isClosed(r.date));
  const tally = () => ({ present: 0, late: 0, absent: 0, leave: 0 });
  const add = (t: ReturnType<typeof tally>, status: string) => {
    if (status === 'Present') t.present++; else if (status === 'Late') t.late++; else if (status === 'Absent') t.absent++; else if (status === 'Leave') t.leave++;
  };
  const totals = tally();
  const months = new Map<string, ReturnType<typeof tally>>();
  for (const r of open) {
    add(totals, r.status);
    const m = months.get(r.date.slice(0, 7)) || tally();
    add(m, r.status);
    months.set(r.date.slice(0, 7), m);
  }
  const s = st[0];
  return {
    student: { id: s.id, regNo: s.reg_no, name: s.name, fatherName: s.father_name, status: s.status, className: s.class_name || '' },
    from,
    to,
    /** First day that counts for this student (later than `from` when the school or the student started later). */
    startFrom,
    countedFrom,
    totals: { ...totals, percent: attendancePercent(totals) },
    months: [...months].map(([month, t]) => ({ month, ...t, percent: attendancePercent(t) })),
    exceptions: open.filter((r) => r.status !== 'Present').map((r) => ({ date: r.date, status: r.status, remark: r.remark || '' })),
    longestAbsenceStreak: absenceStreaks(open.map((r) => ({ date: r.date, status: r.status }))).longest,
  };
}

/** Calendar for a date range: weekly off days, holidays and special working days. */
export async function getCalendar(db: DbLike, institutionId: string, from: string, to: string) {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) throw httpError('Invalid date range.', 400);
  const c = await loadCalendar(dbQ(db), institutionId, from, to);
  return { today: utcToday(), startDate: c.startDate, offDays: c.offDays, holidays: c.holidays, workingDays: c.workingDays };
}

export async function listHolidays(db: DbLike, institutionId: string, from?: string, to?: string) {
  const rows = await db.attendanceQuery(
    `SELECT date, name, type FROM attendance_holidays WHERE institution_id = $1 AND ($2::text IS NULL OR date >= $2) AND ($3::text IS NULL OR date <= $3) ORDER BY date`,
    [institutionId, from || null, to || null]
  );
  return rows.map((r) => ({ date: r.date, name: r.name, type: r.type }));
}

/**
 * Marks a date, or a range of dates, as a school holiday. Refuses when attendance was already
 * taken on any of those dates (clear it first). A special working day on the same date is replaced.
 */
export async function addHoliday(
  db: DbLike,
  institutionId: string,
  p: { from: string; to?: string; name: string; type?: string },
  operatorName?: string
) {
  const to = p.to || p.from;
  if (!isValidIsoDate(p.from) || !isValidIsoDate(to) || p.from > to) throw httpError('Invalid date range.', 400);
  const dates = datesBetween(p.from, to, 367);
  if (dates.length > 366) throw httpError('A holiday range can be at most 366 days.', 400);
  const type = (HOLIDAY_TYPES as readonly string[]).includes(p.type || '') ? (p.type as HolidayType) : 'School';
  const clean = (p.name || '').trim().slice(0, 100) || 'Holiday';
  return db.attendanceTransaction(async (client) => {
    const taken = await client.query(
      `SELECT DISTINCT date FROM attendance_days WHERE institution_id = $1 AND date = ANY($2) ORDER BY date`,
      [institutionId, dates]
    );
    if (taken.rows.length) {
      const list = taken.rows.slice(0, 5).map((r: any) => r.date).join(', ');
      throw httpError(`Attendance was already taken on ${list}${taken.rows.length > 5 ? ' and more' : ''}. Clear it first, then set the holiday.`, 409);
    }
    await client.query(`DELETE FROM attendance_working_days WHERE institution_id = $1 AND date = ANY($2)`, [institutionId, dates]);
    await client.query(
      `INSERT INTO attendance_holidays (institution_id, date, name, type, created_by_name)
       SELECT $1, d, $3, $4, $5 FROM unnest($2::text[]) AS d
       ON CONFLICT (institution_id, date) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type`,
      [institutionId, dates, clean, type, operatorName || null]
    );
    return { from: p.from, to, count: dates.length, name: clean, type };
  });
}

export async function removeHoliday(db: DbLike, institutionId: string, date: string, to?: string) {
  const end = to || date;
  if (!isValidIsoDate(date) || !isValidIsoDate(end) || date > end) throw httpError('Invalid date range.', 400);
  const rows = await db.attendanceQuery(
    `DELETE FROM attendance_holidays WHERE institution_id = $1 AND date >= $2 AND date <= $3 RETURNING date`,
    [institutionId, date, end]
  );
  return { removed: rows.length };
}

/** Opens a normally closed weekday (for example a make-up Saturday). */
export async function addWorkingDay(db: DbLike, institutionId: string, date: string, name: string, operatorName?: string) {
  if (!isValidIsoDate(date)) throw httpError('Invalid date.', 400);
  const clean = (name || '').trim().slice(0, 100) || 'Working day';
  return db.attendanceTransaction(async (client) => {
    const c = await loadCalendar(clientQ(client), institutionId, date, date);
    if (c.cal.kind(date) === 'holiday') throw httpError('This date is a holiday. Remove the holiday first.', 409);
    if (!c.offDays.includes(weekdayOf(date))) throw httpError(`${WEEKDAY_NAMES[weekdayOf(date)]} is a normal working day already.`, 400);
    await client.query(
      `INSERT INTO attendance_working_days (institution_id, date, name, created_by_name) VALUES ($1,$2,$3,$4)
       ON CONFLICT (institution_id, date) DO UPDATE SET name = EXCLUDED.name`,
      [institutionId, date, clean, operatorName || null]
    );
    return { date, name: clean };
  });
}

export async function removeWorkingDay(db: DbLike, institutionId: string, date: string) {
  if (!isValidIsoDate(date)) throw httpError('Invalid date.', 400);
  return db.attendanceTransaction(async (client) => {
    const taken = await client.query(`SELECT 1 FROM attendance_days WHERE institution_id = $1 AND date = $2 LIMIT 1`, [institutionId, date]);
    if (taken.rows.length) throw httpError('Attendance was already taken on this date. Clear it first.', 409);
    const del = await client.query(`DELETE FROM attendance_working_days WHERE institution_id = $1 AND date = $2`, [institutionId, date]);
    return { removed: del.rowCount || 0 };
  });
}

/** Sets the weekly off days (0 = Sunday ... 6 = Saturday). At least one working weekday must remain. */
export async function setOffDays(db: DbLike, institutionId: string, days: any, operatorName?: string) {
  if (!Array.isArray(days)) throw httpError('offDays must be a list of weekdays.', 400);
  const clean = [...new Set(days.map(Number))].sort();
  if (clean.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw httpError('Weekdays must be numbers 0 (Sunday) to 6 (Saturday).', 400);
  if (clean.length >= 7) throw httpError('At least one weekday must be a working day.', 400);
  await db.attendanceQuery(
    `INSERT INTO attendance_settings (institution_id, off_days, updated_by_name) VALUES ($1,$2::jsonb,$3)
     ON CONFLICT (institution_id) DO UPDATE SET off_days = EXCLUDED.off_days, updated_by_name = EXCLUDED.updated_by_name, updated_at = NOW()`,
    [institutionId, JSON.stringify(clean), operatorName || null]
  );
  return { offDays: clean };
}

/** Sets (or clears, with null) the day the school starts counting attendance in the app. */
export async function setStartDate(db: DbLike, institutionId: string, startDate: any, operatorName?: string) {
  const clean = startDate === null || startDate === '' ? null : startDate;
  if (clean !== null && !isValidIsoDate(clean)) throw httpError('The start date must be a valid date.', 400);
  return db.attendanceTransaction(async (client) => {
    if (clean) {
      const before = await client.query(
        `SELECT MIN(date) AS first FROM attendance_days WHERE institution_id = $1 AND date < $2`,
        [institutionId, clean]
      );
      if (before.rows[0]?.first) {
        throw httpError(`Attendance was already taken on ${before.rows[0].first}, before ${clean}. Clear those days first, or choose an earlier start date.`, 409);
      }
    }
    await client.query(
      `INSERT INTO attendance_settings (institution_id, start_date, updated_by_name) VALUES ($1,$2,$3)
       ON CONFLICT (institution_id) DO UPDATE SET start_date = EXCLUDED.start_date, updated_by_name = EXCLUDED.updated_by_name, updated_at = NOW()`,
      [institutionId, clean, operatorName || null]
    );
    return { startDate: clean as string | null };
  });
}

/** Months closed for attendance (the fee books have their own, separate lock). */
export async function listAttendanceLocks(db: DbLike, institutionId: string) {
  const rows = await db.attendanceQuery(
    `SELECT month, locked_by_name, locked_at FROM attendance_locked_months WHERE institution_id = $1 ORDER BY month DESC`,
    [institutionId]
  );
  return rows.map((r) => ({ month: r.month, lockedByName: r.locked_by_name || '', lockedAt: r.locked_at }));
}

export async function lockAttendanceMonth(db: DbLike, institutionId: string, month: string, operatorName?: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) throw httpError('Invalid month.', 400);
  await db.attendanceQuery(
    `INSERT INTO attendance_locked_months (institution_id, month, locked_by_name) VALUES ($1,$2,$3) ON CONFLICT (institution_id, month) DO NOTHING`,
    [institutionId, month, operatorName || null]
  );
  return { month };
}

export async function unlockAttendanceMonth(db: DbLike, institutionId: string, month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) throw httpError('Invalid month.', 400);
  const rows = await db.attendanceQuery(
    `DELETE FROM attendance_locked_months WHERE institution_id = $1 AND month = $2 RETURNING month`,
    [institutionId, month]
  );
  return { removed: rows.length };
}

/** Working days (before today) on which a class with students did not take attendance. */
export async function getMissedDays(db: DbLike, institutionId: string, from: string, to: string) {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) throw httpError('Invalid date range.', 400);
  const startDate = (await loadCalendar(dbQ(db), institutionId, from, to)).startDate;
  if (startDate && from < startDate) from = startDate;
  if (from > to) return { missed: [] };
  const yesterday = new Date(`${utcToday()}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const last = to < yesterday.toISOString().slice(0, 10) ? to : yesterday.toISOString().slice(0, 10);
  const dates = datesBetween(from, last, 63);
  if (dates.length > 62) throw httpError('Check at most 62 days at a time.', 400);
  if (!dates.length) return { missed: [] };
  const [classes, c, taken] = await Promise.all([
    listAttendanceClasses(db, institutionId),
    loadCalendar(dbQ(db), institutionId, from, last),
    db.attendanceQuery(`SELECT class_id, date FROM attendance_days WHERE institution_id = $1 AND date >= $2 AND date <= $3`, [institutionId, from, last]),
  ]);
  const done = new Set(taken.map((t) => `${t.class_id}|${t.date}`));
  const missed: { date: string; classId: string; className: string }[] = [];
  for (const d of [...dates].reverse()) {
    if (c.cal.isClosed(d)) continue;
    for (const cl of classes) if (cl.activeStudents > 0 && !done.has(`${cl.id}|${d}`)) missed.push({ date: d, classId: cl.id, className: cl.name });
  }
  return { missed };
}

export { ATTENDANCE_MARK_WINDOW_DAYS };
