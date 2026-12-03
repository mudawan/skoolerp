import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarOff, CalendarDays, Search, X, Check, ClipboardCheck, Copy, FileText, Download, Loader2, Trash2, Filter, Plus, Lock, Unlock } from 'lucide-react';
import { DatePicker } from './DatePicker';
import { MonthPicker } from './MonthPicker';
import { ConfirmModal } from './ConfirmModal';
import { useApp } from '../context/AppContext';
import type { ActiveTab } from '../types';
import { isTabAllowedFor } from '../utils/tabAccess';
import { ATTENDANCE_REPORT_LABELS, ATTENDANCE_REPORT_TABS, isAttendanceReportTab } from '../utils/attendanceNav';
import { attendanceApi } from '../services/apiSync';
import { downloadCsv } from '../utils/csv';
import { THEME_COLOR_PRESETS } from '../utils/themeConfig';
import { exportAttendanceRegisterPdf, exportAttendanceStatementPdf, exportDailyAttendanceReportPdf } from '../utils/pdfGenerator';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_MARK_WINDOW_DAYS,
  attendancePercent,
  buildRegisterRows,
  monthDays,
  makeCalendar,
  weekdayOf,
  workingDaySummaryForDays,
  datesBetween,
  WEEKDAY_NAMES,
  HOLIDAY_TYPES,
  type AttendanceStatus,
} from '../utils/attendance';

type Tab = 'mark' | 'today' | 'register' | 'absentees' | 'trends' | 'statement' | 'calendar';
type SheetStudent = { id: string; regNo: string; name: string; fatherName?: string; startFrom?: string | null; notStarted?: boolean; status: AttendanceStatus | null; remark: string };

const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const shiftDay = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const STATUS_STYLE: Record<AttendanceStatus, { on: string; label: string; short: string }> = {
  Present: { on: 'bg-emerald-600 text-white border-emerald-600', label: 'P', short: 'Present' },
  Absent: { on: 'bg-rose-600 text-white border-rose-600', label: 'A', short: 'Absent' },
  Late: { on: 'bg-amber-500 text-white border-amber-500', label: 'L', short: 'Late' },
  Leave: { on: 'bg-sky-600 text-white border-sky-600', label: 'V', short: 'Leave' },
};

const SECTION_TAB: Record<string, Tab> = {
  attendance: 'mark',
  attendanceDay: 'today',
  attendanceRegister: 'register',
  attendanceAbsentees: 'absentees',
  attendanceTrends: 'trends',
  attendanceStatement: 'statement',
  attendanceCalendar: 'calendar',
};
const TAB_SECTION: Record<Tab, ActiveTab> = {
  mark: 'attendance',
  today: 'attendanceDay',
  register: 'attendanceRegister',
  absentees: 'attendanceAbsentees',
  trends: 'attendanceTrends',
  statement: 'attendanceStatement',
  calendar: 'attendanceCalendar',
};
const TAB_META: Record<Tab, { title: string; subtitle: string }> = {
  mark: { title: 'Take Attendance', subtitle: 'Mark each class present, absent, late or on leave and save the whole class at once.' },
  today: { title: 'Day Overview', subtitle: 'See which classes have taken attendance on a day, with totals per class.' },
  register: { title: 'Attendance Register', subtitle: 'Day-by-day register of a class for a month or any date range, with totals and percentage.' },
  absentees: { title: 'Frequent Absentees', subtitle: 'Students with the most absences, or the longest runs of absences in a row.' },
  trends: { title: 'Attendance Trends', subtitle: 'Attendance percentage by week or month, for the whole school or one class.' },
  statement: { title: 'Student Attendance Statement', subtitle: 'A single student\'s attendance for any period, with a printable statement for parents.' },
  calendar: { title: 'Attendance Calendar', subtitle: 'Weekly off days, holidays and special working days.' },
};

export const AttendanceView: React.FC<{ section: ActiveTab; onNavigate: (tab: ActiveTab) => void }> = ({ section, onNavigate }) => {
  const { hasPermission, currentUser, institute, bankAccounts, students, classes, themeConfig } = useApp();
  const canMark = hasPermission('attendance.mark');
  const canReport = hasPermission('attendance.report') || hasPermission('attendance.manage');
  const canManage = hasPermission('attendance.manage');
  const canEditPast = hasPermission('attendance.edit');

  const tab: Tab = SECTION_TAB[section] || 'mark';
  const setTab = (t: Tab) => onNavigate(TAB_SECTION[t]);

  const [classList, setClassList] = useState<{ id: string; name: string; activeStudents: number }[]>([]);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(isoToday());
  const [error, setError] = useState('');

  useEffect(() => {
    void attendanceApi.classes().then((c) => {
      setClassList(c);
      if (c.length) setClassId((cur) => cur || c[0].id);
    }).catch((e) => setError(e.message));
  }, []);

  const className = (id: string) => classList.find((c) => c.id === id)?.name || id;

  // ---------------- Take attendance ----------------
  const [sheet, setSheet] = useState<any>(null);
  const [marks, setMarks] = useState<Record<string, { status: AttendanceStatus; remark: string }>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [dirty, setDirty] = useState(false);
  const [studentFilter, setStudentFilter] = useState('');

  const today = isoToday();
  const earliestOpen = shiftDay(today, -ATTENDANCE_MARK_WINDOW_DAYS);
  const dateLocked = canMark && !canEditPast && date < earliestOpen;
  const dateFuture = date > shiftDay(today, 1);

  const loadSheet = useCallback(async () => {
    if (!classId || !date) return;
    setLoading(true);
    setError('');
    setNotice('');
    setStudentFilter('');
    try {
      const s = await attendanceApi.sheet(classId, date);
      setSheet(s);
      const m: Record<string, { status: AttendanceStatus; remark: string }> = {};
      (s.students as SheetStudent[]).filter((st) => !st.notStarted).forEach((st) => {
        m[st.id] = { status: st.status || 'Present', remark: st.remark || '' };
      });
      setMarks(m);
      setDirty(false);
    } catch (e: any) {
      setSheet(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [classId, date]);

  useEffect(() => {
    if (tab === 'mark') void loadSheet();
  }, [tab, loadSheet]);

  const setStatus = (id: string, status: AttendanceStatus) => {
    setMarks((p) => ({ ...p, [id]: { ...p[id], status } }));
    setDirty(true);
  };
  const setRemark = (id: string, remark: string) => {
    setMarks((p) => ({ ...p, [id]: { ...p[id], remark } }));
    setDirty(true);
  };
  const counts = useMemo(() => {
    const c = { Present: 0, Absent: 0, Late: 0, Leave: 0 } as Record<string, number>;
    Object.values(marks).forEach((m) => c[m.status]++);
    return c;
  }, [marks]);

  const save = async () => {
    if (!sheet) return;
    setSaving(true);
    setError('');
    try {
      const out = await attendanceApi.save(classId, date, Object.entries(marks).map(([studentId, m]) => ({ studentId, status: m.status, remark: m.remark })));
      setNotice(`Saved: ${out.counts.Present} present, ${out.counts.Absent} absent, ${out.counts.Late} late, ${out.counts.Leave} leave.`);
      await loadSheet();
      setNotice(`Saved: ${out.counts.Present} present, ${out.counts.Absent} absent, ${out.counts.Late} late, ${out.counts.Leave} leave.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const clearDay = async () => {
    setClearDayAsk(false);
    try {
      await attendanceApi.clear(classId, date);
      await loadSheet();
      setNotice('Attendance cleared for this day.');
    } catch (e: any) {
      setError(e.message);
    }
  };

  // ---------------- Day overview ----------------
  const [dayData, setDayData] = useState<any>(null);
  useEffect(() => {
    if (tab !== 'today') return;
    setError('');
    void attendanceApi.day(date).then(setDayData).catch((e) => setError(e.message));
  }, [tab, date]);

  // ---------------- Missed days (shared by the day overview and the take-attendance warning) ----------------
  const [missed, setMissed] = useState<{ date: string; classId: string; className: string }[]>([]);
  const loadMissed = useCallback(() => {
    void attendanceApi.missed(shiftDay(isoToday(), -14), shiftDay(isoToday(), -1)).then((r) => setMissed(r.missed)).catch(() => setMissed([]));
  }, []);
  useEffect(() => {
    if (tab === 'today' || tab === 'mark') loadMissed();
  }, [tab, loadMissed, notice]);

  // ---------------- Register ----------------
  const [month, setMonth] = useState(isoToday().slice(0, 7));
  const [regMode, setRegMode] = useState<'month' | 'range'>('month');
  const [regFrom, setRegFrom] = useState(shiftDay(isoToday(), -13));
  const [regTo, setRegTo] = useState(isoToday());
  const [reg, setReg] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (tab !== 'register' || !classId) return;
    setError('');
    if (regMode === 'range' && (regFrom > regTo || datesBetween(regFrom, regTo, 63).length > 62)) {
      setReg(null);
      setError(regFrom > regTo ? 'The start date is after the end date.' : 'A register can cover at most 62 days.');
      return;
    }
    void attendanceApi.register(classId, regMode === 'month' ? { month } : { from: regFrom, to: regTo }).then(setReg).catch((e) => { setReg(null); setError(e.message); });
  }, [tab, classId, month, regMode, regFrom, regTo]);
  const regRows = useMemo(() => (reg ? buildRegisterRows(reg) : []), [reg]);
  const regDays = useMemo(() => (reg ? datesBetween(reg.from, reg.to, 63) : []), [reg]);
  const regLabel = reg ? (reg.month || `${reg.from}_to_${reg.to}`) : month;
  const regCal = useMemo(() => (reg ? makeCalendar({ offDays: reg.offDays, holidays: reg.holidays, workingDays: reg.workingDays }) : null), [reg]);
  const regSummary = useMemo(
    () => (reg && regCal ? workingDaySummaryForDays(regDays.filter((d) => !reg.startDate || d >= reg.startDate), regCal, reg.daysTaken, reg.today) : null),
    [reg, regCal, regDays]
  );
  /** True for a day before the student's (or the school's) attendance start: shown as '-' and never counted. */
  const beforeStart = (r: { student: { startFrom?: string | null } }, d: string) => !!r.student.startFrom && d < r.student.startFrom;
  const letter = (s?: string) => (s ? STATUS_STYLE[s as AttendanceStatus]?.label || '' : '');
  /** 'H' holiday, 'W' weekly off, '' open. */
  const closedMark = (d: string) => {
    const k = regCal?.kind(d);
    return k === 'holiday' ? 'H' : k === 'weekly-off' ? 'W' : '';
  };
  const regTable = () => {
    const days = regDays;
    const headers = ['Reg #', 'Student', ...days.map((d) => String(Number(d.slice(8)))), 'Present', 'Late', 'Absent', 'Leave', '%'];
    const body = regRows.map((r) => [
      r.student.regNo, r.student.name,
      ...days.map((d) => closedMark(d) || (beforeStart(r, d) ? '-' : letter(r.cells[d]))),
      r.counts.present, r.counts.late, r.counts.absent, r.counts.leave,
      r.percent == null ? '' : `${r.percent}`,
    ]);
    return { headers, body, days };
  };
  const copyRegister = async () => {
    const t = regTable();
    await navigator.clipboard.writeText([t.headers, ...t.body].map((r) => r.join('\t')).join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const csvRegister = () => {
    const t = regTable();
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    downloadCsv(`Attendance_${className(classId)}_${regLabel}.csv`.replace(/\s+/g, '_'), '﻿' + [t.headers, ...t.body].map((r) => r.map(q).join(',')).join('\n'));
  };
  const pdfRegister = async () => {
    const t = regTable();
    await exportAttendanceRegisterPdf(
      {
        title: `Attendance Register - ${className(classId)}`,
        subtitle: `${reg?.month ? `Month: ${reg.month}` : `Period: ${reg?.from} to ${reg?.to}`}${regSummary ? `   |   Working days: ${regSummary.workingDays}, attendance taken: ${regSummary.taken}, missed: ${regSummary.missed.length}` : ''}`,
        days: t.days,
        closed: Object.fromEntries(t.days.filter((d) => closedMark(d)).map((d) => [d, closedMark(d)])),
        rows: regRows.map((r) => ({
          regNo: r.student.regNo, name: r.student.name,
          cells: Object.fromEntries(t.days.map((d) => [d, closedMark(d) ? '' : beforeStart(r, d) ? '-' : r.cells[d] || ''])),
          present: r.counts.present, late: r.counts.late, absent: r.counts.absent, leave: r.counts.leave,
          percent: r.percent == null ? '-' : `${r.percent}%`,
        })),
      },
      { institute, bankAccounts, students, classes, themeColor: THEME_COLOR_PRESETS[themeConfig?.color]?.primaryColor },
      `Attendance_${className(classId)}_${regLabel}.pdf`.replace(/\s+/g, '_')
    );
  };

  // ---------------- Frequent absentees ----------------
  const [from, setFrom] = useState(shiftDay(isoToday(), -29));
  const [to, setTo] = useState(isoToday());
  const [minAbs, setMinAbs] = useState(3);
  const [absMode, setAbsMode] = useState<'total' | 'streak'>('total');
  const [absRows, setAbsRows] = useState<any[]>([]);
  useEffect(() => {
    if (tab !== 'absentees') return;
    setError('');
    void attendanceApi.summary({ from, to, streaks: true }).then(setAbsRows).catch((e) => setError(e.message));
  }, [tab, from, to]);
  const frequent = useMemo(
    () => absRows
      .filter((r) => (absMode === 'total' ? r.absent : r.longestStreak) >= minAbs)
      .sort((a, b) => (absMode === 'total' ? b.absent - a.absent : b.longestStreak - a.longestStreak) || b.absent - a.absent),
    [absRows, minAbs, absMode]
  );

  // ---------------- Trends ----------------
  const [trFrom, setTrFrom] = useState(shiftDay(isoToday(), -83));
  const [trTo, setTrTo] = useState(isoToday());
  const [trClass, setTrClass] = useState('');
  const [trBy, setTrBy] = useState<'week' | 'month'>('week');
  const [trend, setTrend] = useState<any[]>([]);
  useEffect(() => {
    if (tab !== 'trends') return;
    setError('');
    void attendanceApi.trend({ from: trFrom, to: trTo, classId: trClass || undefined, by: trBy }).then(setTrend).catch((e) => { setTrend([]); setError(e.message); });
  }, [tab, trFrom, trTo, trClass, trBy]);

  // ---------------- Student statement ----------------
  const [stQuery, setStQuery] = useState('');
  const [stResults, setStResults] = useState<any[]>([]);
  const [stPick, setStPick] = useState<any>(null);
  const [stFrom, setStFrom] = useState(`${isoToday().slice(0, 4)}-01-01`);
  const [stTo, setStTo] = useState(isoToday());
  const [stData, setStData] = useState<any>(null);
  useEffect(() => {
    if (tab !== 'statement' || stQuery.trim().length < 2 || stPick) { setStResults([]); return; }
    const h = setTimeout(() => { void attendanceApi.searchStudents(stQuery).then(setStResults).catch(() => setStResults([])); }, 250);
    return () => clearTimeout(h);
  }, [tab, stQuery, stPick]);
  useEffect(() => {
    if (tab !== 'statement' || !stPick) { setStData(null); return; }
    setError('');
    void attendanceApi.statement(stPick.id, stFrom, stTo).then(setStData).catch((e) => { setStData(null); setError(e.message); });
  }, [tab, stPick, stFrom, stTo]);
  const pdfContext = () => ({ institute, bankAccounts, students, classes, themeColor: THEME_COLOR_PRESETS[themeConfig?.color]?.primaryColor });

  // ---------------- Calendar (weekly off days, holidays, special working days) ----------------
  const [calMonth, setCalMonth] = useState(isoToday().slice(0, 7));
  const [calData, setCalData] = useState<any>(null);
  const [selDay, setSelDay] = useState(isoToday());
  const [dayName, setDayName] = useState('');
  const [dayType, setDayType] = useState<string>('School');
  const [rFrom, setRFrom] = useState(isoToday());
  const [rTo, setRTo] = useState(isoToday());
  const [rName, setRName] = useState('');
  const [rType, setRType] = useState<string>('School');
  const [offDraft, setOffDraft] = useState<number[]>([0]);
  const [offTouched, setOffTouched] = useState(false);
  const [locks, setLocks] = useState<{ month: string; lockedByName: string; lockedAt: string }[]>([]);
  const [startDraft, setStartDraft] = useState<string>('');
  const [startTouched, setStartTouched] = useState(false);
  const loadCal = useCallback(() => {
    return Promise.all([attendanceApi.calendar(`${calMonth}-01`, `${calMonth}-${String(new Date(Date.UTC(Number(calMonth.slice(0, 4)), Number(calMonth.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`), attendanceApi.locks()]).then(([c, l]) => {
      setCalData(c);
      setLocks(l);
      setOffDraft((cur) => (offTouched ? cur : c.offDays));
      setStartDraft((cur) => (startTouched ? cur : c.startDate || ''));
    });
  }, [calMonth, offTouched, startTouched]);
  useEffect(() => {
    if (tab === 'calendar') void loadCal().catch((e) => setError(e.message));
  }, [tab, loadCal]);
  const runCal = async (fn: () => Promise<any>, okMsg?: string) => {
    setError('');
    setNotice('');
    try {
      await fn();
      await loadCal();
      if (okMsg) setNotice(okMsg);
    } catch (e: any) {
      setError(e.message);
    }
  };
  // One line per holiday: consecutive days with the same name and type are shown as a single range.
  const [holidayToRemove, setHolidayToRemove] = useState<{ from: string; to: string; name: string; count: number } | null>(null);
  const [clearDayAsk, setClearDayAsk] = useState(false);
  const holidayGroups = useMemo(() => {
    const sorted = [...(calData?.holidays || [])].sort((x: any, y: any) => (x.date < y.date ? -1 : 1));
    const out: { from: string; to: string; name: string; type: string; count: number }[] = [];
    for (const h of sorted as any[]) {
      const last = out[out.length - 1];
      if (last && last.name === h.name && last.type === h.type && shiftDay(last.to, 1) === h.date) {
        last.to = h.date;
        last.count += 1;
      } else out.push({ from: h.date, to: h.date, name: h.name, type: h.type, count: 1 });
    }
    return out;
  }, [calData]);
  const calKind = useMemo(
    () => makeCalendar({ offDays: calData?.offDays, holidays: (calData?.holidays || []).map((h: any) => h.date), workingDays: (calData?.workingDays || []).map((w: any) => w.date) }),
    [calData]
  );
  const holidayOn = (d: string) => (calData?.holidays || []).find((h: any) => h.date === d);
  const workingOn = (d: string) => (calData?.workingDays || []).find((w: any) => w.date === d);

  const themeKey = (themeConfig?.color || 'teal') as keyof typeof THEME_COLOR_PRESETS;
  const preset = THEME_COLOR_PRESETS[themeKey] || THEME_COLOR_PRESETS.teal;

  // Same look as the rest of the app (compare "Register Student" / "Save Family" and their Cancel buttons).
  const btn = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
  const primaryBtn = 'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed hover:brightness-90';
  const primaryStyle = { background: preset.primaryColor };
  const fieldWrap = 'flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 text-xs';
  const fieldLabel = 'text-slate-500 font-semibold text-[11px]';
  const textInput = 'bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition shadow-2xs';
  const th = 'p-3';
  const panel = 'bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden';
  const bar = 'p-4 bg-white border-b border-slate-200/80 flex flex-wrap items-center gap-3';

  const classPicker = (
    <div className={fieldWrap}>
      <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      <span className={fieldLabel}>Class:</span>
      <select value={classId} onChange={(e) => setClassId(e.target.value)} className="bg-transparent font-bold text-slate-800 text-xs focus:outline-none cursor-pointer pr-1">
        {classList.map((c) => (
          <option key={c.id} value={c.id}>{c.name} ({c.activeStudents})</option>
        ))}
      </select>
    </div>
  );
  const dateField = (value: string, onChange: (v: string) => void, label = 'Date') => (
    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-semibold">
      {label}:
      <DatePicker value={value} onChange={onChange} themeColor={themeKey} allowClear={false} size="sm" className="w-36" maxDate={shiftDay(today, 1)} />
    </div>
  );
  const chip = (cls: string, text: string) => (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${cls}`}>{text}</span>
  );
  const headCell = 'bg-slate-100/80 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]';
  const monthLockedForMe = !!sheet?.monthLocked && !canManage;
  const canEditSheet = canMark && !dateLocked && !dateFuture && !monthLockedForMe && !sheet?.beforeStart;
  const visibleStudents: SheetStudent[] = useMemo(() => {
    const q = studentFilter.trim().toLowerCase();
    const all = (sheet?.students || []) as SheetStudent[];
    return q ? all.filter((st) => `${st.name} ${st.regNo}`.toLowerCase().includes(q)) : all;
  }, [sheet, studentFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-6">
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ClipboardCheck className="w-6 h-6" style={{ color: preset.primaryColor }} />
            {tab === 'mark' && !canMark ? 'View Attendance' : TAB_META[tab].title}
          </h2>
          <p className="text-xs text-slate-500 mt-1">{TAB_META[tab].subtitle}</p>
        </div>
        {isAttendanceReportTab(section) && ATTENDANCE_REPORT_TABS.filter((t) => isTabAllowedFor(t, hasPermission, currentUser?.role)).length > 1 && (
          <div className="flex items-center gap-1.5 px-6 pb-3 overflow-x-auto border-t border-slate-100 pt-3">
            {ATTENDANCE_REPORT_TABS.filter((t) => isTabAllowedFor(t, hasPermission, currentUser?.role)).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => onNavigate(t)}
                className={`px-3 h-[34px] rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer border ${
                  section === t
                    ? 'text-white border-transparent shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
                style={section === t ? { background: preset.primaryColor } : undefined}
              >
                {ATTENDANCE_REPORT_LABELS[t]}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 text-rose-700 px-4 py-2.5 text-xs font-semibold">{error}</div>}

      {tab === 'mark' && (
        <div className={panel}>
          <div className="h-1.5 w-full" style={{ background: `linear-gradient(90deg, ${preset.primaryColor} 0%, ${preset.hoverColor} 100%)` }} />
          <div className={bar}>
            {classPicker}
            {dateField(date, setDate)}
            {sheet && !sheet.closed && sheet.students.length > 0 && (
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={studentFilter}
                  onChange={(e) => setStudentFilter(e.target.value)}
                  placeholder="Search student by name or reg #"
                  className="w-full pl-8 pr-8 py-2 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition shadow-2xs"
                />
                {studentFilter && (
                  <button type="button" onClick={() => setStudentFilter('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                )}
              </div>
            )}
            {sheet && !sheet.closed && (
              <div className="flex items-center gap-1.5 flex-wrap ml-auto">
                {chip('bg-emerald-50 text-emerald-700 border-emerald-200', `Present ${counts.Present}`)}
                {chip('bg-rose-50 text-rose-700 border-rose-200', `Absent ${counts.Absent}`)}
                {chip('bg-amber-50 text-amber-700 border-amber-200', `Late ${counts.Late}`)}
                {chip('bg-sky-50 text-sky-700 border-sky-200', `Leave ${counts.Leave}`)}
                {canEditSheet && canManage && sheet.taken && (
                  <button className={`${btn} text-rose-600`} onClick={() => setClearDayAsk(true)}><Trash2 className="w-3.5 h-3.5" /> Clear this day</button>
                )}
              </div>
            )}
          </div>

          {loading && <div className="p-4 flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>}
          {sheet?.closed && (
            <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
              <CalendarOff className="w-4 h-4" /> {sheet.closed.kind === 'holiday' ? `Holiday: ${sheet.closed.name}` : sheet.closed.name}. Attendance cannot be taken on this day.
            </div>
          )}
          {sheet?.beforeStart && (
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold flex items-center gap-2">
              <CalendarOff className="w-4 h-4" /> Attendance in the app starts on {sheet.startDate}. Earlier dates are not marked or counted.
            </div>
          )}
          {monthLockedForMe && (
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-medium">
              The month {date.slice(0, 7)} is closed for attendance. It is shown read-only; changing it needs the manage-attendance permission.
            </div>
          )}
          {sheet?.specialWorking && (
            <div className="px-4 py-3 bg-sky-50 border-b border-sky-200 text-sky-800 text-xs font-semibold flex items-center gap-2">
              <CalendarDays className="w-4 h-4" /> Special working day: {sheet.specialWorking}.
            </div>
          )}
          {dateLocked && (
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-medium">
              This day is older than {ATTENDANCE_MARK_WINDOW_DAYS} day(s). Changing it needs the edit-past-attendance permission, so it is shown read-only.
            </div>
          )}

          {sheet && !sheet.closed && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className={headCell}>
                    <tr><th className={`${th} w-12 text-center`}>Sr #</th><th className={th}>Reg #</th><th className={th}>Student</th><th className={th}>Father name</th><th className={th}>Attendance</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleStudents.length === 0 && (
                      <tr><td colSpan={5} className="p-8 text-center text-slate-400 italic">{sheet.students.length === 0 ? 'No active students in this class.' : 'No student matches the search.'}</td></tr>
                    )}
                    {visibleStudents.map((s, idx) => {
                      const m = marks[s.id];
                      if (s.notStarted || !m) {
                        return (
                          <tr key={s.id} className="bg-slate-50/60">
                            <td className="p-3 text-center text-slate-400">{(sheet.students as SheetStudent[]).findIndex((x) => x.id === s.id) + 1}</td>
                            <td className="p-3 font-mono text-slate-400">{s.regNo}</td>
                            <td className="p-3 font-bold text-slate-500">{s.name}</td>
                            <td className="p-3 text-slate-400">{s.fatherName || ''}</td>
                            <td className="p-3">{chip('bg-slate-100 text-slate-500 border-slate-200', s.startFrom ? `Attendance starts ${s.startFrom}` : 'Not started')}</td>
                          </tr>
                        );
                      }
                      return (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="p-3 text-center text-slate-500">{(sheet.students as SheetStudent[]).findIndex((x) => x.id === s.id) + 1}</td>
                          <td className="p-3 font-mono text-slate-600">{s.regNo}</td>
                          <td className="p-3 font-bold text-slate-900">{s.name}</td>
                          <td className="p-3 text-slate-600">{s.fatherName || ''}</td>
                          <td className="p-3">
                            <div className="flex gap-1.5">
                              {ATTENDANCE_STATUSES.map((st) => {
                                const on = m?.status === st;
                                return (
                                  <button
                                    key={st}
                                    disabled={!canEditSheet}
                                    onClick={() => setStatus(s.id, st)}
                                    title={st}
                                    aria-pressed={on}
                                    className={`px-3 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer disabled:cursor-default ${on ? STATUS_STYLE[st].on : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'} ${!on && !canEditSheet ? 'opacity-50' : ''}`}
                                  >
                                    {STATUS_STYLE[st].short}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {canEditSheet && sheet.students.length > 0 && (
                <div className="sticky bottom-0 px-4 py-2 bg-white/95 backdrop-blur border-t border-slate-200 flex flex-wrap items-center gap-3">
                  <button onClick={save} disabled={saving} className={primaryBtn} style={primaryStyle}>
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    {sheet.taken ? 'Update attendance' : 'Save attendance'}
                  </button>
                  {dirty && <span className="text-xs font-semibold text-amber-600">Unsaved changes</span>}
                  {notice && !dirty && <span className="text-xs font-semibold text-emerald-700">{notice}</span>}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'today' && (
        <div className={panel}>
          <div className="h-1.5 w-full" style={{ background: `linear-gradient(90deg, ${preset.primaryColor} 0%, ${preset.hoverColor} 100%)` }} />
          <div className={bar}>
            {dateField(date, setDate)}
            <button
              className={btn}
              disabled={!dayData}
              onClick={() => dayData && exportDailyAttendanceReportPdf({
                date: dayData.date,
                closedNote: dayData.closed ? `Closed: ${dayData.closed.name}` : undefined,
                rows: dayData.classes.map((c: any) => ({ className: c.name, students: c.activeStudents, taken: c.taken, present: c.present, late: c.late, absent: c.absent, leave: c.leave })),
              }, pdfContext(), `Daily_Attendance_${dayData.date}.pdf`)}
            >
              <FileText className="w-3.5 h-3.5" /> Principal's report (PDF)
            </button>
            {dayData?.closed && chip('bg-slate-100 text-slate-600 border-slate-200', `Closed: ${dayData.closed.name}`)}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className={headCell}>
                <tr><th className={th}>Class</th><th className={th}>Status</th><th className={`${th} text-right`}>Present</th><th className={`${th} text-right`}>Late</th><th className={`${th} text-right`}>Absent</th><th className={`${th} text-right`}>Leave</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(dayData?.classes || []).map((c: any) => (
                  <tr key={c.id} className="hover:bg-slate-50 align-top">
                    <td className="p-3 font-bold text-slate-900">{c.name}</td>
                    <td className="p-3">{dayData?.closed ? chip('bg-slate-100 text-slate-500 border-slate-200', 'Closed') : c.taken ? chip('bg-emerald-50 text-emerald-700 border-emerald-200', 'Taken') : date < dayData?.today ? chip('bg-rose-50 text-rose-700 border-rose-200', 'Missed') : chip('bg-amber-50 text-amber-700 border-amber-200', 'Not taken')}</td>
                    <td className="p-3 text-right">{c.present}</td>
                    <td className="p-3 text-right">{c.late}</td>
                    <td className="p-3 text-right font-bold text-rose-600">{c.absent}</td>
                    <td className="p-3 text-right">{c.leave}</td>
                  </tr>
                ))}
                {(dayData?.classes || []).length === 0 && <tr><td colSpan={6} className="p-8 text-center text-slate-400 italic">No classes.</td></tr>}
              </tbody>
            </table>
          </div>
          {missed.length > 0 && (
            <div className="border-t border-slate-200/80">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">Attendance not taken in the last 14 working days ({missed.length})</div>
              <div className="p-3 flex flex-wrap gap-2">
                {missed.map((m) => (
                  <button key={`${m.classId}${m.date}`} className={btn} onClick={() => { setClassId(m.classId); setDate(m.date); setTab(canMark ? 'mark' : 'today'); }}>
                    {m.className} &middot; {m.date.slice(5)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'register' && (
        <div className={panel}>
          <div className="h-1.5 w-full" style={{ background: `linear-gradient(90deg, ${preset.primaryColor} 0%, ${preset.hoverColor} 100%)` }} />
          <div className={`${bar} justify-between`}>
            <div className="flex flex-wrap items-center gap-3">
              {classPicker}
              <div className="flex rounded-xl border border-slate-200 overflow-hidden text-xs font-bold">
                {(['month', 'range'] as const).map((m) => (
                  <button key={m} onClick={() => setRegMode(m)} className={`px-3 py-1.5 cursor-pointer ${regMode === m ? 'text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`} style={regMode === m ? { background: preset.primaryColor } : undefined}>
                    {m === 'month' ? 'Month' : 'Date range'}
                  </button>
                ))}
              </div>
              {regMode === 'month' ? (
                <MonthPicker value={month} onChange={setMonth} themeColor={themeKey} variant="input" idPrefix="attendance-month" />
              ) : (
                <>
                  {dateField(regFrom, setRegFrom, 'From')}
                  {dateField(regTo, setRegTo, 'To')}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className={btn} onClick={copyRegister} disabled={!reg}>{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}</button>
              <button className={btn} onClick={csvRegister} disabled={!reg}><Download className="w-3.5 h-3.5" /> CSV</button>
              <button className={btn} onClick={pdfRegister} disabled={!reg}><FileText className="w-3.5 h-3.5" /> PDF</button>
            </div>
          </div>
          {regSummary && (
            <div className="px-4 py-2.5 border-b border-slate-200/80 bg-slate-50 flex flex-wrap items-center gap-1.5">
              {chip('bg-slate-50 text-slate-700 border-slate-200', `Working days ${regSummary.workingDays}`)}
              {chip('bg-emerald-50 text-emerald-700 border-emerald-200', `Taken ${regSummary.taken}`)}
              {chip(regSummary.missed.length ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-50 text-slate-500 border-slate-200', `Missed ${regSummary.missed.length}`)}
              {regSummary.missed.length > 0 && <span className="text-[11px] text-slate-500">{regSummary.missed.map((d) => Number(d.slice(8))).join(', ')}</span>}
            </div>
          )}
          {reg && (() => {
            const t = regTable();
            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className={headCell}>
                    <tr>{t.headers.map((h, i) => <th key={i} style={i === 0 ? { left: 0, width: 96, minWidth: 96 } : i === 1 ? { left: 96, minWidth: 176 } : undefined} className={`p-2.5 whitespace-nowrap ${i >= 2 ? 'text-center' : 'sticky z-20 bg-slate-100'} ${i === 1 ? 'border-r border-slate-200' : ''} ${i >= 2 && i < 2 + t.days.length && closedMark(t.days[i - 2]) ? '!bg-slate-200 text-slate-400' : ''}`}>{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {t.body.map((r, i) => (
                      <tr key={i} className="group hover:bg-slate-50">
                        {r.map((c, j) => (
                          <td key={j} style={j === 0 ? { left: 0, width: 96, minWidth: 96 } : j === 1 ? { left: 96, minWidth: 176 } : undefined} className={`p-2.5 whitespace-nowrap ${j >= 2 ? 'text-center' : 'sticky z-10 bg-white group-hover:bg-slate-50'} ${j === 1 ? 'border-r border-slate-200' : ''} ${j === 1 ? 'font-bold text-slate-900' : ''} ${c === 'A' ? 'text-rose-600 font-bold' : c === 'L' ? 'text-amber-600 font-bold' : ''} ${j >= 2 && j < 2 + t.days.length && closedMark(t.days[j - 2]) ? 'bg-slate-100 text-slate-400' : ''}`}>{c as any}</td>
                        ))}
                      </tr>
                    ))}
                    {t.body.length === 0 && <tr><td className="p-8 text-center text-slate-400 italic" colSpan={t.headers.length}>No students.</td></tr>}
                  </tbody>
                </table>
              </div>
            );
          })()}
          <p className="px-4 py-3 border-t border-slate-200/80 text-[11px] text-slate-500">
            P Present, L Late, A Absent, V Leave, H Holiday, W Weekly off, - before the student's attendance start. % = (Present + Late) / (Present + Late + Absent). Leave, holidays, weekly off days and days not taken are not counted.
          </p>
        </div>
      )}

      {tab === 'absentees' && (
        <div className={panel}>
          <div className="h-1.5 w-full" style={{ background: `linear-gradient(90deg, ${preset.primaryColor} 0%, ${preset.hoverColor} 100%)` }} />
          <div className={bar}>
            {dateField(from, setFrom, 'From')}
            {dateField(to, setTo, 'To')}
            <div className={fieldWrap}>
              <span className={fieldLabel}>At least</span>
              <input type="number" min={1} value={minAbs} onChange={(e) => setMinAbs(Math.max(1, Number(e.target.value) || 1))} className="w-12 bg-transparent font-bold text-slate-800 text-xs focus:outline-none" />
              <select value={absMode} onChange={(e) => setAbsMode(e.target.value as 'total' | 'streak')} className="bg-transparent font-bold text-slate-800 text-xs focus:outline-none cursor-pointer">
                <option value="total">absences in total</option>
                <option value="streak">absences in a row</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className={headCell}>
                <tr><th className={th}>Reg #</th><th className={th}>Student</th><th className={th}>Class</th><th className={`${th} text-right`}>Absent</th><th className={`${th} text-right`}>Longest in a row</th><th className={`${th} text-right`}>Now in a row</th><th className={`${th} text-right`}>Late</th><th className={`${th} text-right`}>Attendance %</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {frequent.map((r) => {
                  const p = attendancePercent({ present: r.present, late: r.late, absent: r.absent, leave: r.leave });
                  return (
                    <tr key={r.studentId} className="hover:bg-slate-50">
                      <td className="p-3 font-mono">{r.regNo}</td>
                      <td className="p-3 font-bold text-slate-900">{r.name}</td>
                      <td className="p-3">{r.className}</td>
                      <td className="p-3 text-right font-bold text-rose-600">{r.absent}</td>
                      <td className="p-3 text-right">{r.longestStreak}</td>
                      <td className={`p-3 text-right ${r.currentStreak >= 3 ? 'font-bold text-rose-600' : ''}`}>{r.currentStreak}</td>
                      <td className="p-3 text-right">{r.late}</td>
                      <td className="p-3 text-right font-semibold">{p == null ? '-' : `${p}%`}</td>
                    </tr>
                  );
                })}
                {frequent.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-slate-400 italic">No students match.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'trends' && (
        <div className={panel}>
          <div className="h-1.5 w-full" style={{ background: `linear-gradient(90deg, ${preset.primaryColor} 0%, ${preset.hoverColor} 100%)` }} />
          <div className={bar}>
            <div className={fieldWrap}>
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className={fieldLabel}>Class:</span>
              <select value={trClass} onChange={(e) => setTrClass(e.target.value)} className="bg-transparent font-bold text-slate-800 text-xs focus:outline-none cursor-pointer pr-1">
                <option value="">All classes</option>
                {classList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {dateField(trFrom, setTrFrom, 'From')}
            {dateField(trTo, setTrTo, 'To')}
            <div className={fieldWrap}>
              <span className={fieldLabel}>Group by:</span>
              <select value={trBy} onChange={(e) => setTrBy(e.target.value as 'week' | 'month')} className="bg-transparent font-bold text-slate-800 text-xs focus:outline-none cursor-pointer">
                <option value="week">Week</option>
                <option value="month">Month</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className={headCell}>
                <tr><th className={th}>{trBy === 'week' ? 'Week starting' : 'Month'}</th><th className={`${th} text-right`}>Days</th><th className={`${th} text-right`}>Present</th><th className={`${th} text-right`}>Late</th><th className={`${th} text-right`}>Absent</th><th className={`${th} text-right`}>Leave</th><th className={`${th} w-1/3`}>Attendance %</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trend.map((t) => (
                  <tr key={t.period} className="hover:bg-slate-50">
                    <td className="p-3 font-mono font-semibold">{t.period}</td>
                    <td className="p-3 text-right">{t.days}</td>
                    <td className="p-3 text-right">{t.present}</td>
                    <td className="p-3 text-right">{t.late}</td>
                    <td className="p-3 text-right font-bold text-rose-600">{t.absent}</td>
                    <td className="p-3 text-right">{t.leave}</td>
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${t.percent ?? 0}%`, background: preset.primaryColor }} /></div>
                        <span className="w-12 text-right font-semibold">{t.percent == null ? '-' : `${t.percent}%`}</span>
                      </div>
                    </td>
                  </tr>
                ))}
                {trend.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-slate-400 italic">No attendance in this period.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'statement' && (
        <div className={panel}>
          <div className="h-1.5 w-full" style={{ background: `linear-gradient(90deg, ${preset.primaryColor} 0%, ${preset.hoverColor} 100%)` }} />
          <div className={bar}>
            <div className="relative w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={stPick ? `${stPick.name} (${stPick.regNo})` : stQuery}
                onChange={(e) => { setStPick(null); setStQuery(e.target.value); }}
                placeholder="Search student by name, reg # or father name..."
                className={`${textInput} w-full pl-9 pr-8`}
              />
              {(stPick || stQuery) && (
                <button type="button" onClick={() => { setStPick(null); setStQuery(''); setStData(null); }} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
              )}
              {stResults.length > 0 && !stPick && (
                <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-64 overflow-y-auto">
                  {stResults.map((r) => (
                    <button key={r.id} type="button" onClick={() => { setStPick(r); setStResults([]); }} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer">
                      <span className="font-bold text-slate-900">{r.name}</span> <span className="font-mono text-slate-500">{r.regNo}</span>
                      <span className="block text-[11px] text-slate-500">{r.className}{r.fatherName ? ` · ${r.fatherName}` : ''}{r.status !== 'Active' ? ` · ${r.status}` : ''}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {dateField(stFrom, setStFrom, 'From')}
            {dateField(stTo, setStTo, 'To')}
            <button
              className={primaryBtn}
              style={primaryStyle}
              disabled={!stData}
              onClick={() => stData && exportAttendanceStatementPdf(stData, pdfContext(), `Attendance_${stData.student.regNo || stData.student.name}_${stFrom}_to_${stTo}.pdf`.replace(/\s+/g, '_'))}
            >
              <FileText className="w-4 h-4" /> Statement (PDF)
            </button>
          </div>
          {!stData && <div className="p-8 text-center text-slate-400 italic text-xs">Search and select a student to see the statement.</div>}
          {stData && (
            <>
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-slate-900 mr-2">{stData.student.name} <span className="font-mono text-slate-500">{stData.student.regNo}</span> · {stData.student.className}</span>
                {chip('bg-emerald-50 text-emerald-700 border-emerald-200', `Present ${stData.totals.present}`)}
                {chip('bg-amber-50 text-amber-700 border-amber-200', `Late ${stData.totals.late}`)}
                {chip('bg-rose-50 text-rose-700 border-rose-200', `Absent ${stData.totals.absent}`)}
                {chip('bg-sky-50 text-sky-700 border-sky-200', `Leave ${stData.totals.leave}`)}
                {chip('bg-white text-slate-700 border-slate-200', `Attendance ${stData.totals.percent == null ? '-' : `${stData.totals.percent}%`}`)}
                {stData.countedFrom && stData.countedFrom > stData.from && chip('bg-slate-100 text-slate-600 border-slate-200', `Counted from ${stData.countedFrom}`)}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className={headCell}><tr><th className={th}>Date</th><th className={th}>Status</th><th className={th}>Remark</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {stData.exceptions.map((e: any) => (
                      <tr key={e.date} className="hover:bg-slate-50">
                        <td className="p-3 font-mono font-semibold">{e.date}</td>
                        <td className={`p-3 font-bold ${e.status === 'Absent' ? 'text-rose-600' : e.status === 'Late' ? 'text-amber-600' : 'text-sky-600'}`}>{e.status}</td>
                        <td className="p-3 text-slate-600">{e.remark}</td>
                      </tr>
                    ))}
                    {stData.exceptions.length === 0 && <tr><td colSpan={3} className="p-8 text-center text-slate-400 italic">No absences, late arrivals or leave in this period.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'calendar' && (() => {
        const isCalMonthLocked = locks.some((l) => l.month === calMonth);
        const daysInCalMonth = monthDays(calMonth);
        const monthStats = daysInCalMonth.reduce(
          (acc, d) => {
            const k = calKind.kind(d);
            if (k === 'holiday') acc.holiday += 1;
            else if (k === 'weekly-off') acc.off += 1;
            else if (k === 'special-working') {
              acc.working += 1;
              acc.special += 1;
            } else {
              acc.working += 1;
            }
            return acc;
          },
          { working: 0, holiday: 0, off: 0, special: 0 }
        );

        const calCard = 'bg-white rounded-2xl border border-slate-200 shadow-xs';
        const calSectionHead = 'flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3';
        const calField = 'h-[34px] px-3 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition';
        const calPrimaryBtn = 'h-[34px] px-4 rounded-lg text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:brightness-95 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';
        const calSecondaryBtn = 'h-[34px] px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';
        const calDangerBtn = 'h-[34px] px-4 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-xs font-semibold text-rose-600 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';
        const calLockBtn = 'h-[34px] px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';
        const calUnlockBtn = 'h-[34px] px-4 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold shadow-2xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';
        const calPill = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold tabular-nums';

        return (
          <div className="space-y-5">
            {/* Section 1: Attendance Start Date */}
            <div className={`${calCard} p-5 space-y-4`}>
              <div className={calSectionHead}>
                <h3 className="text-sm font-bold text-slate-900">Attendance start date</h3>
                {calData?.startDate ? (
                  <span className={`${calPill} bg-emerald-50 text-emerald-700 border-emerald-200`}>
                    Counting from {calData.startDate}
                  </span>
                ) : (
                  <span className={`${calPill} bg-slate-50 text-slate-500 border-slate-200`}>
                    No start cutoff
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="w-full sm:w-56">
                  <DatePicker
                    value={startDraft}
                    onChange={(v) => { setStartTouched(true); setStartDraft(v || ''); }}
                    themeColor={themeKey}
                    allowClear
                    size="field"
                    placeholder="Select date"
                  />
                </div>
                <button
                  type="button"
                  className={calPrimaryBtn}
                  style={primaryStyle}
                  disabled={!canManage}
                  onClick={() => runCal(async () => { await attendanceApi.setStartDate(startDraft || null); setStartTouched(false); }, startDraft ? 'Attendance start date saved.' : 'Attendance start date cleared.')}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                The day the school starts using attendance in the app. Earlier dates cannot be marked and are not counted anywhere. A student who joined later starts on their own date (set in the student's profile; when none is set, the admission date applies).
              </p>
            </div>

            {/* Section 2: Attendance Month Lock */}
            <div className={`${calCard} p-5 space-y-4 relative z-20`}>
              <div className={calSectionHead}>
                <h3 className="text-sm font-bold text-slate-900">Attendance month lock</h3>
                {isCalMonthLocked ? (
                  <span className={`${calPill} bg-rose-50 text-rose-700 border-rose-200`}>
                    <Lock className="w-3 h-3" />
                    <span>{calMonth} is locked</span>
                  </span>
                ) : (
                  <span className={`${calPill} bg-emerald-50 text-emerald-700 border-emerald-200`}>
                    <Unlock className="w-3 h-3" />
                    <span>{calMonth} is open</span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="w-full sm:w-56">
                  <MonthPicker
                    value={calMonth}
                    onChange={setCalMonth}
                    closedMonths={locks.map((l) => l.month)}
                    themeColor={themeKey}
                    variant="input"
                    size="field"
                    idPrefix="attendance-lock-month"
                    className="w-full"
                  />
                </div>
                {isCalMonthLocked ? (
                  <button
                    type="button"
                    className={calUnlockBtn}
                    disabled={!canManage}
                    onClick={() => runCal(() => attendanceApi.unlockMonth(calMonth), `Attendance of ${calMonth} reopened.`)}
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Unlock {calMonth}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={calLockBtn}
                    disabled={!canManage}
                    onClick={() => runCal(() => attendanceApi.lockMonth(calMonth), `Attendance of ${calMonth} locked.`)}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Lock {calMonth}</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Once a month is locked, only people with the manage-attendance permission can change its attendance. This is separate from locking the fee books.
                {locks.length > 0 && (
                  <span className="font-semibold text-slate-700 tabular-nums">
                    {' '}Locked now: {locks.map((l) => l.month).join(', ')}.
                  </span>
                )}
              </p>
            </div>

            {/* Section 3: Weekly Off Days */}
            <div className={`${calCard} p-5 space-y-4`}>
              <div className={calSectionHead}>
                <h3 className="text-sm font-bold text-slate-900">Weekly off days</h3>
                {offTouched ? (
                  <span className={`${calPill} bg-amber-50 text-amber-700 border-amber-200`}>
                    Unsaved changes
                  </span>
                ) : (
                  <span className={`${calPill} bg-slate-50 text-slate-600 border-slate-200`}>
                    {offDraft.length} {offDraft.length === 1 ? 'day' : 'days'} off
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {WEEKDAY_NAMES.map((n, i) => {
                  const checked = offDraft.includes(i);
                  return (
                    <button
                      key={n}
                      type="button"
                      title={n}
                      aria-pressed={checked}
                      onClick={() => {
                        setOffTouched(true);
                        setOffDraft((cur) => (checked ? cur.filter((x) => x !== i) : [...cur, i]));
                      }}
                      className={`h-[34px] px-3 rounded-lg border text-xs font-bold transition cursor-pointer inline-flex items-center justify-center whitespace-nowrap ${
                        checked
                          ? 'bg-teal-50 border-teal-500 text-teal-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {n.slice(0, 3)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={calPrimaryBtn}
                  style={primaryStyle}
                  onClick={() => runCal(async () => { await attendanceApi.setOffDays(offDraft); setOffTouched(false); }, 'Weekly off days saved.')}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Closed on these days: attendance cannot be taken and they are not counted. A special working day can reopen any of them.
              </p>
            </div>

            {/* Section 4 & 5: Monthly Calendar & Holidays Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left (7 cols): Full Month Calendar */}
              <div className={`lg:col-span-7 ${calCard} relative z-10`}>
                <div className="p-5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="w-full sm:w-52">
                    <MonthPicker
                      value={calMonth}
                      onChange={setCalMonth}
                      closedMonths={locks.map((l) => l.month)}
                      themeColor={themeKey}
                      variant="input"
                      size="field"
                      idPrefix="attendance-cal-month"
                      className="w-full"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`${calPill} bg-white text-slate-700 border-slate-200`}>
                      Working {monthStats.working}
                    </span>
                    <span className={`${calPill} bg-slate-100 text-slate-600 border-slate-200`}>
                      Weekly off {monthStats.off}
                    </span>
                    <span className={`${calPill} bg-amber-50 text-amber-800 border-amber-200`}>
                      Holiday {monthStats.holiday}
                    </span>
                    <span className={`${calPill} bg-sky-50 text-sky-800 border-sky-200`}>
                      Special {monthStats.special}
                    </span>
                  </div>
                </div>

                {/* Calendar Grid */}
                <div className="p-5">
                  <div className="grid grid-cols-7 gap-2 mb-2">
                    {WEEKDAY_NAMES.map((n, idx) => (
                      <div
                        key={n}
                        className={`text-center text-[11px] font-bold tracking-wide ${
                          (calData?.offDays || []).includes(idx) ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        {n.slice(0, 3)}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-2">
                    {Array.from({ length: weekdayOf(`${calMonth}-01`) }, (_, i) => (
                      <div key={`b${i}`} className="min-h-[4rem]" />
                    ))}
                    {daysInCalMonth.map((d) => {
                      const k = calKind.kind(d);
                      const h = holidayOn(d);
                      const w = workingOn(d);
                      const beforeStart = !!calData?.startDate && d < calData.startDate;
                      const isSelected = selDay === d;
                      const isToday = d === today;
                      const cellStyle = beforeStart
                        ? 'bg-slate-50/70 border-dashed border-slate-200 text-slate-300 hover:bg-slate-50'
                        : k === 'holiday'
                        ? 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100/70'
                        : k === 'weekly-off'
                        ? 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200/70'
                        : k === 'special-working'
                        ? 'bg-sky-50 border-sky-200 text-sky-900 hover:bg-sky-100/70'
                        : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300 hover:bg-slate-50';

                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => { setSelDay(d); setDayName(''); }}
                          className={`min-h-[4rem] rounded-lg border p-2 text-left transition cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${cellStyle}`}
                          style={isSelected ? { boxShadow: `0 0 0 2px ${preset.primaryColor}`, borderColor: preset.primaryColor } : undefined}
                          title={beforeStart ? `Before the attendance start date (${calData.startDate})` : h?.name || w?.name || ''}
                        >
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span
                              className={`text-xs font-bold tabular-nums leading-none ${isToday ? 'underline decoration-2 underline-offset-2' : ''}`}
                              style={isToday && !beforeStart ? { color: preset.primaryColor } : undefined}
                            >
                              {Number(d.slice(8))}
                            </span>
                            {!beforeStart && k === 'holiday' && (
                              <span className="text-[9px] font-bold text-amber-700 leading-none">H</span>
                            )}
                            {!beforeStart && k === 'special-working' && (
                              <span className="text-[9px] font-bold text-sky-700 leading-none">Open</span>
                            )}
                            {!beforeStart && k === 'weekly-off' && (
                              <span className="text-[9px] font-semibold text-slate-400 leading-none">Off</span>
                            )}
                          </div>

                          {(h || w) ? (
                            <span className="block text-[10px] font-semibold truncate w-full leading-tight mt-1">
                              {h?.name || w?.name}
                            </span>
                          ) : beforeStart ? (
                            <span className="block text-[9px] font-medium truncate w-full leading-tight mt-1">
                              Pre-start
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Day Bar */}
                <div className="px-5 py-3.5 border-t border-slate-200/80 bg-slate-50/60 rounded-b-2xl flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-slate-900 tabular-nums">
                      {selDay} ({WEEKDAY_NAMES[weekdayOf(selDay)]})
                    </span>
                    {(() => {
                      const k = calKind.kind(selDay);
                      if (k === 'holiday') {
                        const h = holidayOn(selDay);
                        return (
                          <span className={`${calPill} bg-amber-50 text-amber-800 border-amber-200`}>
                            {h?.name || 'Holiday'} ({h?.type || 'School'})
                          </span>
                        );
                      }
                      if (k === 'special-working') {
                        return (
                          <span className={`${calPill} bg-sky-50 text-sky-800 border-sky-200`}>
                            {workingOn(selDay)?.name || 'Special working day'}
                          </span>
                        );
                      }
                      if (k === 'weekly-off') {
                        return (
                          <span className={`${calPill} bg-slate-100 text-slate-600 border-slate-200`}>
                            Weekly off
                          </span>
                        );
                      }
                      return (
                        <span className={`${calPill} bg-white text-slate-700 border-slate-200`}>
                          Working day
                        </span>
                      );
                    })()}
                    {calData?.startDate && selDay < calData.startDate && (
                      <span className="text-[11px] text-slate-500">
                        Before start date ({calData.startDate})
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(() => {
                      const k = calKind.kind(selDay);
                      if (k === 'holiday') {
                        return (
                          <button
                            type="button"
                            className={calDangerBtn}
                            onClick={() => runCal(() => attendanceApi.removeHoliday(selDay), 'Holiday removed.')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove holiday</span>
                          </button>
                        );
                      }
                      if (k === 'special-working') {
                        return (
                          <button
                            type="button"
                            className={calDangerBtn}
                            onClick={() => runCal(() => attendanceApi.removeWorkingDay(selDay), 'Special working day removed.')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove special working day</span>
                          </button>
                        );
                      }
                      if (k === 'weekly-off') {
                        return (
                          <>
                            <input
                              className={`${calField} w-44`}
                              placeholder="Reason (optional)"
                              value={dayName}
                              onChange={(e) => setDayName(e.target.value)}
                            />
                            <button
                              type="button"
                              className={calSecondaryBtn}
                              onClick={() => runCal(() => attendanceApi.addWorkingDay(selDay, dayName), 'Marked as a special working day.')}
                            >
                              <CalendarDays className="w-3.5 h-3.5" />
                              <span>Open as working day</span>
                            </button>
                          </>
                        );
                      }
                      return null;
                    })()}
                  </div>
                </div>
              </div>

              {/* Right (5 cols): Add Holiday Form & Monthly Holidays List */}
              <div className={`lg:col-span-5 ${calCard} overflow-hidden`}>
                <div className="p-5 space-y-4">
                  <div className={calSectionHead}>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Add holiday</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        One day or several consecutive days.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 text-xs mb-1">From</label>
                      <DatePicker
                        value={rFrom}
                        onChange={(v) => { setRFrom(v); if (rTo < v) setRTo(v); }}
                        themeColor={themeKey}
                        allowClear={false}
                        size="field"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 text-xs mb-1">To</label>
                      <DatePicker
                        value={rTo}
                        onChange={setRTo}
                        minDate={rFrom}
                        themeColor={themeKey}
                        allowClear={false}
                        size="field"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-bold text-slate-700 text-xs mb-1">Holiday name</label>
                      <input
                        className={`${calField} w-full`}
                        placeholder="e.g. Eid, Summer vacation"
                        value={rName}
                        onChange={(e) => setRName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 text-xs mb-1">Type</label>
                      <select
                        className={`${calField} w-full font-semibold text-slate-800 cursor-pointer`}
                        value={rType}
                        onChange={(e) => setRType(e.target.value)}
                      >
                        {HOLIDAY_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`${calPrimaryBtn} w-full`}
                    style={primaryStyle}
                    onClick={() => runCal(async () => { await attendanceApi.addHoliday(rFrom, rTo, rName, rType); setRName(''); setCalMonth(rFrom.slice(0, 7)); }, 'Holiday added.')}
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add holiday</span>
                  </button>
                </div>

                {/* Holidays List */}
                <div className="border-t border-slate-200/80">
                  <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-slate-800">Holidays in {calMonth}</h4>
                    <span className={`${calPill} bg-white text-slate-600 border-slate-200`}>
                      {holidayGroups.length} {holidayGroups.length === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto custom-scrollbar">
                    {holidayGroups.map((g) => (
                      <div key={`${g.from}${g.to}${g.name}`} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">{g.name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-medium text-slate-700">
                              {g.from === g.to ? g.from : `${g.from} to ${g.to}`}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span>{g.type}</span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span>{g.count} {g.count === 1 ? 'day' : 'days'}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className={calDangerBtn}
                          onClick={() => setHolidayToRemove(g)}
                          title="Remove this holiday"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    ))}
                    {holidayGroups.length === 0 && (
                      <div className="p-8 text-center space-y-1.5">
                        <CalendarOff className="w-5 h-5 text-slate-300 mx-auto" />
                        <p className="text-xs font-medium text-slate-500">No holidays in this month</p>
                        <p className="text-[11px] text-slate-400">Use the form above to schedule a closure.</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      <ConfirmModal
        isOpen={!!holidayToRemove}
        title="Remove holiday"
        message={holidayToRemove ? `Remove ${holidayToRemove.name} (${holidayToRemove.from === holidayToRemove.to ? holidayToRemove.from : `${holidayToRemove.from} to ${holidayToRemove.to}`}, ${holidayToRemove.count} ${holidayToRemove.count === 1 ? 'day' : 'days'})? Those days become normal working days again.` : ''}
        confirmLabel="Remove"
        onClose={() => setHolidayToRemove(null)}
        onConfirm={() => {
          const g = holidayToRemove;
          setHolidayToRemove(null);
          if (g) void runCal(() => attendanceApi.removeHoliday(g.from, g.to), 'Holiday removed.');
        }}
      />
      <ConfirmModal
        isOpen={clearDayAsk}
        title="Clear attendance"
        message={`Remove all attendance of ${className(classId)} for ${date}?`}
        confirmLabel="Clear"
        onClose={() => setClearDayAsk(false)}
        onConfirm={() => void clearDay()}
      />
    </div>
  );
};