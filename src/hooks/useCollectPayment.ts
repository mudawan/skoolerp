import React, { useCallback, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { FeeVoucher, VoucherItem } from '../types';
import { formatCurrency, getEffectiveMultiple, roundUpToMultiple } from '../utils/feeMath';
import { loadLastPaymentMode, saveLastPaymentMode } from '../utils/lastPaymentMode';
import type { PaymentMode } from '../utils/paymentMode';
import { hasBlankFlexLabel } from '../utils/voucherTheme';

const todayISO = () => new Date().toISOString().split('T')[0];

/** What a fully paid voucher starts with: nothing, so a stray Enter cannot post a second full payment. */
export const initialCollectAmount = (v: Pick<FeeVoucher, 'netDue' | 'amountPaid'>): number | string => {
  const remaining = Math.max(0, v.netDue - v.amountPaid);
  return remaining > 0 ? remaining : '';
};

export interface CollectPaymentApi {
  isOpen: boolean;
  voucher: FeeVoucher | null;
  items: VoucherItem[];
  setItems: (items: VoucherItem[]) => void;
  amount: number | string;
  setAmount: (v: number | string) => void;
  mode: PaymentMode;
  setMode: (m: PaymentMode) => void;
  refNo: string;
  setRefNo: (v: string) => void;
  notes: string;
  setNotes: (v: string) => void;
  date: string;
  setDate: (v: string) => void;
  dynamicNetDue: number;
  dynamicRemaining: number;
  roundingEnabled: boolean;
  roundingMultiple: number;
  /** Opens the modal. With a voucher it is already chosen; without one the modal opens on its voucher picker. */
  open: (voucher?: FeeVoucher | null, opts?: { notes?: string }) => void;
  /** Chooses (or switches to) a voucher while the modal is open. */
  select: (voucher: FeeVoucher | null) => void;
  close: () => void;
  saveLineItems: () => Promise<void>;
  submit: (e?: React.FormEvent) => Promise<void>;
}

/**
 * Everything a "record fee collection" modal needs, in one place, so the Collections, Vouchers,
 * Defaulters and Student Ledger screens all behave identically.
 */
export function useCollectPayment(): CollectPaymentApi {
  const { collectVoucherPayment, updateVoucherParticulars, showToast, roundingEnabled, roundingMultiple, financialSaving, students } = useApp();

  const [isOpen, setIsOpen] = useState(false);
  const [voucher, setVoucher] = useState<FeeVoucher | null>(null);
  const [items, setItems] = useState<VoucherItem[]>([]);
  const [amount, setAmount] = useState<number | string>('');
  const [mode, setModeState] = useState<PaymentMode>(loadLastPaymentMode);
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(todayISO);

  const dynamicNetDue = useMemo(() => {
    if (items.length > 0) {
      const mult = getEffectiveMultiple(roundingEnabled, roundingMultiple, voucher?.roundingMultiple);
      return roundUpToMultiple(items.reduce((sum, p) => sum + (Number(p.amount) || 0), 0), mult);
    }
    return voucher ? voucher.netDue : 0;
  }, [items, voucher, roundingEnabled, roundingMultiple]);

  const dynamicRemaining = useMemo(
    () => (voucher ? Math.max(0, dynamicNetDue - voucher.amountPaid) : 0),
    [dynamicNetDue, voucher]
  );

  const setMode = useCallback((m: PaymentMode) => {
    setModeState(m);
    saveLastPaymentMode(m);
  }, []);

  const select = useCallback((v: FeeVoucher | null) => {
    setVoucher(v);
    setItems(v ? v.particulars.map((p) => ({ ...p })) : []);
    setAmount(v ? initialCollectAmount(v) : '');
  }, []);

  const open = useCallback(
    (v?: FeeVoucher | null, opts?: { notes?: string }) => {
      select(v ?? null);
      setModeState(loadLastPaymentMode());
      setRefNo('');
      setNotes(opts?.notes ?? '');
      setDate(todayISO());
      setIsOpen(true);
    },
    [select]
  );

  const close = useCallback(() => {
    setIsOpen(false);
    setVoucher(null);
  }, []);

  const saveLineItems = useCallback(async () => {
    if (!voucher) return;
    if (hasBlankFlexLabel(items)) {
      showToast('Enter a name for every fee head before saving.', 'error');
      return;
    }
    const res = await updateVoucherParticulars(voucher.id, items);
    if (res.success) {
      showToast('Voucher line items and totals updated successfully!', 'success');
      if (res.voucher) setVoucher(res.voucher);
    } else {
      showToast(res.error || 'Failed to update voucher particulars', 'error');
    }
  }, [voucher, items, updateVoucherParticulars, showToast]);

  const submit = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!voucher || financialSaving) return;
      if (hasBlankFlexLabel(items)) {
        showToast('Enter a name for every fee head before collecting.', 'error');
        return;
      }
      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) {
        showToast('Please enter a collection amount greater than zero.', 'error');
        return;
      }
      const res = await collectVoucherPayment(
        voucher.id,
        numAmount,
        mode,
        refNo.trim() || undefined,
        notes.trim() || undefined,
        date || undefined,
        items
      );
      if (res.success) {
        saveLastPaymentMode(mode);
        const student = students.find((s) => s.id === voucher.studentId);
        showToast(`Recorded ${formatCurrency(numAmount)} payment for ${voucher.voucherNo} (${student?.name || 'Student'}).`, 'success');
        close();
      } else {
        showToast(res.error || 'Failed to record fee collection', 'error');
      }
    },
    [voucher, financialSaving, amount, mode, refNo, notes, date, items, collectVoucherPayment, showToast, students, close]
  );

  return {
    isOpen, voucher, items, setItems, amount, setAmount, mode, setMode, refNo, setRefNo, notes, setNotes, date, setDate,
    dynamicNetDue, dynamicRemaining, roundingEnabled, roundingMultiple, open, select, close, saveLineItems, submit,
  };
}
