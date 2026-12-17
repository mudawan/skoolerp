import { attendanceReportsTarget, isAttendanceReportTab } from '../../src/utils/attendanceNav';
import { isTabAllowedFor } from '../../src/utils/tabAccess';
import { buildLegacyAttendanceHtml } from '../../server/legacy-attendance';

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

const legacyHtml = buildLegacyAttendanceHtml();
eq(legacyHtml.includes('login-card-head'), false, 'legacy login portal omits redundant Sign In label above Username');
eq(legacyHtml.includes('id="mobile-server-status"'), true, 'legacy mobile bar includes server status indicator');
eq(legacyHtml.includes('id="desktop-server-status"'), true, 'legacy desktop header includes server status indicator');
eq(legacyHtml.includes('id="login-server-status"'), true, 'legacy login view includes server status indicator');
eq(legacyHtml.includes('id="offline-banner"'), true, 'legacy view includes offline alert banner');
eq(legacyHtml.includes("xhr.open('GET', '/api/health', true);"), true, 'legacy view polls /api/health via ES5 XMLHttpRequest');
eq(legacyHtml.includes("items.push({ id: 'calendar', label: 'Attendance Calendar' })"), true, 'legacy portal includes Attendance Calendar sidebar item');
eq(legacyHtml.includes("if (tabName === 'calendar') return hasPerm('attendance.manage');"), true, 'legacy portal gates Attendance Calendar on attendance.manage');
const scriptMatch = /<script>([\s\S]*)<\/script>/.exec(legacyHtml);
eq(Boolean(scriptMatch && scriptMatch[1]), true, 'legacy portal script block exists');
if (scriptMatch && scriptMatch[1]) {
  try {
    // Syntax check generated inline script cleanly
    new Function(scriptMatch[1]);
    console.log('ok legacy portal inline script parses cleanly');
  } catch (err) {
    failed++;
    console.error('FAIL legacy portal inline script syntax error:', err);
  }
}
if (failed) process.exit(1);
