import type { ActiveTab } from '../types';

/**
 * The one place that says which permissions open which screen. The sidebar, the page guard in App.tsx and
 * the dashboard shortcuts all use it, so an item that is hidden is also blocked and never linked to.
 */
export function isTabAllowedFor(
  tab: ActiveTab,
  hasPermission: (code: string) => boolean,
  role: string | undefined
): boolean {
    switch (tab) {
      case 'dashboard':
        return hasPermission('dashboard.view');
      case 'students':
        return hasPermission('students.view');
      case 'families':
        return hasPermission('families.view');
      case 'classes':
        return hasPermission('classes.view');
      case 'vouchers':
        return hasPermission('fees.view');
      case 'collections':
        return hasPermission('fees.collect');
      case 'bankStatements':
        return hasPermission('fees.collect');
      case 'defaulters':
        return hasPermission('defaulters.view');
      case 'monthEnd':
        return (
          hasPermission('defaulters.manage') ||
          hasPermission('defaulters.view') ||
          hasPermission('settings.manage')
        );
      case 'voucherLayout':
      case 'feeDefaults':
      case 'voucherRules':
      case 'templates':
        // fees.view alone (e.g. an executive account) must not open the voucher settings.
        return (
          hasPermission('settings.view') ||
          hasPermission('settings.manage') ||
          hasPermission('fees.edit')
        );
      case 'transport':
        return hasPermission('transport.view');
      case 'attendance':
        return hasPermission('attendance.mark') || hasPermission('attendance.view');
      case 'attendanceDay':
        return (
          hasPermission('attendance.mark') ||
          hasPermission('attendance.view') ||
          hasPermission('attendance.report') ||
          hasPermission('attendance.manage')
        );
      case 'attendanceRegister':
      case 'attendanceAbsentees':
      case 'attendanceTrends':
      case 'attendanceStatement':
        return hasPermission('attendance.report') || hasPermission('attendance.manage');
      case 'attendanceCalendar':
        return hasPermission('attendance.manage');
      case 'reports':
        return hasPermission('fees.report');
      case 'audit':
        return hasPermission('audit.view');
      case 'settings':
      case 'profile':
        return hasPermission('settings.view') || hasPermission('settings.manage');
      case 'banks':
        return (
          hasPermission('settings.view') ||
          hasPermission('settings.manage') ||
          hasPermission('fees.edit')
        );
      case 'users':
        // Deliberately does NOT accept 'settings.manage' — that permission
        // must never grant access to user/permission management (this was
        // the exact settings.manage -> users.manage privilege escalation).
        return role === 'Admin' || hasPermission('users.manage');
      case 'appearance':
        return hasPermission('settings.view') || hasPermission('settings.manage');
      case 'database':
        // Deliberately does NOT accept 'settings.manage' — backup/restore
        // is a distinct, higher-risk capability gated by 'system.backup'.
        return role === 'Admin' || hasPermission('system.backup');
      case 'cleanup':
        return role === 'Admin' || hasPermission('system.cleanup');
      default:
        return true;
    }
}
