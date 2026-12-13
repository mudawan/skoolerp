import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Banknote,
  Calendar,
  Check,
  Loader2,
  X,
} from 'lucide-react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { formatCurrency } from '../../utils/feeMath';
import { bsApi } from './api';
import {
  sortCashierPayments,
  type CashierDepositGroup,
  type CashierPaymentSortDir,
  type CashierPaymentSortField,
  type StatementTxRow,
} from './shared';

interface Props {
  tx: StatementTxRow;
  /** Called when the operator confirms. Resolves true when the deposit was saved. */
  onConfirm: (date: string) => Promise<boolean>;
  onClose: () => void;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const formatDisplayDate = (iso: string): string => {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso;
  return `${parts[2]} ${SHORT_MONTHS[parts[1] - 1] ?? ''} ${parts[0]}`.trim();
};

/**
 * Reconciles one bank credit that represents the school cashier's cash deposit.
 * Left pane picks the undeposited collection date; right pane lists every voucher/collection
 * in that date's batch (Collection #, Student ID, Student Name, Amount) with sorting.
 */
export const CashierDepositModal: React.FC<Props> = ({ tx, onConfirm, onClose }) => {
  const [groups, setGroups] = useState<CashierDepositGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [older, setOlder] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sortField, setSortField] = useState<CashierPaymentSortField>('collectionNo');
  const [sortDir, setSortDir] = useState<CashierPaymentSortDir>('asc');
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

  const sortedPayments = useMemo(
    () => (chosen ? sortCashierPayments(chosen.payments, sortField, sortDir) : []),
    [chosen, sortField, sortDir]
  );

  const toggleColumnSort = (field: CashierPaymentSortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const confirm = async () => {
    if (!chosen || !chosen.exact || saving) return;
    setSaving(true);
    const ok = await onConfirm(chosen.date);
    setSaving(false);
    if (ok) onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!groups || groups.length === 0) return;
    const target = e.target as HTMLElement | null;

    const i = groups.findIndex((g) => g.date === picked);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPicked(groups[Math.min(i + 1, groups.length - 1)].date);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPicked(groups[Math.max(i - 1, 0)].date);
    } else if (e.key === 'Enter') {
      if (target?.closest('[data-no-enter-confirm]')) return;
      e.preventDefault();
      void confirm();
    }
  };

  const showOlder = () => {
    setOlder(true);
    void load(60);
  };

  const renderSortIcon = (field: CashierPaymentSortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-500 transition-colors" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-teal-600" />
    ) : (
      <ArrowDown className="w-3 h-3 text-teal-600" />
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        ref={boxRef}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] outline-none overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">Cashier deposit reconciliation</h3>
              <p className="text-xs text-slate-500 truncate">
                Match this bank credit to one day&apos;s undeposited cashier collections. No new payments are posted.
              </p>
            </div>
          </div>

          <button
            type="button"
            data-no-enter-confirm
            onClick={onClose}
            disabled={saving}
            className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-slate-700 transition cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Column Workspace */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Pane: Bank Credit & Collection Date Candidates */}
          <aside className="shrink-0 md:w-[330px] lg:w-[350px] border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50/70 flex flex-col min-h-0 max-h-[42vh] md:max-h-none">
            {/* Bank Credit Summary */}
            <div className="px-4 py-3.5 border-b border-slate-200/80 space-y-1.5 shrink-0">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Bank Credit</span>
                <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                  {formatCurrency(tx.amount)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-600 tabular-nums">
                <span className="font-medium text-slate-700">{formatDisplayDate(tx.date)}</span>
                {tx.reference && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-700">{tx.reference}</span>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-500 leading-relaxed line-clamp-2" title={tx.description}>
                {tx.description}
              </p>
            </div>

            {/* Collection Dates List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">Collection dates</span>
                {groups !== null && !older && (
                  <button
                    type="button"
                    data-no-enter-confirm
                    onClick={showOlder}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline cursor-pointer"
                  >
                    Show older dates
                  </button>
                )}
              </div>

              {error && (
                <div
                  className="flex items-start gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"
                  role="alert"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
                  <span>{error}</span>
                </div>
              )}

              {groups === null ? (
                <div className="py-10 text-center">
                  <Loader2 className="animate-spin inline w-5 h-5 text-teal-600" />
                </div>
              ) : groups.length === 0 ? (
                <div className="text-xs text-slate-500 bg-white border border-slate-200 rounded-xl px-3 py-5 text-center">
                  No undeposited school cashier payments{older ? '' : ' in the 10 days before this deposit'}.
                </div>
              ) : (
                <ul className="space-y-1.5" role="listbox" aria-label="Collection dates">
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
                            on
                              ? 'border-teal-500 bg-white ring-2 ring-teal-500/20 shadow-2xs'
                              : 'border-slate-200/90 bg-white/80 hover:bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              {formatDisplayDate(g.date)}
                            </span>
                            <span className="font-mono font-bold text-xs text-slate-900 tabular-nums">
                              {formatCurrency(g.total)}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-500">
                              <span className="font-mono text-slate-400 mr-1.5">{g.date}</span>
                              <span aria-hidden="true">· </span>
                              {g.count} {g.count === 1 ? 'voucher' : 'vouchers'}
                            </span>
                            {g.exact ? (
                              <span className="inline-flex items-center gap-1 font-bold text-emerald-700 shrink-0">
                                <Check className="w-3 h-3" />
                                <span>Matches</span>
                              </span>
                            ) : (
                              <span className="font-semibold text-slate-400 tabular-nums shrink-0">
                                {g.total > tx.amount
                                  ? `+${formatCurrency(g.total - tx.amount)} over`
                                  : `-${formatCurrency(tx.amount - g.total)} short`}
                              </span>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* Right Pane: Vouchers Belonging to Selected Date */}
          <div className="flex-1 min-w-0 flex flex-col bg-white min-h-0">
            {chosen ? (
              <>
                {/* Batch Header */}
                <div className="px-5 py-3.5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <h4 className="text-sm font-bold text-slate-900">
                      {formatDisplayDate(chosen.date)}
                    </h4>
                    <span className="text-xs text-slate-500">
                      {chosen.count} {chosen.count === 1 ? 'voucher' : 'vouchers'}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        chosen.exact ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {chosen.exact
                        ? 'Matches bank credit'
                        : chosen.total > tx.amount
                          ? `${formatCurrency(chosen.total - tx.amount)} over bank credit`
                          : `${formatCurrency(tx.amount - chosen.total)} short of bank credit`}
                    </span>
                  </div>
                </div>

                {/* Vouchers Table: Collection # | Student ID | Student Name | Amount */}
                <div className="flex-1 min-h-0 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200">
                      <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <th
                          className="py-2.5 pl-5 pr-3 whitespace-nowrap"
                          aria-sort={sortField === 'collectionNo' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                        >
                          <button
                            type="button"
                            data-no-enter-confirm
                            onClick={() => toggleColumnSort('collectionNo')}
                            className="group inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                          >
                            <span>Collection #</span>
                            {renderSortIcon('collectionNo')}
                          </button>
                        </th>
                        <th
                          className="py-2.5 px-3 whitespace-nowrap"
                          aria-sort={sortField === 'studentRegNo' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                        >
                          <button
                            type="button"
                            data-no-enter-confirm
                            onClick={() => toggleColumnSort('studentRegNo')}
                            className="group inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                          >
                            <span>Student ID</span>
                            {renderSortIcon('studentRegNo')}
                          </button>
                        </th>
                        <th
                          className="py-2.5 px-3 w-full"
                          aria-sort={sortField === 'studentName' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                        >
                          <button
                            type="button"
                            data-no-enter-confirm
                            onClick={() => toggleColumnSort('studentName')}
                            className="group inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                          >
                            <span>Student Name</span>
                            {renderSortIcon('studentName')}
                          </button>
                        </th>
                        <th
                          className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap"
                          aria-sort={sortField === 'amount' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                        >
                          <button
                            type="button"
                            data-no-enter-confirm
                            onClick={() => toggleColumnSort('amount')}
                            className="group inline-flex items-center justify-end gap-1 hover:text-slate-900 cursor-pointer ml-auto"
                          >
                            <span>Amount</span>
                            {renderSortIcon('amount')}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {sortedPayments.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2.5 pl-5 pr-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                            {p.collectionNo || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                            {p.studentRegNo || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900 truncate max-w-[220px]" title={p.studentName || 'Student'}>
                            {p.studentName || 'Student'}
                          </td>
                          <td className="py-2.5 pl-3 pr-5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatCurrency(p.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Batch Total Bar */}
                <div className="px-5 py-2.5 border-t border-slate-200/80 bg-slate-50/50 flex items-center justify-between text-xs shrink-0">
                  <span className="font-semibold text-slate-600">
                    Batch total ({chosen.count} {chosen.count === 1 ? 'voucher' : 'vouchers'})
                  </span>
                  <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                    {formatCurrency(chosen.total)}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-2.5">
                <div className="w-11 h-11 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400">
                  <Calendar className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-xs">
                  <p className="text-xs font-bold text-slate-800">
                    {groups && groups.length === 0 ? 'No cashier batches found' : 'Select a collection date'}
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {groups && groups.length === 0
                      ? 'Try expanding older dates on the left if the cash deposit came from an earlier day.'
                      : 'Choose a collection date on the left to inspect all vouchers included in that deposit.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-500">
            {chosen && !chosen.exact
              ? 'The selected date total must equal the bank credit exactly.'
              : 'Up / Down choose a date · Enter confirm'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-no-enter-confirm
              onClick={onClose}
              disabled={saving}
              className="inline-flex items-center justify-center h-[34px] px-3.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={!canConfirm}
              className="inline-flex items-center justify-center h-[34px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Saving…' : 'Confirm deposit'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
