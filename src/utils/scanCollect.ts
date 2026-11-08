import type { FeeVoucher } from '../types';
import { isPaymentMode, DEFAULT_PAYMENT_MODE, type PaymentMode } from './paymentMode';
import { readScannedVoucherNo } from './voucherQr';

export type ScanCheck = { ok: true; voucher: FeeVoucher } | { ok: false; reason: string };

/** Decides whether a scanned code can be added to the collection list. Nothing is written here. */
export function checkScannedVoucher(
  raw: string,
  vouchers: FeeVoucher[],
  alreadyInList: string[],
  isMonthLocked: (month: string) => boolean,
  formatMonth: (month: string) => string = (m) => m
): ScanCheck {
  const code = readScannedVoucherNo(raw);
  if (!code) return { ok: false, reason: 'Empty scan.' };
  const wanted = code.toLowerCase();
  const voucher = vouchers.find((v) => (v.voucherNo || '').toLowerCase() === wanted);
  if (!voucher) {
    return { ok: false, reason: `No voucher "${code}" found. It may belong to a closed month or another school.` };
  }
  const label = voucher.voucherNo;
  if (alreadyInList.includes(voucher.id)) return { ok: false, reason: `${label} is already in the list.` };
  if (voucher.status === 'Reversed') return { ok: false, reason: `${label} was reversed and cannot accept payment.` };
  if (voucher.status === 'Carried') return { ok: false, reason: `${label} was carried forward; collect against the newer voucher.` };
  if (isMonthLocked(voucher.month)) return { ok: false, reason: `${formatMonth(voucher.month)} is closed for ${label}.` };
  const remaining = Math.max(0, (voucher.netDue || 0) - (voucher.amountPaid || 0));
  if (voucher.status === 'Paid' || remaining <= 0) return { ok: false, reason: `${label} is already paid.` };
  if (vouchers.some((v) => v.studentId === voucher.studentId && v.status !== 'Reversed' && v.month > voucher.month)) {
    return { ok: false, reason: `${label} is not the student's latest voucher.` };
  }
  return { ok: true, voucher };
}

/** Amount still due on a voucher, as printed on it (already rounded when it was issued). */
export const voucherRemaining = (v: FeeVoucher): number => Math.max(0, (v.netDue || 0) - (v.amountPaid || 0));

// ---- Remembered window settings (browser storage, per school) ------------------------------------------
export interface ScanSettings {
  date: string;
  mode: PaymentMode;
  muted: boolean;
  cameraId: string;
}

export const todayISO = (): string => new Date().toISOString().split('T')[0];

export const scanSettingsKey = (institutionId?: string) => `skooler.scanCollect.v1.${institutionId || 'default'}`;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function loadScanSettings(storage: StorageLike | undefined, key: string): ScanSettings {
  const fallback: ScanSettings = { date: todayISO(), mode: DEFAULT_PAYMENT_MODE, muted: false, cameraId: '' };
  try {
    const raw = storage?.getItem(key);
    if (!raw) return fallback;
    const p = JSON.parse(raw);
    return {
      date: typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : fallback.date,
      mode: isPaymentMode(p.mode) ? p.mode : fallback.mode,
      muted: p.muted === true,
      cameraId: typeof p.cameraId === 'string' ? p.cameraId : '',
    };
  } catch {
    return fallback;
  }
}

export function saveScanSettings(storage: StorageLike | undefined, key: string, s: ScanSettings): void {
  try {
    storage?.setItem(key, JSON.stringify(s));
  } catch {
    /* storage unavailable or full: the window still works, it just forgets next time */
  }
}

/**
 * A hardware scanner types a whole code in a burst. True when the keystroke times (ms) of one entry show
 * that: at least 6 keys and an average gap under 40 ms (a person types at 100 ms or more).
 */
export function looksLikeScannerBurst(keyTimes: number[]): boolean {
  if (keyTimes.length < 6) return false;
  const gaps = keyTimes.slice(1).map((t, i) => t - keyTimes[i]);
  return gaps.reduce((a, b) => a + b, 0) / gaps.length < 40;
}
