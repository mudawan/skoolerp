import React from 'react';
import { FeeVoucher, VoucherItem } from '../../types';
import { diffParticulars, formatCurrency, formatPlainAmount, getAppliedFineAmount } from '../../utils/feeMath';

/** What the Reissue confirmation shows. `ok: false` carries the reason Reissue is not possible. */
export type ReissueComparison =
  | { ok: false; error: string }
  | {
      ok: true;
      before: FeeVoucher;
      after: FeeVoucher;
      beforeItems: VoucherItem[];
      afterItems: VoucherItem[];
      fingerprint: string;
      hasChanges: boolean;
    };

type OkComparison = Extract<ReissueComparison, { ok: true }>;

interface Props {
  comparison: OkComparison;
  roundingMultiple: number;
}

const money = (n: number | undefined) => (n === undefined ? '—' : formatCurrency(n));
const plain = (n: number | undefined) => (n === undefined ? '—' : formatPlainAmount(n));

/** Before | After view of a voucher's line items and totals, so Reissue is never confirmed blind. */
export const ReissueComparisonTable: React.FC<Props> = ({ comparison, roundingMultiple }) => {
  const { before, after } = comparison;
  const rows = diffParticulars(comparison.beforeItems, comparison.afterItems);
  const payableAfter = (v: FeeVoucher) => v.netDue + getAppliedFineAmount(v, roundingMultiple);

  return (
    <div className="space-y-2" data-testid="reissue-comparison">
      <p className="text-[11px] text-slate-600">
        Active month: rebuilt from the current fee settings. Other months: only the Flex fields are refreshed. Payments are kept.
      </p>
      {!comparison.hasChanges && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] font-semibold text-slate-700">
          No changes: this voucher already matches the current fee settings.
        </div>
      )}
      <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[55vh] overflow-y-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-100 font-bold text-slate-700 border-b border-slate-200 sticky top-0 z-10">
            <tr>
              <th className="p-2 sm:p-2.5">Line Item</th>
              <th className="p-2 sm:p-2.5 text-right w-24 sm:w-32">Before</th>
              <th className="p-2 sm:p-2.5 text-right w-24 sm:w-32">After</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, i) => {
              const tint =
                r.state === 'changed' ? 'bg-amber-50' : r.state === 'added' ? 'bg-emerald-50' : r.state === 'removed' ? 'bg-rose-50' : '';
              return (
                <tr key={i} className={tint}>
                  <td className="p-2 sm:p-2.5 font-medium text-slate-800">
                    {r.label}
                    {r.state === 'added' && <span className="ml-1.5 text-[9px] font-bold text-emerald-700">NEW</span>}
                    {r.state === 'removed' && <span className="ml-1.5 text-[9px] font-bold text-rose-700">REMOVED</span>}
                  </td>
                  <td
                    className={`p-2 sm:p-2.5 text-right font-bold ${
                      r.state === 'removed'
                        ? 'line-through text-rose-700'
                        : (r.before ?? 0) < 0
                        ? 'text-emerald-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {plain(r.before)}
                  </td>
                  <td
                    className={`p-2 sm:p-2.5 text-right font-bold ${
                      (r.after ?? 0) < 0 ? 'text-emerald-700' : 'text-slate-900'
                    }`}
                  >
                    {plain(r.after)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="divide-y divide-slate-200">
            <tr className="bg-slate-100 font-bold text-slate-800 border-t border-slate-300">
              <td className="p-2 sm:p-2.5 text-[11px] sm:text-xs">NET DUE AMOUNT:</td>
              <td className="p-2 sm:p-2.5 text-right text-teal-700 font-bold text-xs sm:text-sm">{money(before.netDue)}</td>
              <td className="p-2 sm:p-2.5 text-right text-teal-700 font-bold text-xs sm:text-sm">{money(after.netDue)}</td>
            </tr>
            <tr className="bg-rose-50 font-bold text-rose-900 border-t border-rose-200">
              <td className="p-2 sm:p-2.5 text-[10.5px] sm:text-[11px]">PAYABLE AFTER DUE DATE:</td>
              <td className="p-2 sm:p-2.5 text-right text-rose-700 font-bold text-xs sm:text-sm">{money(payableAfter(before))}</td>
              <td className="p-2 sm:p-2.5 text-right text-rose-700 font-bold text-xs sm:text-sm">{money(payableAfter(after))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
