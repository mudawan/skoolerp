import React, { useEffect, useState } from 'react';
import { attendanceApi } from '../services/apiSync';
import { attendancePercent } from '../utils/attendance';
import { useApp } from '../context/AppContext';
import { exportAttendanceStatementPdf } from '../utils/pdfGenerator';
import { THEME_COLOR_PRESETS } from '../utils/themeConfig';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Last 30 days / this academic year attendance counts for one student (profile tab). */
export const StudentAttendanceSummary: React.FC<{ studentId: string }> = ({ studentId }) => {
  const { institute, bankAccounts, students, classes, themeConfig } = useApp();
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<{ label: string; p: number; l: number; a: number; v: number }[] | null>(null);
  useEffect(() => {
    let live = true;
    const now = new Date();
    const d30 = new Date(now);
    d30.setDate(d30.getDate() - 29);
    const ranges = [
      { label: 'Last 30 days', from: iso(d30) },
      { label: `Since 1 Jan ${now.getFullYear()}`, from: `${now.getFullYear()}-01-01` },
    ];
    void Promise.all(ranges.map((r) => attendanceApi.summary({ from: r.from, to: iso(now), studentId })))
      .then((res) => {
        if (!live) return;
        setRows(ranges.map((r, i) => {
          const x = res[i][0];
          return { label: r.label, p: x?.present || 0, l: x?.late || 0, a: x?.absent || 0, v: x?.leave || 0 };
        }));
      })
      .catch(() => live && setRows(null));
    return () => { live = false; };
  }, [studentId]);
  const downloadStatement = async () => {
    setBusy(true);
    try {
      const now = new Date();
      const data = await attendanceApi.statement(studentId, `${now.getFullYear()}-01-01`, iso(now));
      await exportAttendanceStatementPdf(data, { institute, bankAccounts, students, classes, themeColor: THEME_COLOR_PRESETS[themeConfig?.color]?.primaryColor }, `Attendance_${data.student.regNo || data.student.name}_${now.getFullYear()}.pdf`.replace(/\s+/g, '_'));
    } catch {
      /* the statement is optional here; the Attendance screen shows errors */
    } finally {
      setBusy(false);
    }
  };
  if (!rows) return null;
  return (
    <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50">
      <div className="flex items-center justify-between border-b border-slate-200/80 pb-2 mb-2">
        <h4 className="font-bold text-slate-800 text-sm">Attendance</h4>
        <button type="button" onClick={downloadStatement} disabled={busy} className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50">Statement (PDF)</button>
      </div>
      <table className="w-full text-xs">
        <thead><tr className="text-left text-slate-500"><th>Period</th><th className="text-right">Present</th><th className="text-right">Late</th><th className="text-right">Absent</th><th className="text-right">Leave</th><th className="text-right">%</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const pc = attendancePercent({ present: r.p, late: r.l, absent: r.a, leave: r.v });
            return (
              <tr key={r.label} className="border-t border-slate-200/70">
                <td className="py-1">{r.label}</td><td className="text-right">{r.p}</td><td className="text-right">{r.l}</td>
                <td className="text-right text-red-600">{r.a}</td><td className="text-right">{r.v}</td><td className="text-right">{pc == null ? '-' : `${pc}%`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
