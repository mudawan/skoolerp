import type { ActiveTab } from '../types';

/** Attendance pages that are reached from the single "Attendance Reports" sidebar item and a tab strip. */
export const ATTENDANCE_REPORT_TABS: ActiveTab[] = [
  'attendanceDay',
  'attendanceRegister',
  'attendanceAbsentees',
  'attendanceTrends',
  'attendanceStatement',
];

export const ATTENDANCE_REPORT_LABELS: Record<string, string> = {
  attendanceDay: 'Day Overview',
  attendanceRegister: 'Register',
  attendanceAbsentees: 'Frequent Absentees',
  attendanceTrends: 'Trends',
  attendanceStatement: 'Student Statement',
};

export const isAttendanceReportTab = (tab: ActiveTab): boolean => ATTENDANCE_REPORT_TABS.includes(tab);

/** Page the "Attendance Reports" sidebar item opens: the Register when allowed, otherwise the first allowed page. */
export function attendanceReportsTarget(allowed: (tab: ActiveTab) => boolean): ActiveTab | null {
  const order: ActiveTab[] = ['attendanceRegister', 'attendanceDay', 'attendanceAbsentees', 'attendanceTrends', 'attendanceStatement'];
  return order.find(allowed) ?? null;
}
