import React, { useMemo, useState } from 'react';
import { Copy, Download, FileText, Printer, RotateCcw, Check } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { downloadCsv } from '../utils/csv';
import { formatCurrency } from '../utils/feeMath';
import { THEME_COLOR_PRESETS } from '../utils/themeConfig';
import { exportWriteOffRegisterPdf, printWriteOffRegisterPdf, type WriteOffRegisterPdfRow } from '../utils/pdfGenerator';
import { useEscapeKey } from '../hooks/useEscapeKey';

const fmtDate = (iso?: string) => (iso ? iso.slice(0, 10) : '');

export const WriteOffRegister: React.FC = () => {
  const { writeOffs, students, classes, institute, bankAccounts, themeConfig, hasPermission, reverseWriteOff } = useApp();
  const [showReversed, setShowReversed] = useState(true);
  const [reversing, setReversing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEscapeKey(() => {
    if (!busy) setReversing(null);
  });

  const rows = useMemo(() => {
    const list = writeOffs
      .filter((w) => showReversed || !w.reversedAt)
      .map((w) => {
        const st = students.find((s) => s.id === w.studentId);
        return { w, regNo: st?.regNo || '', name: st?.name || w.studentId };
      });
    return list.sort((a, b) => (b.w.createdAt || b.w.date).localeCompare(a.w.createdAt || a.w.date));
  }, [writeOffs, students, showReversed]);

  const activeTotal = rows.filter((r) => !r.w.reversedAt).reduce((a, r) => a + r.w.amount, 0);
  const canReverse = hasPermission('fees.writeoff');

  const table = () => {
    const headers = ['Write-off #', 'Date', 'Reg #', 'Student', 'Amount', 'Reason', 'Written off by', 'Status', 'Reversal'];
    const body = rows.map(({ w, regNo, name }) => [
      w.writeOffNo,
      w.date,
      regNo,
      name,
      w.amount,
      w.reason,
      w.createdByName || '',
      w.reversedAt ? 'Reversed' : 'In force',
      w.reversedAt ? `${fmtDate(w.reversedAt)} by ${w.reversedByName || ''}: ${w.reversalReason || ''}` : '',
    ]);
    return { headers, body };
  };

  const copy = async () => {
    const t = table();
    const text = [t.headers, ...t.body].map((r) => r.join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* ignore */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const csv = () => {
    const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const t = table();
    downloadCsv('Write_off_Register.csv', '﻿' + [t.headers, ...t.body].map((r) => r.map(q).join(',')).join('\n'));
  };
  const pdfRows = (): WriteOffRegisterPdfRow[] =>
    rows.map(({ w, regNo, name }) => ({
      writeOffNo: w.writeOffNo,
      date: w.date,
      regNo,
      studentName: name,
      amount: w.amount,
      reason: w.reason,
      by: w.createdByName || '',
      status: w.reversedAt ? 'Reversed' : 'In force',
      reversal: w.reversedAt ? `${fmtDate(w.reversedAt)} ${w.reversedByName || ''}: ${w.reversalReason || ''}` : '',
    }));
  const ctx = () => ({ institute, bankAccounts, students, classes, themeColor: THEME_COLOR_PRESETS[themeConfig?.color]?.primaryColor });
  const subtitle = `${rows.length} record(s)${showReversed ? ' incl. reversed' : ''}`;

  const doReverse = async () => {
    if (!reversing) return;
    if (reason.trim().length < 3) {
      setError('Please enter a reason for the reversal.');
      return;
    }
    setBusy(true);
    const res = await reverseWriteOff(reversing, reason.trim());
    setBusy(false);
    if (!res.success) {
      setError(res.error || 'Reversal failed.');
      return;
    }
    setReversing(null);
    setReason('');
    setError('');
  };

  const btnSecondary = 'inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0';
  const btnCsv = 'inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl border border-emerald-200 hover:border-emerald-300 bg-white hover:bg-slate-50 text-xs font-bold text-emerald-700 shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0';
  const btnSavePdf = 'inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0';
  const btnPrintPdf = 'inline-flex items-center justify-center gap-1.5 h-[34px] px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0';
  const btn = btnSecondary;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="px-5 py-4 bg-white border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Write-off Records ({rows.length})</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Active written-off total:{' '}
            <strong className="text-slate-900 font-bold font-mono">{formatCurrency(activeTotal)}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 h-[34px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer select-none transition">
            <input
              type="checkbox"
              checked={showReversed}
              onChange={(e) => setShowReversed(e.target.checked)}
              className="rounded text-teal-600 focus:ring-teal-500 cursor-pointer"
            />
            <span>Show reversed</span>
          </label>
          <button type="button" className={btnSecondary} onClick={copy} disabled={rows.length === 0}>
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-500" />}
            <span>{copied ? 'Copied!' : 'Copy'}</span>
          </button>
          <button type="button" className={btnCsv} onClick={csv} disabled={rows.length === 0}>
            <Download className="w-4 h-4 text-emerald-600" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            className={btnSavePdf}
            onClick={() => exportWriteOffRegisterPdf(pdfRows(), ctx(), subtitle, 'Write_off_Register.pdf')}
            disabled={rows.length === 0}
          >
            <FileText className="w-4 h-4 text-teal-400" />
            <span>Save PDF</span>
          </button>
          <button
            type="button"
            className={btnPrintPdf}
            onClick={() => printWriteOffRegisterPdf(pdfRows(), ctx(), subtitle)}
            disabled={rows.length === 0}
          >
            <Printer className="w-4 h-4 text-white" />
            <span>Print PDF</span>
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-700">
          <thead className="bg-slate-100/80 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="p-3">Write-off #</th>
              <th className="p-3">Date</th>
              <th className="p-3">Student</th>
              <th className="p-3 text-right">Amount</th>
              <th className="p-3">Reason</th>
              <th className="p-3">By</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-center print:hidden">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-slate-400 italic">
                  No write-offs recorded.
                </td>
              </tr>
            ) : (
              rows.map(({ w, regNo, name }) => (
                <tr key={w.id} className={w.reversedAt ? 'text-slate-400' : 'hover:bg-slate-50'}>
                  <td className="p-3 font-mono font-semibold whitespace-nowrap">{w.writeOffNo}</td>
                  <td className="p-3 whitespace-nowrap">{w.date}</td>
                  <td className="p-3">
                    <span className="font-bold block">{name}</span>
                    <span className="font-mono text-[11px]">{regNo}</span>
                  </td>
                  <td className="p-3 text-right font-bold whitespace-nowrap">{formatCurrency(w.amount)}</td>
                  <td className="p-3 max-w-xs">{w.reason}</td>
                  <td className="p-3 whitespace-nowrap">{w.createdByName || ''}</td>
                  <td className="p-3">
                    {w.reversedAt ? (
                      <span title={`${w.reversalReason || ''}`}>
                        Reversed {fmtDate(w.reversedAt)}
                        {w.reversedByName ? ` by ${w.reversedByName}` : ''}
                        <span className="block text-[11px]">{w.reversalReason}</span>
                      </span>
                    ) : (
                      <span className="font-bold text-emerald-700">In force</span>
                    )}
                  </td>
                  <td className="p-3 text-center print:hidden">
                    {!w.reversedAt && canReverse && (
                      <button
                        onClick={() => {
                          setReversing(w.id);
                          setReason('');
                          setError('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold rounded-lg text-[11px] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> Reverse
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="bg-slate-900 text-white font-bold">
              <tr>
                <td colSpan={3} className="p-3">
                  TOTAL WRITTEN OFF (excl. reversed):
                </td>
                <td className="p-3 text-right">{formatCurrency(activeTotal)}</td>
                <td colSpan={4} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {reversing && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200 p-4 space-y-3 text-xs">
            <h3 className="font-bold text-slate-900 text-sm">Reverse write-off</h3>
            <p className="text-slate-600">The vouchers return to exactly the state they had before the write-off, and the balance becomes outstanding again.</p>
            <textarea
              id="input-writeoff-reversal-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Reason for reversal (required)"
              className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            {error && <p className="text-rose-600 font-semibold">{error}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setReversing(null)} disabled={busy} className={btn}>
                Cancel
              </button>
              <button onClick={doReverse} disabled={busy} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-50 cursor-pointer">
                {busy ? 'Reversing…' : 'Reverse write-off'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
