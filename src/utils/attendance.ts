/**
 * Daily attendance rules shared by the server and the screens.
 *
 * Percentage = (Present + Late) / (Present + Late + Absent). "Leave" is an excused absence and counts neither
 * for nor against the student. Days with no record (class not taken, holidays) are not part of any count.
 */

export const ATTENDANCE_STATUSES = ['Present', 'Absent', 'Late', 'Leave'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** With attendance.mark a day can be taken or changed from this many days before today up to today (+1 for time zones). Older days need attendance.edit. */
export const ATTENDANCE_MARK_WINDOW_DAYS = 1;

export const isAttendanceStatus = (v: unknown): v is AttendanceStatus =>
  typeof v === 'string' && (ATTENDANCE_STATUSES as readonly string[]).includes(v);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(d: unknown): d is string {
  if (typeof d !== 'string' || !DATE_RE.test(d)) return false;
  const [y, m, day] = d.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, day));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === day;
}

/** Whole days from `a` to `b` (both YYYY-MM-DD); positive when b is later. */
export function dayDiff(a: string, b: string): number {
  const pa = a.split('-').map(Number);
  const pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
}

export type DayRule = { ok: true } | { ok: false; status: number; error: string };

/**
 * May this user save attendance for `date`? `today` is the server's UTC date. Future dates (beyond one day of
 * time-zone slack) are never allowed; dates older than the mark window need attendance.edit.
 */
export function checkAttendanceDate(date: string, today: string, canEditPast: boolean): DayRule {
  if (!isValidIsoDate(date)) return { ok: false, status: 400, error: 'Invalid date.' };
  const age = dayDiff(date, today); // days before today
  if (age < -1) return { ok: false, status: 400, error: 'Attendance cannot be taken for a future date.' };
  if (age > ATTENDANCE_MARK_WINDOW_DAYS && !canEditPast) {
    return { ok: false, status: 403, error: 'Changing attendance from an earlier day needs the "Edit Past Attendance" permission.' };
  }
  return { ok: true };
}

export interface AttendanceCounts {
  present: number;
  late: number;
  absent: number;
  leave: number;
}

export const emptyCounts = (): AttendanceCounts => ({ present: 0, late: 0, absent: 0, leave: 0 });

export function addStatus(c: AttendanceCounts, status: string): void {
  if (status === 'Present') c.present++;
  else if (status === 'Late') c.late++;
  else if (status === 'Absent') c.absent++;
  else if (status === 'Leave') c.leave++;
}

/** Attendance percentage, or null when there are no countable days. One decimal place. */
export function attendancePercent(c: AttendanceCounts): number | null {
  const base = c.present + c.late + c.absent;
  if (base === 0) return null;
  return Math.round(((c.present + c.late) / base) * 1000) / 10;
}

export interface RegisterStudent {
  id: string;
  regNo: string;
  name: string;
  /** First day attendance counts for this student (school start / own start / admission). Empty or absent: no limit. */
  startFrom?: string | null;
}

/** The leading YYYY-MM-DD of a stored date, or null when it is not an ISO date. */
export const isoPrefix = (v: unknown): string | null => {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})/.exec(v.trim()) : null;
  return m && isValidIsoDate(m[1]) ? m[1] : null;
};

/**
 * The first day a student's attendance counts: the later of the school's attendance start date and the
 * student's own start date (or, when none was set, the admission date). Null when nothing limits it.
 * Must stay in step with studentStartSql() in server/attendance.ts.
 */
export function effectiveStart(schoolStart?: string | null, studentStart?: string | null, admissionDate?: string | null): string | null {
  const own = isoPrefix(studentStart) || isoPrefix(admissionDate);
  const school = isoPrefix(schoolStart);
  if (own && school) return own > school ? own : school;
  return own || school || null;
}

export const DEFAULT_OFF_DAYS = [0]; // Sunday
export const HOLIDAY_TYPES = ['Public', 'School', 'Emergency'] as const;
export type HolidayType = (typeof HOLIDAY_TYPES)[number];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** 0 = Sunday ... 6 = Saturday, for a 'YYYY-MM-DD' date. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export interface CalendarRules {
  offDays: number[];
  holidays: string[];
  /** Dates on which the school opens although the weekday is normally off. */
  workingDays: string[];
}

export type DayKind = 'working' | 'weekly-off' | 'holiday' | 'special-working';

export interface DayCalendar {
  kind: (date: string) => DayKind;
  isClosed: (date: string) => boolean;
}

/** A holiday wins over everything; a special working day beats the weekly off day. */
export function makeCalendar(rules: Partial<CalendarRules>): DayCalendar {
  const off = new Set(rules.offDays ?? []);
  const hol = new Set(rules.holidays ?? []);
  const work = new Set(rules.workingDays ?? []);
  const kind = (date: string): DayKind => {
    if (hol.has(date)) return 'holiday';
    if (off.has(weekdayOf(date))) return work.has(date) ? 'special-working' : 'weekly-off';
    return 'working';
  };
  return { kind, isClosed: (d) => { const k = kind(d); return k === 'holiday' || k === 'weekly-off'; } };
}

export interface WorkingDaySummary {
  /** Working days of the month up to and including today. */
  workingDays: number;
  /** Of those, days this class took attendance. */
  taken: number;
  /** Working days before today on which the class did not take attendance. */
  missed: string[];
}

export function workingDaySummary(month: string, cal: DayCalendar, daysTaken: string[], today: string): WorkingDaySummary {
  return workingDaySummaryForDays(monthDays(month), cal, daysTaken, today);
}

/** Same as workingDaySummary for any list of dates (a month or a custom range). */
export function workingDaySummaryForDays(days: string[], cal: DayCalendar, daysTaken: string[], today: string): WorkingDaySummary {
  const taken = new Set(daysTaken);
  let workingDays = 0;
  let takenCount = 0;
  const missed: string[] = [];
  for (const d of days) {
    if (d > today || cal.isClosed(d)) continue;
    workingDays++;
    if (taken.has(d)) takenCount++;
    else if (d < today) missed.push(d);
  }
  return { workingDays, taken: takenCount, missed };
}

/** Longest run and current run of consecutive Absent marks. Any other status breaks the run. */
export function absenceStreaks(marks: { date: string; status: string }[]): { longest: number; current: number } {
  const sorted = [...marks].sort((a, b) => a.date.localeCompare(b.date));
  let run = 0;
  let longest = 0;
  for (const m of sorted) {
    if (m.status === 'Absent') {
      run++;
      if (run > longest) longest = run;
    } else run = 0;
  }
  return { longest, current: run };
}

/** Start of the week (Monday) of a date, as 'YYYY-MM-DD'. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Every date from..to inclusive (capped, for range holidays). */
export function datesBetween(from: string, to: string, max = 400): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length < max) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export interface RegisterData {
  classId: string;
  month: string; // YYYY-MM
  students: RegisterStudent[];
  /** Dates (YYYY-MM-DD) on which this class's attendance was taken, ascending. */
  daysTaken: string[];
  holidays: string[];
  /** Weekly off days (0 = Sunday) and special working days; both optional. */
  offDays?: number[];
  workingDays?: string[];
  /** marks[studentId][date] = status */
  marks: Record<string, Record<string, string>>;
}

export interface RegisterRow {
  student: RegisterStudent;
  cells: Record<string, string>;
  counts: AttendanceCounts;
  percent: number | null;
}

/** Turns a month's raw register into per-student rows; only days the class was taken and that were open (not a holiday or weekly off day) count. */
export function buildRegisterRows(data: RegisterData): RegisterRow[] {
  const cal = makeCalendar({ offDays: data.offDays, holidays: data.holidays, workingDays: data.workingDays });
  const countedDays = data.daysTaken.filter((d) => !cal.isClosed(d));
  return data.students.map((student) => {
    const cells = data.marks[student.id] || {};
    const counts = emptyCounts();
    for (const d of countedDays) if (cells[d] && (!student.startFrom || d >= student.startFrom)) addStatus(counts, cells[d]);
    return { student, cells, counts, percent: attendancePercent(counts) };
  });
}

export function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
