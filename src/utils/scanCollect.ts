import { isPaymentMode, DEFAULT_PAYMENT_MODE, type PaymentMode } from './paymentMode';
import { readScannedVoucherNo } from './voucherQr';

/** What the server says about a scanned voucher (server/voucher-scan.ts). It is the whole row: nothing else is looked up. */
export interface ScannedVoucherInfo {
  voucherId: string;
  voucherNo: string;
  studentId: string;
  studentName: string;
  regNo: string;
  className: string | null;
  month: string;
  netDue: number;
  amountPaid: number;
  status: string;
}

export type ScanPrecheck = { ok: true; code: string } | { ok: false; reason: string };

/**
 * The only checks made on the screen: the code is not empty and is not already in the list. Whether the voucher
 * exists and may take a payment is decided by the server, so every scan screen follows the same rules.
 */
export function precheckScan(raw: string, inList: { voucherNo: string }[]): ScanPrecheck {
  const code = readScannedVoucherNo(raw);
  if (!code) return { ok: false, reason: 'Empty scan.' };
  const wanted = code.toLowerCase();
  if (inList.some((r) => (r.voucherNo || '').toLowerCase() === wanted)) return { ok: false, reason: `${code} is already in the list.` };
  return { ok: true, code };
}

/** One voucher in the Scan & Collect list, as sent to the context to be recorded. */
export interface ScanCollectRow {
  voucherId: string;
  voucherNo: string;
  studentId: string;
  month: string;
  netDue: number;
  amountPaid: number;
  fine: number;
  /** The amount received for an already-paid voucher; ignored while a balance remains. */
  amount?: number;
  date: string;
  paymentMode: PaymentMode;
}

type Balance = { netDue: number; amountPaid: number };

/** True when the voucher has no balance left, so the operator must type the amount received. */
export const isSettled = (v: Balance): boolean => (v.netDue || 0) - (v.amountPaid || 0) <= 0;

/** Amount still due on a voucher, as printed on it (already rounded when it was issued). */
export const voucherRemaining = (v: Balance): number => Math.max(0, (v.netDue || 0) - (v.amountPaid || 0));

/** Base amount collected for a list row: the remaining balance, or what the operator typed for a settled voucher. */
export const rowBaseAmount = (v: Balance, typedAmount: string): number =>
  isSettled(v) ? Math.max(0, Number(typedAmount) || 0) : voucherRemaining(v);

// ---- Remembered window settings (browser storage, per school) ------------------------------------------
export interface ScanSettings {
  date: string;
  mode: PaymentMode;
  muted: boolean;
  cameraId: string;
}

export const todayISO = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const scanSettingsKey = (institutionId?: string) => `skooler.scanCollect.v1.${institutionId || 'default'}`;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function hasSavedScanDate(storage: Pick<Storage, 'getItem'> | undefined, key: string): boolean {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return false;
    const p = JSON.parse(raw);
    return typeof p?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date);
  } catch {
    return false;
  }
}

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
 * Bank statements scan popup: whether the operator left the camera on last time, so the next popup can open it.
 * Kept under its own key so it never clashes with the Scan & Collect window's settings.
 */
export const bankCameraKey = (institutionId?: string) => `skooler.bankScan.camera.v1.${institutionId || 'default'}`;

export function loadBankCameraPref(storage: StorageLike | undefined, key: string): boolean {
  try {
    return storage?.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function saveBankCameraPref(storage: StorageLike | undefined, key: string, on: boolean): void {
  try {
    storage?.setItem(key, on ? '1' : '0');
  } catch {
    /* storage unavailable: the popup still works, it just forgets next time */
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
