import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { formatCurrency, formatMonthName, getStudentArrears, localTodayISO } from '../utils/feeMath';

export interface WriteOffModalProps {
  studentId: string | null;
  onClose: () => void;
}

/** Confirms and records the write-off of a student's whole running outstanding (reason mandatory). */
export const WriteOffModal: React.FC<WriteOffModalProps> = ({ studentId, onClose }) => {
  const { students, vouchers, activeMonth, writeOffStudent, isMonthLocked } = useApp();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The modal stays mounted while closed, so clear the form every time it is (re)opened.
  useEffect(() => {
    setReason('');
    setError('');
    setBusy(false);
  }, [studentId]);
  useEscapeKey(() => {
    if (!busy) onClose();
  });
  if (!studentId) return null;
  const student = students.find((s) => s.id === studentId);
  if (!student) return null;
  const arrears = getStudentArrears(vouchers, studentId);
  const amount = Math.round(arrears.outstanding * 100) / 100;
  const locked = isMonthLocked(activeMonth);

  const submit = async () => {
    setError('');
    if (reason.trim().length < 3) {
      setError('Please enter a reason for the write-off.');
      return;
    }
    setBusy(true);
    const res = await writeOffStudent(studentId, { expectedAmount: amount, reason: reason.trim(), month: activeMonth, date: localTodayISO() });
    setBusy(false);
    if (!res.success) {
      setError(res.error || 'The write-off failed.');
      return;
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg border border-slate-200">
        <div className="flex items-center justify-between p-4 border-b border-slate-200">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" /> Write Off Outstanding
          </h3>
          <button onClick={onClose} disabled={busy} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Close">
            <X className="w-4 h-4 text-slate-500" />
          </button>
        </div>
        <div className="p-4 space-y-3 text-xs text-slate-700">
          <p>
            <strong className="text-slate-900">{student.name}</strong> ({student.regNo}) &middot; status {student.status}. The student's status
            is not changed.
          </p>
          {amount <= 0 ? (
            <p className="text-rose-600 font-semibold">This student has no outstanding balance to write off.</p>
          ) : (
            <>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
                <div className="text-[11px] text-rose-700 font-semibold uppercase tracking-wider">Amount to write off</div>
                <div className="text-lg font-bold text-rose-700 font-mono">{formatCurrency(amount)}</div>
                <div className="mt-1 text-[11px] text-slate-600">
                  Closes {arrears.openVouchers.length} open voucher(s):{' '}
                  {arrears.openVouchers.map((v) => `${v.voucherNo} (${formatMonthName(v.month)})`).join(', ')}
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Booked in {formatMonthName(activeMonth)}. It is not counted as a collection and can be reversed from the Write-offs register.
              </p>
              <label className="block">
                <span className="font-semibold text-slate-800">Reason (required)</span>
                <textarea
                  id="input-writeoff-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  className="mt-1 w-full border border-slate-300 rounded-lg p-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  placeholder="e.g. Family relocated; principal waived dues"
                />
              </label>
            </>
          )}
          {locked && <p className="text-amber-700 font-semibold">{formatMonthName(activeMonth)} is locked; unlock it or change the working month first.</p>}
          {error && <p className="text-rose-600 font-semibold">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 p-4 border-t border-slate-200">
          <button onClick={onClose} disabled={busy} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">
            Cancel
          </button>
          <button
            id="btn-confirm-writeoff"
            onClick={submit}
            disabled={busy || amount <= 0 || locked}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Writing off…' : 'Write Off'}
          </button>
        </div>
      </div>
    </div>
  );
};
