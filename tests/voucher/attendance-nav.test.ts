import { attendanceReportsTarget, isAttendanceReportTab } from '../../src/utils/attendanceNav';
import { isTabAllowedFor } from '../../src/utils/tabAccess';

let failed = 0;
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error('FAIL', m, a, b); } else console.log('ok', m); };
const perms = (...p: string[]) => (c: string) => p.includes(c);

const reporter = perms('attendance.report');
eq(attendanceReportsTarget((t) => isTabAllowedFor(t, reporter, 'Staff')), 'attendanceRegister', 'reporter opens Register');
const marker = perms('attendance.mark');
eq(attendanceReportsTarget((t) => isTabAllowedFor(t, marker, 'Staff')), 'attendanceDay', 'mark-only user opens Day Overview');
eq(attendanceReportsTarget((t) => isTabAllowedFor(t, perms(), 'Staff')), null, 'no attendance permission: no item');
eq(['attendanceDay', 'attendanceRegister', 'attendanceAbsentees', 'attendanceTrends', 'attendanceStatement'].every((t) => isAttendanceReportTab(t as any)), true, 'five pages share the item');
eq(isAttendanceReportTab('attendance' as any) || isAttendanceReportTab('attendanceCalendar' as any), false, 'take attendance and calendar are separate items');
if (failed) process.exit(1);
