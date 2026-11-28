import { isPaymentMode, DEFAULT_PAYMENT_MODE, type PaymentMode } from './paymentMode';

// The payment mode the operator last chose, kept for this browser session only (cleared when the tab is closed).
// A cashier who is recording cash collections keeps getting School Cashier until they pick something else.
const KEY = 'skooler.lastPaymentMode.v1';

export function loadLastPaymentMode(): PaymentMode {
  try {
    const v = sessionStorage.getItem(KEY);
    if (isPaymentMode(v)) return v;
  } catch {
    // storage unavailable (private window, blocked): fall back to the default
  }
  return DEFAULT_PAYMENT_MODE;
}

export function saveLastPaymentMode(mode: PaymentMode): void {
  try {
    sessionStorage.setItem(KEY, mode);
  } catch {
    // ignore
  }
}
