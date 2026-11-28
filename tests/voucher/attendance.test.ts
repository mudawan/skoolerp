import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attendancePercent, buildRegisterRows, checkAttendanceDate, monthDays, isAttendanceStatus, makeCalendar, workingDaySummary, workingDaySummaryForDays, effectiveStart, datesBetween, weekdayOf, absenceStreaks, weekStart } from '../../src/utils/attendance';

test('percentage = (present+late)/(present+late+absent); leave excluded; none -> null', () => {
  assert.equal(attendancePercent({ present: 8, late: 1, absent: 1, leave: 5 }), 90);
  assert.equal(attendancePercent({ present: 0, late: 0, absent: 0, leave: 4 }), null);
  assert.equal(attendancePercent({ present: 2, late: 0, absent: 1, leave: 0 }), 66.7);
});

test('date rule: today-1..today (+1 tolerance) with mark; older needs edit; far future refused', () => {
  const today = '2026-11-25';
  assert.deepEqual(checkAttendanceDate('2026-11-25', today, false), { ok: true });
  assert.deepEqual(checkAttendanceDate('2026-11-24', today, false), { ok: true });
  assert.deepEqual(checkAttendanceDate('2026-11-26', today, false), { ok: true });
  const old = checkAttendanceDate('2026-11-23', today, false);
  assert.equal(old.ok, false); assert.equal((old as any).status, 403);
  assert.deepEqual(checkAttendanceDate('2026-11-01', today, true), { ok: true });
  const fut = checkAttendanceDate('2026-11-27', today, true);
  assert.equal(fut.ok, false); assert.equal((fut as any).status, 400);
  assert.equal((checkAttendanceDate('2026-13-45', today, true) as any).status, 400);
});

test('statuses', () => {
  for (const s of ['Present', 'Absent', 'Late', 'Leave']) assert.ok(isAttendanceStatus(s));
  assert.ok(!isAttendanceStatus('present')); assert.ok(!isAttendanceStatus('Sick'));
});

test('register rows ignore holidays and days the class was not taken', () => {
  const rows = buildRegisterRows({
    classId: 'c', month: '2026-11',
    students: [{ id: 's1', regNo: 'R1', name: 'A' }],
    daysTaken: ['2026-11-02', '2026-11-03', '2026-11-04'],
    holidays: ['2026-11-04'],
    marks: { s1: { '2026-11-02': 'Present', '2026-11-03': 'Absent', '2026-11-04': 'Present', '2026-11-09': 'Absent' } },
  });
  assert.deepEqual(rows[0].counts, { present: 1, late: 0, absent: 1, leave: 0 });
  assert.equal(rows[0].percent, 50);
  assert.equal(monthDays('2026-02').length, 28);
});

test('calendar: weekly off, holiday, special working day (holiday wins)', () => {
  // 2026-11-22 is a Sunday, 2026-11-28 a Saturday
  assert.equal(weekdayOf('2026-11-22'), 0);
  const cal = makeCalendar({ offDays: [0, 6], holidays: ['2026-11-24', '2026-11-28'], workingDays: ['2026-11-22', '2026-11-28', '2026-11-29'] });
  assert.equal(cal.kind('2026-11-23'), 'working');
  assert.equal(cal.kind('2026-11-24'), 'holiday');
  assert.equal(cal.kind('2026-11-22'), 'special-working');
  assert.equal(cal.kind('2026-11-28'), 'holiday', 'a holiday beats a special working day');
  assert.equal(cal.kind('2026-11-29'), 'special-working');
  assert.equal(cal.kind('2026-11-21'), 'weekly-off');
  assert.equal(cal.isClosed('2026-11-21'), true);
  assert.equal(cal.isClosed('2026-11-22'), false);
});

test('working-day summary counts open days up to today and lists missed ones', () => {
  const cal = makeCalendar({ offDays: [0], holidays: ['2026-11-04'] });
  const sum = workingDaySummary('2026-11', cal, ['2026-11-02', '2026-11-03', '2026-11-05'], '2026-11-09');
  // Open days up to the 9th: 2,3,5,6,7,(8 Sunday off),9 -> 6; taken 3; missed before today: 6,7
  assert.equal(sum.workingDays, 6);
  assert.equal(sum.taken, 3);
  assert.deepEqual(sum.missed, ['2026-11-06', '2026-11-07']);
});

test('register ignores marks on weekly off days; dates helper', () => {
  const rows = buildRegisterRows({
    classId: 'c', month: '2026-11', students: [{ id: 's1', regNo: 'R1', name: 'A' }],
    daysTaken: ['2026-11-02', '2026-11-08'], holidays: [], offDays: [0], workingDays: [],
    marks: { s1: { '2026-11-02': 'Present', '2026-11-08': 'Absent' } }, // the 8th is a Sunday
  });
  assert.deepEqual(rows[0].counts, { present: 1, late: 0, absent: 0, leave: 0 });
  assert.deepEqual(datesBetween('2026-11-01', '2026-11-03'), ['2026-11-01', '2026-11-02', '2026-11-03']);
});

test('absence streaks: longest and current run of consecutive Absent', () => {
  const m = (d: string, status: string) => ({ date: `2026-11-${d}`, status });
  assert.deepEqual(absenceStreaks([m('02', 'Absent'), m('03', 'Absent'), m('04', 'Present'), m('05', 'Absent'), m('06', 'Absent'), m('09', 'Absent')]), { longest: 3, current: 3 });
  assert.deepEqual(absenceStreaks([m('03', 'Absent'), m('02', 'Absent'), m('04', 'Late')]), { longest: 2, current: 0 });
  assert.deepEqual(absenceStreaks([]), { longest: 0, current: 0 });
});

test('week start is Monday; range working days', () => {
  assert.equal(weekStart('2026-11-26'), '2026-11-23'); // Thursday -> Monday
  assert.equal(weekStart('2026-11-22'), '2026-11-16'); // Sunday -> previous Monday
  const cal = makeCalendar({ offDays: [0] });
  const sum = workingDaySummaryForDays(datesBetween('2026-11-20', '2026-11-26'), cal, ['2026-11-20', '2026-11-23'], '2026-11-26');
  // open: 20,21,23,24,25,26 (22 Sunday) -> 6; taken 2; missed before today: 21,24,25
  assert.equal(sum.workingDays, 6); assert.equal(sum.taken, 2); assert.deepEqual(sum.missed, ['2026-11-21', '2026-11-24', '2026-11-25']);
});

test('effective start: the later of the school start and the student own start (else admission date)', () => {
  assert.equal(effectiveStart(null, null, null), null);
  assert.equal(effectiveStart('2026-12-01', null, null), '2026-12-01');
  assert.equal(effectiveStart(null, '2026-12-10', null), '2026-12-10');
  assert.equal(effectiveStart('2026-12-01', '2026-12-10', '2026-11-01'), '2026-12-10'); // own date wins over admission
  assert.equal(effectiveStart('2026-12-01', '2026-11-15', null), '2026-12-01'); // never before the school start
  assert.equal(effectiveStart('2026-12-01', null, '2026-12-20'), '2026-12-20'); // joined later: admission date
  assert.equal(effectiveStart('2026-12-01', null, '2019-04-02'), '2026-12-01'); // old admission: school start
  assert.equal(effectiveStart('2026-12-01', '', '12/05/2020'), '2026-12-01'); // non-ISO admission ignored
  assert.equal(effectiveStart('2026-12-01', null, '2026-12-20T00:00:00.000Z'), '2026-12-20');
});

test('register does not count marks before a student start', () => {
  const rows = buildRegisterRows({
    classId: 'c', month: '2026-12', students: [{ id: 's1', regNo: 'R1', name: 'A', startFrom: '2026-12-03' }],
    daysTaken: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], holidays: [], offDays: [0], workingDays: [],
    marks: { s1: { '2026-12-01': 'Absent', '2026-12-02': 'Absent', '2026-12-03': 'Present', '2026-12-04': 'Absent' } },
  });
  assert.deepEqual(rows[0].counts, { present: 1, late: 0, absent: 1, leave: 0 });
});
