import React, { useEffect, useRef } from 'react';
import { PAYMENT_MODES, paymentModeText, type PaymentMode } from '../../utils/paymentMode';
import { formatCurrency, formatMonthName, getEffectiveMultiple, roundUpToMultiple, getCurrencyCode } from '../../utils/feeMath';
import { useApp } from '../../context/AppContext';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import type { CollectPaymentApi } from '../../hooks/useCollectPayment';
import { VoucherParticularsEditor } from '../VoucherParticularsEditor';
import { hasBlankFlexLabel } from '../../utils/voucherTheme';
import { DatePicker } from '../DatePicker';
import { StudentAvatar } from '../StudentAvatar';
import { Coins, Info, Receipt, Search, X } from 'lucide-react';
import { NumericInput } from '../NumericInput';

export type CollectMode = PaymentMode;

interface CollectPaymentModalProps {
  collect: CollectPaymentApi;
  /** Voucher search shown in the header while no voucher is chosen (Collections screen). */
  picker?: React.ReactNode;
  /** Show the picker even though a voucher is chosen (the operator is switching vouchers). */
  showPicker?: boolean;
  /** Called instead of closing when Esc/close is pressed while the picker is open. */
  onRequestClose?: () => boolean | void;
  /** Shows a "Change Voucher" button beside the student (Collections screen). */
  onChangeVoucher?: () => void;
  themeColor?: string;
}

export const CollectPaymentModal: React.FC<CollectPaymentModalProps> = ({ collect, picker, showPicker, onRequestClose, onChangeVoucher, themeColor }) => {
  const {
    voucher, items, setItems, amount, setAmount, mode, setMode, refNo, setRefNo, notes, setNotes, date, setDate,
    dynamicNetDue, dynamicRemaining, roundingEnabled, roundingMultiple,
    saveLineItems: onSaveLineItems, submit: onSubmit, close: onClose,
  } = collect;
  const { classes, financialSaving, students } = useApp();
  const student = voucher ? students.find((s) => s.id === voucher.studentId) : undefined;
  const studentClass = voucher
    ? classes.find((c) => c.id === voucher.classId || c.id === student?.classId)
    : undefined;
  const choosingVoucher = !voucher || !!showPicker;
  const rootRef = useRef<HTMLDivElement>(null);

  // One Esc closes this modal only (the picker's own dropdown gets the first Esc).
  useEscapeKey(() => {
    if (onRequestClose && onRequestClose() === true) return;
    onClose();
  }, true, 50);

  // Keyboard-first: the caret starts in the voucher search, then moves to the amount once a voucher is chosen.
  useEffect(() => {
    const t = setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      const target = choosingVoucher
        ? root.querySelector<HTMLInputElement>('input[data-collect-picker]')
        : root.querySelector<HTMLInputElement>('input[data-collect-amount]');
      target?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, [choosingVoucher, voucher?.id]);

  return (
    <div ref={rootRef} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-4xl w-full p-3 sm:p-5 shadow-2xl space-y-3 my-auto animate-in fade-in duration-200 border border-slate-200/80 max-h-[calc(100vh-1.5rem)] sm:max-h-[calc(100vh-2.5rem)] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 shrink-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200 shrink-0">
              <Coins className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">Record Fee Collection</h3>
                {voucher && (
                  <>
                <span className="font-mono font-bold text-[11px] sm:text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md">
                  {voucher.voucherNo}
                </span>
                <span
                  className={`text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                    voucher.status === 'Paid'
                      ? 'bg-emerald-100 text-emerald-800'
                      : voucher.status === 'Partial'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {voucher.status}
                </span>
                  </>
                )}
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 truncate hidden xs:block">
                Collect full, remaining, or partial fee payments directly
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {picker && choosingVoucher ? (
          picker
        ) : (
          voucher && (
            <>
        <div className="bg-slate-50/90 rounded-xl p-2.5 sm:px-3 sm:py-2 border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 shrink-0">
          {/* Student Info */}
          <div className="flex items-center gap-2.5 min-w-0">
            <StudentAvatar
              photoUrl={student?.photoUrl}
              name={student?.name || 'Student'}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                  {student?.name || 'Unknown Student'}
                </h4>
                {onChangeVoucher && (
                  <button
                    type="button"
                    onClick={onChangeVoucher}
                    className="text-[10px] font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200/80 px-1.5 py-0.5 rounded cursor-pointer transition inline-flex items-center gap-1 shrink-0"
                    title="Choose a different voucher"
                  >
                    <Search className="w-2.5 h-2.5" />
                    Change Voucher
                  </button>
                )}
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 font-mono flex items-center gap-1 sm:gap-1.5 flex-wrap">
                <span className="font-semibold">{voucher.voucherNo}</span>
                {student?.regNo && (
                  <>
                    <span>&bull;</span>
                    <span>Reg: {student.regNo}</span>
                  </>
                )}
                {studentClass?.name && (
                  <>
                    <span>&bull;</span>
                    <span>Class: {studentClass.name}</span>
                  </>
                )}
                <span>&bull;</span>
                <span>{formatMonthName(voucher.month)}</span>
              </p>
            </div>
          </div>

          {/* 3 Metric Pills */}
          <div className="grid grid-cols-3 gap-1 sm:gap-1.5 font-mono text-center shrink-0">
            <div className="bg-white px-1.5 sm:px-2 py-1 rounded-md border border-slate-200 min-w-0">
              <div className="text-[8px] sm:text-[9px] text-slate-500 font-sans font-medium">Original Due</div>
              <div className="font-bold text-slate-800 text-[10px] sm:text-xs truncate">
                {formatCurrency(voucher.netDue)}
              </div>
            </div>
            <div className="bg-white px-1.5 sm:px-2 py-1 rounded-md border border-slate-200 min-w-0">
              <div className="text-[8px] sm:text-[9px] text-slate-500 font-sans font-medium">Already Paid</div>
              <div className="font-bold text-emerald-700 text-[10px] sm:text-xs truncate">
                {formatCurrency(voucher.amountPaid)}
              </div>
            </div>
            <div className="bg-emerald-50 px-1.5 sm:px-2 py-1 rounded-md border border-emerald-200 min-w-0">
              <div className="text-[8px] sm:text-[9px] text-emerald-800 font-sans font-bold">
                {voucher.amountPaid >= dynamicNetDue ? 'Settlement' : 'Remaining'}
              </div>
              <div className="font-black text-emerald-800 text-[10px] sm:text-xs truncate">
                {voucher.amountPaid >= dynamicNetDue
                  ? voucher.amountPaid > dynamicNetDue
                    ? `+${formatCurrency(voucher.amountPaid - dynamicNetDue)} Adv`
                    : 'Settled'
                  : formatCurrency(dynamicRemaining)}
              </div>
            </div>
          </div>
        </div>

            </>
          )
        )}

        {/* Main Content Grid: Left & Right Panes */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-3.5 items-stretch overflow-y-auto flex-1 min-h-0 pr-0.5">
          {/* Left Pane: Particulars Editor */}
          <div className="lg:col-span-6 flex flex-col min-h-[220px] lg:h-full lg:min-h-0 w-full">
            {voucher ? (
            <VoucherParticularsEditor
              compact={true}
              items={items}
              onChange={(updated) => {
                setItems(updated);
                const mult = getEffectiveMultiple(
                  roundingEnabled,
                  roundingMultiple,
                  voucher?.roundingMultiple
                );
                const newNet = Math.max(
                  0,
                  roundUpToMultiple(
                    updated.reduce((s, p) => s + (Number(p.amount) || 0), 0),
                    mult
                  )
                );
                const newRem = Math.max(0, newNet - (voucher.amountPaid || 0));
                if (Number(amount) === dynamicRemaining && newRem >= 0) {
                  setAmount(newRem);
                }
              }}
              originalItems={voucher.particulars}
              onResetToOriginal={() => {
                setItems(voucher.particulars.map((p) => ({ ...p })));
                const rem = Math.max(0, voucher.netDue - voucher.amountPaid);
                setAmount(rem > 0 ? rem : voucher.netDue);
              }}
              onSaveLineItems={onSaveLineItems}
              amountPaid={voucher.amountPaid}
              studentId={voucher.studentId}
            />
            ) : (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-6 text-center flex flex-col items-center justify-center h-full min-h-[160px]">
            <div className="p-2.5 bg-white text-slate-400 rounded-full mb-2 border border-slate-200 shadow-2xs">
              <Receipt className="w-4 h-4 text-teal-600" />
            </div>
            <div className="font-bold text-slate-700 text-xs mb-1">Fee Heads &amp; Breakdown</div>
            <p className="text-[11px] text-slate-500 max-w-xs">
              Select a fee voucher in the header above to review, customize, and save particulars.
            </p>
          </div>
            )}
          </div>

          {/* Right Pane: Collection Form */}
          <div className="lg:col-span-6 flex flex-col min-h-[260px] lg:h-full lg:min-h-0 w-full">
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs flex flex-col w-full h-full">
              {/* Header Bar */}
              <div className="bg-slate-50 border-b border-slate-200 px-2.5 py-1.5 sm:px-3 sm:py-2 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <Coins className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="font-bold text-xs text-slate-800">Collection & Payment Details</span>
                </div>
                {voucher && (
                  <span className="text-[10px] font-medium text-slate-500 font-mono">
                    {formatMonthName(voucher.month)}
                  </span>
                )}
              </div>

              {/* Form Content */}
              <form
                onSubmit={onSubmit}
                onKeyDown={(e) => {
                  // Enter records (as Confirm & Post does); a held-down key must not.
                  if (e.key === 'Enter' && e.repeat) e.preventDefault();
                }}
                className="flex flex-col justify-between flex-1 min-h-0 text-xs"
              >
                <div className="p-3 sm:p-3.5 overflow-y-auto flex-1 space-y-2.5 bg-slate-50/40">
                  {/* Amount Section */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                      <label className="block font-bold text-slate-700 text-[11px]">
                        Collection Amount ({getCurrencyCode()}) *
                      </label>
                      {dynamicRemaining > 0 ? (
                        <button
                          type="button"
                          onClick={() => setAmount(dynamicRemaining)}
                          className="text-[10px] sm:text-[11px] text-teal-600 hover:text-teal-800 font-bold hover:underline cursor-pointer"
                        >
                          Auto-fill Remaining ({formatCurrency(dynamicRemaining)})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAmount(dynamicNetDue)}
                          className="text-[10px] sm:text-[11px] text-emerald-700 hover:text-emerald-900 font-bold hover:underline cursor-pointer"
                        >
                          Fill Voucher Fee ({formatCurrency(dynamicNetDue)})
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">
                        {getCurrencyCode()}
                      </span>
                      <NumericInput

                        step="1"
                        required
                        min="1"
                        data-collect-amount
                        disabled={!voucher}
                        value={amount}
                        onWheel={(e) => (e.target as HTMLElement).blur()}
                        onChange={(e) =>
                          setAmount(e.target.value === '' ? '' : Number(e.target.value))
                        }
                        className="w-full h-[38px] pl-12 pr-3 bg-white border border-slate-200 rounded-lg font-bold text-sm text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                        placeholder={voucher ? 'Enter Amount' : 'Select voucher first'}
                      />
                    </div>

                    {/* Quick suggestion chips */}
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {dynamicRemaining > 0 ? (
                        <button
                          type="button"
                          onClick={() => setAmount(dynamicRemaining)}
                          className="px-2 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 rounded-md text-[10px] font-bold transition cursor-pointer"
                        >
                          Full Balance: {formatCurrency(dynamicRemaining)}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAmount(dynamicNetDue)}
                          className="px-2 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 rounded-md text-[10px] font-bold transition cursor-pointer"
                        >
                          Fill Fee: {formatCurrency(dynamicNetDue)}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setAmount(dynamicNetDue)}
                        className="px-2 py-1 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-md text-[10px] font-semibold transition cursor-pointer"
                      >
                        Net Due: {formatCurrency(dynamicNetDue)}
                      </button>
                    </div>

                    {typeof amount === 'number' && amount > dynamicRemaining && (
                      <div className="mt-1.5 flex items-center gap-1.5 bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-md px-2 py-1">
                        <Info className="w-3 h-3 shrink-0" />
                        <span className="text-[10px] font-medium">
                          Excess {formatCurrency(amount - dynamicRemaining)} to be held as credit / advance.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Payment Mode & Date */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Payment Mode *
                      </label>
                      <select
                        value={mode}
                        disabled={!voucher}
                        onChange={(e) => setMode(e.target.value as CollectMode)}
                        className="w-full h-[38px] px-2.5 bg-white border border-slate-200 rounded-lg font-semibold text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      >
                        {PAYMENT_MODES.map((m) => (
                          <option key={m} value={m}>
                            {paymentModeText(m)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Collection Date *
                      </label>
                      <DatePicker
                        value={date}
                        disabled={!voucher}
                        required
                        themeColor={themeColor || 'teal'}
                        onChange={(newDate) => setDate(newDate)}
                        idPrefix="voucher-collect-date"
                        placeholder="Select Collection Date"
                        className="w-full"
                      />
                    </div>
                  </div>

                  {/* Compacted Bank Ref & Notes */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Bank Ref / Slip #
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. TXN-988471"
                        value={refNo}
                        disabled={!voucher}
                        onChange={(e) => setRefNo(e.target.value)}
                        className="w-full h-[38px] px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Notes (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="Optional receipt notes"
                        value={notes}
                        disabled={!voucher}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full h-[38px] px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Modal Footer Controls */}
                <div className="bg-slate-50 border-t border-slate-200 p-2.5 sm:px-3 sm:py-2.5 flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-100 cursor-pointer font-semibold text-xs transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!voucher || Number(amount) <= 0 || financialSaving || hasBlankFlexLabel(items)}
                    title={hasBlankFlexLabel(items) ? 'Enter a name for every fee head first' : undefined}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg shadow-xs transition cursor-pointer text-xs disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Confirm & Post ({amount ? formatCurrency(Number(amount)) : formatCurrency(0)})</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

