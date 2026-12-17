import { isTabAllowedFor } from '../utils/tabAccess';
import React, { useEffect, useState } from 'react';
import { ATTENDANCE_REPORT_TABS, attendanceReportsTarget } from '../utils/attendanceNav';
import { ActiveTab } from '../types';
import { useApp } from '../context/AppContext';
import { getMonthPickerWindow, mergeWithDataMonths } from '../utils/feeMath';
import { THEME_COLOR_PRESETS } from '../utils/themeConfig';
import { MonthPicker } from './MonthPicker';
import { useEscapeKey } from '../hooks/useEscapeKey';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building2,
  Bus,
  Calendar,
  CalendarCheck,
  ClipboardCheck,
  ListChecks,
  Table,
  UserX,
  TrendingUp,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Database,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Search,
  Settings,
  Shield,
  Sliders,
  Printer,
  Calculator,
  ChevronDown,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

export type ReportKind = 'feeCollection' | 'studentLedger' | 'outstanding' | 'writeOffs';

interface VerticalSidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  /** Currently selected Financial Reports sub-report (drives the highlighted sidebar sub-item). */
  reportType?: ReportKind;
  onSelectReport?: (type: ReportKind) => void;
}

export const VerticalSidebar: React.FC<VerticalSidebarProps> = ({
  activeTab,
  setActiveTab,
  mobileOpen,
  setMobileOpen,
  reportType,
  onSelectReport,
}) => {
  useEscapeKey(() => setMobileOpen(false), mobileOpen);
  const {
    institute,
    currentInstitution,
    currentUser,
    activeMonth,
    setActiveMonth,
    beforeMonthChange,
    vouchers,
    getMonthClosureStatus,
    logout,
    hasPermission,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    themeConfig,
  } = useApp();

  const preset = THEME_COLOR_PRESETS[themeConfig?.color || 'teal'] || THEME_COLOR_PRESETS.teal;
  const isLight = themeConfig?.sidebarTheme === 'light';

  const sidebarBgClass =
    themeConfig?.sidebarTheme === 'light'
      ? 'bg-white text-slate-800 border-slate-200 shadow-md'
      : themeConfig?.sidebarTheme === 'branded'
      ? themeConfig.color === 'teal'
        ? 'bg-[#042424] text-teal-50 border-teal-900/80'
        : themeConfig.color === 'navy'
        ? 'bg-[#081734] text-blue-50 border-blue-900/80'
        : themeConfig.color === 'indigo'
        ? 'bg-[#130f2c] text-indigo-50 border-indigo-950'
        : themeConfig.color === 'emerald'
        ? 'bg-[#022319] text-emerald-50 border-emerald-950'
        : themeConfig.color === 'amber'
        ? 'bg-[#241004] text-amber-50 border-amber-950'
        : themeConfig.color === 'rose'
        ? 'bg-[#240614] text-rose-50 border-rose-950'
        : 'bg-[#131416] text-zinc-50 border-zinc-800'
      : 'bg-slate-900 text-slate-100 border-slate-800';

  // The picker window alone doesn't mean data exists for those months, so it
  // must not feed the "Vouchers / Records Exist" indicator dot.
  const pickerWindowMonths = mergeWithDataMonths(
    getMonthPickerWindow(),
    vouchers.map((v) => v.month)
  );
  const monthsWithData = Array.from(new Set(vouchers.map((v) => v.month)));

  // Route month switches through the shared guard (SettingsView may veto while
  // it has unsaved template drafts open).
  const changeMonth = (next: string) => {
    if (!next || next === activeMonth) return;
    if (beforeMonthChange.current && beforeMonthChange.current(next)) return;
    setActiveMonth(next);
  };

  interface NavItemDef {
    id: ActiveTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number | string;
    /** Financial Reports sub-report this item opens (id stays 'reports'). */
    reportType?: ReportKind;
    /** Other pages that keep this item highlighted (several pages share one sidebar entry). */
    alsoActive?: ActiveTab[];
  }

  interface NavSectionDef {
    id: string;
    label: string;
    items: NavItemDef[];
  }

  const navSections: NavSectionDef[] = [
    {
      id: 'overview',
      label: 'Overview',
      items: [
        {
          id: 'dashboard',
          label: 'Dashboard',
          icon: LayoutDashboard,
        },
      ],
    },
    {
      id: 'academics',
      label: 'Directory & Academics',
      items: [
        {
          id: 'students',
          label: 'Students',
          icon: Users,
        },
        {
          id: 'studentSearch',
          label: 'Power Search',
          icon: Search,
        },
        {
          id: 'families',
          label: 'Families',
          icon: FolderKanban,
        },
        {
          id: 'classes',
          label: 'Classes & Sections',
          icon: BookOpen,
        },
        {
          id: 'transport',
          label: 'Transport Routes',
          icon: Bus,
        },
      ],
    },
    {
      id: 'attendance_ops',
      label: 'Attendance',
      items: [
        { id: 'attendance', label: 'Take Attendance', icon: ClipboardCheck },
        { id: 'attendanceRegister', label: 'Attendance Reports', icon: Table, alsoActive: ATTENDANCE_REPORT_TABS },
        { id: 'attendanceCalendar', label: 'Attendance Calendar', icon: CalendarDays },
      ],
    },
    {
      id: 'billing',
      label: 'Fee Operations',
      items: [
        {
          id: 'vouchers',
          label: 'Fee Vouchers',
          icon: FileText,
        },
        {
          id: 'templates',
          label: 'Fee Templates',
          icon: FileSpreadsheet,
        },
        {
          id: 'collections',
          label: 'Collections',
          icon: Receipt,
        },
        {
          id: 'bankStatements',
          label: 'Bank Statements',
          icon: Landmark,
        },
        {
          id: 'defaulters',
          label: 'Defaulters & Arrears',
          icon: AlertTriangle,
        },
        {
          id: 'monthEnd',
          label: 'Month End Wizard',
          icon: CalendarCheck,
        },
      ],
    },
    {
      id: 'financial_reports',
      label: 'Financial Reports',
      items: [
        { id: 'reports', label: 'Fee Collection', icon: BarChart3, reportType: 'feeCollection' },
        { id: 'reports', label: 'Student Ledger', icon: History, reportType: 'studentLedger' },
        { id: 'reports', label: 'Outstanding Arrears', icon: Users, reportType: 'outstanding' },
        { id: 'reports', label: 'Write-offs', icon: FileText, reportType: 'writeOffs' },
      ],
    },
    {
      id: 'system',
      label: 'Administration',
      items: [
        {
          id: 'profile',
          label: 'Campus Profile',
          icon: Building2,
        },
        {
          id: 'banks',
          label: 'Bank Accounts',
          icon: Landmark,
        },
        {
          id: 'users',
          label: 'Users & Permissions',
          icon: UserCheck,
          // Deliberately does NOT accept 'settings.manage' — see App.tsx's
          // matching route guard for why.
        },
        {
          id: 'appearance',
          label: 'Appearance & Theme',
          icon: Palette,
        },
        {
          id: 'database',
          label: 'Database & Backups',
          icon: Database,
          // Deliberately does NOT accept 'settings.manage' — backup/restore
          // is gated by the distinct 'system.backup' permission.
        },
        {
          id: 'audit',
          label: 'Audit Trail',
          icon: History,
        },
      ],
    },
    {
      id: 'voucher_config',
      label: 'Voucher Settings',
      items: [
        {
          id: 'voucherLayout',
          label: 'Voucher Print Layout',
          icon: Printer,
        },
        {
          id: 'feeDefaults',
          label: 'Fee Calculation Settings',
          icon: Calculator,
        },
        {
          id: 'voucherRules',
          label: 'Voucher Rules',
          icon: Sliders,
        },
      ],
    },
  ];

  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) =>
        [item.id, ...(item.alsoActive || [])].some((t) => isTabAllowedFor(t, hasPermission, currentUser?.role))
      ),
    }))
    .filter((section) => section.items.length > 0);

  // Collapsible groups: remembered per browser; opening a page re-opens its group.
  const isItemActive = (item: NavItemDef) =>
    item.reportType
      ? activeTab === 'reports' && (reportType || 'feeCollection') === item.reportType
      : activeTab === item.id || !!item.alsoActive?.includes(activeTab) || (activeTab === 'settings' && item.id === 'profile');

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('sidebar.collapsedGroups') || '{}') || {};
    } catch {
      return {};
    }
  });
  const saveCollapsed = (next: Record<string, boolean>) => {
    try { localStorage.setItem('sidebar.collapsedGroups', JSON.stringify(next)); } catch { /* ignore */ }
  };
  const toggleGroup = (id: string) =>
    setCollapsedGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveCollapsed(next);
      return next;
    });
  useEffect(() => {
    const holder = visibleSections.find((sec) => sec.items.some(isItemActive));
    if (holder && collapsedGroups[holder.id]) {
      setCollapsedGroups((prev) => {
        const next = { ...prev, [holder.id]: false };
        saveCollapsed(next);
        return next;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, reportType]);

  const handleNavClick = (tabId: ActiveTab) => {
    setActiveTab(tabId);
    setMobileOpen(false);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs md:hidden"
        />
      )}

      {/* Sidebar Container */}
      <aside
        id="app-sidebar"
        className={`fixed top-0 bottom-0 left-0 ${
          mobileOpen ? 'z-50' : 'z-40'
        } flex flex-col ${sidebarBgClass} transition-all duration-300 ease-in-out print:hidden ${
          // Mobile state: slide in / out
          mobileOpen
            ? 'translate-x-0 w-72 shadow-2xl'
            : '-translate-x-full md:translate-x-0'
        } ${
          // Desktop collapsed vs expanded
          isSidebarCollapsed ? 'md:w-20' : 'md:w-64'
        }`}
      >
        {/* Sidebar Header: School Logo & Title */}
        <div
          className={`relative flex items-center ${
            isSidebarCollapsed && !mobileOpen ? 'justify-center px-2 py-3.5' : 'justify-between p-4'
          } border-b ${isLight ? 'border-slate-200' : 'border-slate-800/80'} shrink-0 min-h-[68px]`}
        >
          <div
            onClick={() => {
              if (isSidebarCollapsed && !mobileOpen) {
                setIsSidebarCollapsed(false);
              }
            }}
            className={`flex items-center gap-3 min-w-0 ${
              isSidebarCollapsed && !mobileOpen ? 'cursor-pointer' : ''
            }`}
            title={isSidebarCollapsed && !mobileOpen ? 'Click to expand sidebar' : undefined}
          >
            <div
              style={{ backgroundColor: preset.primaryColor }}
              className={`w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-xl shadow-md overflow-hidden shrink-0 transition-transform ${
                isSidebarCollapsed && !mobileOpen ? 'hover:scale-105 ring-1 ring-white/20' : ''
              }`}
            >
              {institute.logoUrl ? (
                <img
                  src={institute.logoUrl}
                  alt={institute.name}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              ) : (
                <Building2 className="w-5 h-5 text-white" />
              )}
            </div>

            {(!isSidebarCollapsed || mobileOpen) && (
              <div className="min-w-0 leading-tight">
                <h1 className={`text-sm font-bold tracking-tight truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  {currentInstitution?.name || institute.name}
                </h1>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className={`font-mono text-[9px] uppercase font-bold px-1.5 py-0.2 rounded border shrink-0 ${
                    isLight
                      ? 'bg-teal-50 text-teal-700 border-teal-200'
                      : 'bg-teal-950 text-teal-300 border-teal-800'
                  }`}>
                    {currentInstitution?.code || institute.code || 'SYS'}
                  </span>
                  <p className={`text-[10px] truncate ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                    {institute.regNo || 'Fee Portal'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Close Button */}
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className={`md:hidden p-1.5 rounded-lg cursor-pointer ${
              isLight ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <X className="w-5 h-5" />
          </button>

          {/* Desktop Collapse Button (Shown when sidebar is expanded) */}
          {(!isSidebarCollapsed || mobileOpen) && (
            <button
              type="button"
              id="btn-collapse-sidebar"
              onClick={() => setIsSidebarCollapsed(true)}
              title="Collapse Sidebar"
              className={`hidden md:flex items-center justify-center w-8 h-8 rounded-lg border shadow-xs transition cursor-pointer shrink-0 ${
                isLight ? 'bg-white border-slate-300 text-slate-700 hover:text-teal-700 hover:border-teal-500 hover:bg-teal-50' : 'bg-slate-800 border-slate-600 text-slate-100 hover:text-teal-300 hover:border-teal-400'
              }`}
            >
              <ChevronLeft className="w-5 h-5" strokeWidth={2.75} />
            </button>
          )}

          {/* Desktop Expand Button (Floating edge toggle when collapsed - clean separation from school icon) */}
          {isSidebarCollapsed && !mobileOpen && (
            <button
              type="button"
              id="btn-expand-sidebar"
              onClick={() => setIsSidebarCollapsed(false)}
              title="Expand Sidebar"
              className={`hidden md:flex absolute -right-3.5 top-1/2 -translate-y-1/2 z-50 w-7 h-7 rounded-full border shadow-md items-center justify-center transition-all cursor-pointer ${
                isLight
                  ? 'bg-white border-slate-300 text-slate-700 hover:text-teal-600 hover:border-teal-500 hover:scale-110 shadow-slate-200'
                  : 'bg-slate-800 border-slate-600 text-slate-200 hover:text-teal-400 hover:border-teal-400 hover:scale-110 shadow-black/60'
              }`}
            >
              <ChevronRight className="w-5 h-5" strokeWidth={2.75} />
            </button>
          )}
        </div>

        {/* Working Month Selector in Sidebar */}
        {(!isSidebarCollapsed || mobileOpen) ? (
          <div className={`px-3.5 py-3 border-b shrink-0 ${isLight ? 'border-slate-200 bg-slate-50/70' : 'border-slate-800/80 bg-slate-950/40'}`}>
            <span className={`text-[10px] font-bold uppercase tracking-wider block mb-1.5 px-1 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              Active Billing Month
            </span>
            <MonthPicker
              value={activeMonth}
              onChange={changeMonth}
              availableMonths={monthsWithData}
              closedMonths={pickerWindowMonths.filter((m) => getMonthClosureStatus(m).isClosed)}
              themeColor={themeConfig?.color || 'teal'}
              isLight={isLight}
              className="w-full"
              idPrefix="sidebar-month-picker"
              align="left"
            />
          </div>
        ) : (
          <div className={`py-2.5 px-2 flex justify-center border-b shrink-0 ${isLight ? 'border-slate-200 bg-slate-50' : 'border-slate-800/80 bg-slate-950/40'}`}>
            <MonthPicker
              value={activeMonth}
              onChange={changeMonth}
              availableMonths={monthsWithData}
              closedMonths={pickerWindowMonths.filter((m) => getMonthClosureStatus(m).isClosed)}
              themeColor={themeConfig?.color || 'teal'}
              isLight={isLight}
              variant="icon"
              idPrefix="sidebar-collapsed-month-picker"
              align="left"
            />
          </div>
        )}

        {/* Navigation Items Links with Group Boundaries */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-3 sidebar-scrollbar">
          {visibleSections.map((section, sIdx) => {
            const isCollapsed = isSidebarCollapsed && !mobileOpen;
            const groupHasActive = section.items.some(isItemActive);
            const groupCollapsed = !isCollapsed && !!collapsedGroups[section.id];

            return (
              <div key={section.id} className="space-y-0.5">
                {/* Group header (expanded sidebar) or subtle divider (icon-only sidebar) */}
                {!isCollapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(section.id)}
                    aria-expanded={!groupCollapsed}
                    className={`w-full flex items-center gap-1.5 pl-1.5 pr-2 pt-1 pb-1 rounded-md select-none cursor-pointer transition-colors ${
                      isLight ? 'hover:bg-slate-100' : 'hover:bg-slate-800/60'
                    }`}
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                        groupCollapsed ? '-rotate-90' : ''
                      } ${isLight ? 'text-slate-500' : 'text-slate-400'}`}
                    />
                    <span
                      className={`text-[11px] font-extrabold tracking-wider uppercase truncate text-left flex-1 ${
                        isLight ? 'text-slate-700' : 'text-slate-100'
                      }`}
                    >
                      {section.label}
                    </span>
                    {groupHasActive && (
                      <span className={`w-1 h-3.5 rounded-full shrink-0 ${preset.activeNavBg}`} aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  sIdx > 0 && (
                    <div
                      className={`my-2 mx-1 border-t ${
                        isLight ? 'border-slate-200' : 'border-slate-800'
                      }`}
                    />
                  )
                )}

                {/* Group items: indented under a thin guide line */}
                <div
                  className={`space-y-0.5 ${
                    isCollapsed
                      ? ''
                      : `ml-[13px] pl-2 border-l ${isLight ? 'border-slate-200' : 'border-slate-700/70'} ${
                          groupCollapsed ? 'hidden' : ''
                        }`
                  }`}
                >
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = isItemActive(item);

                    return (
                      <button
                        key={`${item.id}-${item.reportType || ''}`}
                        type="button"
                        onClick={() => {
                          if (item.reportType && onSelectReport) {
                            onSelectReport(item.reportType);
                            setMobileOpen(false);
                          } else {
                            handleNavClick(
                              item.alsoActive
                                ? attendanceReportsTarget((t) => isTabAllowedFor(t, hasPermission, currentUser?.role)) || item.id
                                : item.id
                            );
                          }
                        }}
                        title={isCollapsed ? `${section.label}: ${item.label}` : undefined}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer group relative ${
                          isActive
                            ? `${preset.activeNavBg} text-white shadow-md ${preset.activeNavGlow} font-bold`
                            : isLight
                            ? 'text-slate-600 hover:text-slate-950 hover:bg-slate-100'
                            : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                        } ${isCollapsed ? 'justify-center px-2' : 'justify-between'}`}
                      >
                        <div
                          className={`flex items-center gap-2.5 min-w-0 ${
                            isCollapsed ? 'justify-center' : ''
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 transition-transform group-hover:scale-110 ${
                              isActive
                                ? 'text-white'
                                : isLight
                                ? 'text-slate-400 group-hover:text-slate-900'
                                : 'text-slate-400 group-hover:text-slate-200'
                            }`}
                          />
                          {!isCollapsed && <span className="truncate">{item.label}</span>}
                        </div>

                        {!isCollapsed && item.badge !== undefined && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                              isActive
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}

                        {/* Badge Dot when collapsed */}
                        {isCollapsed && item.badge !== undefined && (
                          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-slate-900" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer: User Profile & Role Info */}
        <div className={`p-3 border-t shrink-0 ${isLight ? 'border-slate-200 bg-slate-50' : 'border-slate-800 bg-slate-950/50'}`}>
          {(!isSidebarCollapsed || mobileOpen) ? (
            <div className="space-y-2">
              <div className={`flex items-center justify-between gap-2 p-2 rounded-xl border ${
                isLight ? 'bg-white border-slate-200 shadow-2xs' : 'bg-slate-800/70 border-slate-700/60'
              }`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`relative flex items-center justify-center w-8 h-8 rounded-lg border text-emerald-400 shrink-0 ${
                    isLight ? 'bg-slate-100 border-slate-200 text-emerald-600' : 'bg-slate-700 border-slate-600'
                  }`}>
                    <UserCheck className="w-4 h-4" />
                    <span className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ${isLight ? 'ring-white' : 'ring-slate-800'}`} />
                  </div>
                  <div className="min-w-0">
                    <span className={`block text-xs font-bold truncate ${isLight ? 'text-slate-900' : 'text-slate-200'}`}>
                      {currentUser.name}
                    </span>
                    <span className={`block text-[10px] truncate ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                      @{currentUser.username}
                    </span>
                  </div>
                </div>

                <div
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border shrink-0 ${
                    currentUser.role === 'Admin'
                      ? isLight
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : currentUser.role === 'Accountant'
                      ? `${preset.sampleBadgeClass}`
                      : currentUser.role === 'Custom'
                      ? isLight
                        ? 'bg-indigo-100 text-indigo-800 border-indigo-300'
                        : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                      : isLight
                      ? 'bg-slate-100 text-slate-800 border-slate-300'
                      : 'bg-slate-700/60 text-slate-200 border-slate-600/60'
                  }`}
                >
                  {currentUser.role}
                </div>
              </div>

              <button
                onClick={logout}
                className={`w-full flex items-center justify-center gap-2 py-2 px-3 border rounded-xl text-xs font-bold transition cursor-pointer ${
                  isLight
                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 hover:border-rose-300'
                    : 'bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border-rose-800/50'
                }`}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div
                title={`${currentUser.name} (${currentUser.role})`}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center ${
                  isLight ? 'bg-white border-slate-200 text-emerald-600' : 'bg-slate-800 border-slate-700 text-emerald-400'
                }`}
              >
                <UserCheck className="w-4 h-4" />
              </div>
              <button
                onClick={logout}
                title="Sign Out"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                  isLight
                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 hover:border-rose-300'
                    : 'bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border-rose-800/50'
                }`}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
