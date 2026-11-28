import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Banknote, Check, Loader2, X } from 'lucide-react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { formatCurrency } from '../../utils/feeMath';
import { bsApi } from './api';
import type { CashierDepositGroup, StatementTxRow } from './shared';

interface Props {
  tx: StatementTxRow;
  /** Called when the operator confirms. Resolves true when the deposit was saved. */
  onConfirm: (date: string) => Promise<boolean>;
  onClose: () => void;
}

/**
 * One bank credit that is the school cashier's deposit. The cashier's payments are grouped by collection date and a deposit
 * covers one whole date, so the operator picks a date; the credit must equal that date's total exactly.
 */
export const CashierDepositModal: React.FC<Props> = ({ tx, onConfirm, onClose }) => {
  const [groups, setGroups] = useState<CashierDepositGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [older, setOlder] = useState(false);
  const [saving, setSaving] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (days: number) => {
      setGroups(null);
      const r = await bsApi.depositCandidates(tx.id, days);
      if (!r.success) {
        setError(r.error || 'Could not load the cashier payments.');
        setGroups([]);
        return;
      }
      setError(null);
      setGroups(r.groups);
      // One exact date is preselected; two or more equal totals are left for the operator to choose.
      const exact = r.groups.filter((g) => g.exact);
      setPicked(exact.length === 1 ? exact[0].date : null);
    },
    [tx.id]
  );

  useEffect(() => {
    void load(10);
    boxRef.current?.focus();
  }, [load]);

  useEscapeKey(() => !saving && onClose(), true);

  const chosen = groups?.find((g) => g.date === picked) || null;
  const canConfirm = !!chosen && chosen.exact && !saving;

  const confirm = async () => {
    if (!chosen || !chosen.exact || saving) return;
    setSaving(true);
    const ok = await onConfirm(chosen.date);
    setSaving(false);
    if (ok) onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!groups || groups.length === 0) return;
    const i = groups.findIndex((g) => g.date === picked);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPicked(groups[Math.min(i + 1, groups.length - 1)].date);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPicked(groups[Math.max(i - 1, 0)].date);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void confirm();
    }
  };

  const showOlder = () => {
    setOlder(true);
    void load(60);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        ref={boxRef}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] outline-none"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/60">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900">Cashier deposit</h3>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate" title={tx.description}>
                {tx.date} · <span className="font-bold text-slate-700">{formatCurrency(tx.amount)}</span> · {tx.description}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto">
          <p className="text-xs text-slate-600">
            Choose the collection date this deposit covers. The school cashier&apos;s payments of that date must add up to{' '}
            <span className="font-bold text-slate-800">{formatCurrency(tx.amount)}</span>. Nothing is posted: those payments already exist.
          </p>

          {error && (
            <div className="flex items-start gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2" role="alert">
              <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
              <span>{error}</span>
            </div>
          )}

          {groups === null ? (
            <div className="py-10 text-center">
              <Loader2 className="animate-spin inline w-5 h-5 text-teal-600" />
            </div>
          ) : groups.length === 0 ? (
            <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-4 text-center">
              No undeposited school cashier payments{older ? '' : ' in the 10 days before this deposit'}.
            </div>
          ) : (
            <ul className="space-y-2" role="listbox" aria-label="Collection dates">
              {groups.map((g) => {
                const on = g.date === picked;
                return (
                  <li key={g.date}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={on}
                      onClick={() => setPicked(g.date)}
                      className={`w-full text-left rounded-xl border px-3 py-2.5 transition cursor-pointer ${
                        on ? 'border-teal-500 bg-teal-50/70 ring-2 ring-teal-500/20' : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-slate-800 text-xs">{g.date}</span>
                        <span className="flex items-center gap-2 text-xs">
                          <span className="text-slate-500">
                            {g.count} payment{g.count === 1 ? '' : 's'}
                          </span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">{formatCurrency(g.total)}</span>
                          {g.exact ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                              <Check className="w-3 h-3" />
                              Matches
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-slate-400">
                              {g.total > tx.amount ? `${formatCurrency(g.total - tx.amount)} over` : `${formatCurrency(tx.amount - g.total)} short`}
                            </span>
                          )}
                        </span>
                      </div>
                      {on && (
                        <ul className="mt-2 border-t border-teal-100 pt-2 space-y-1">
                          {g.payments.map((p) => (
                            <li key={p.id} className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                              <span className="truncate">
                                <span className="font-semibold">{p.studentName || 'Student'}</span>{' '}
                                <span className="font-mono text-slate-400">{p.studentRegNo}</span>
                                {p.collectionNo && <span className="font-mono text-slate-400"> · {p.collectionNo}</span>}
                              </span>
                              <span className="font-mono tabular-nums shrink-0">{formatCurrency(p.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {groups !== null && !older && (
            <button type="button" onClick={showOlder} className="text-[11px] font-bold text-teal-700 hover:underline cursor-pointer">
              Show older dates
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-100 bg-slate-50/60">
          <span className="text-[11px] text-slate-500">
            {chosen && !chosen.exact ? 'The total must equal the deposit exactly.' : 'Up / Down choose a date · Enter confirm'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={!canConfirm}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              {saving ? 'Saving…' : 'Confirm deposit'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
