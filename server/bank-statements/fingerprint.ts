import crypto from 'crypto';
import type { ParsedTransaction } from './types';
import { toMinor } from './parse-utils';

export interface FingerprintedTransaction extends ParsedTransaction {
  fingerprint: string;
}

/** Version of the fingerprint recipe stored with each transaction (1 = legacy: narration/reference/optional balance). */
export const FINGERPRINT_VERSION = 2;

/**
 * The identity of one bank credit: account + date + amount + the running balance printed after it.
 * Narration and reference are deliberately NOT part of it: a bank (or an operator) may trim or re-wrap them
 * between exports, and the balance chain makes the line unique anyway. The same statement exported as xlsx
 * or csv therefore always produces the same fingerprints.
 * The occurrence number only matters for a malformed repeat of the same (date, amount, balance) triple.
 * Keep `fingerprintBase` in step with the SQL in schema.ts (backfill of old rows).
 */
export const fingerprintBase = (accountKey: string, date: string, amountMinor: number, balanceMinor: number): string =>
  `v2|${accountKey}|${date}|${amountMinor}|${balanceMinor}`;

export function fingerprintAll(accountKey: string, txns: ParsedTransaction[]): FingerprintedTransaction[] {
  const seen = new Map<string, number>();
  return txns.map((t) => {
    if (t.balance === undefined) throw new Error('Every transaction must carry its running balance.');
    const base = fingerprintBase(accountKey, t.date, toMinor(t.amount), toMinor(t.balance));
    const occurrence = (seen.get(base) || 0) + 1;
    seen.set(base, occurrence);
    const fingerprint = crypto.createHash('sha256').update(`${base}|${occurrence}`).digest('hex');
    return { ...t, fingerprint };
  });
}

export const hashBuffer = (buf: Buffer): string => crypto.createHash('sha256').update(buf).digest('hex');
