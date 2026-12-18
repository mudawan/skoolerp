// Upload continuity: does a new statement chain onto what is already loaded for the same bank account?
// Pure functions (no database) so the rules can be tested on their own. Money is in minor units.

import type { ChainSummary, LedgerRow } from './types';

export interface UploadAnchor {
  id: string;
  filename: string;
  periodFrom: string;
  periodTo: string;
  /** Balance before the first row / after the last row / on the first row of that statement. */
  openingBalance: number;
  closingBalance: number;
  firstBalance: number;
  uploadedAt: string;
}

/** How the new statement relates to the ones already loaded for this account. */
export type ChainStatus = 'first' | 'legacy' | 'continues' | 'overlaps' | 'catch-up' | 'within';

export interface ContinuityResult {
  ok: boolean;
  status?: ChainStatus;
  message?: string;
}

const m2 = (minor: number) => (minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The rules, in plain words:
 *  - First statement for an account: accepted; its own balance chain was already checked row by row.
 *  - Later in time: it must start from the closing balance of the latest loaded statement, or overlap it and pass
 *    through that closing balance on the same date.
 *  - Earlier in time (a catch-up): it must end on the opening balance of the earliest loaded statement, or overlap it.
 *  - Entirely inside the loaded period: accepted here; the service then requires every credit to be one already loaded.
 *  - Anything else is refused: balances do not continue.
 */
export function checkContinuity(anchors: UploadAnchor[], hasLegacy: boolean, chain: ChainSummary, ledger: LedgerRow[]): ContinuityResult {
  if (anchors.length === 0) return { ok: true, status: hasLegacy ? 'legacy' : 'first' };

  const byTo = [...anchors].sort((a, b) => a.periodTo.localeCompare(b.periodTo) || a.uploadedAt.localeCompare(b.uploadedAt));
  const byFrom = [...anchors].sort((a, b) => a.periodFrom.localeCompare(b.periodFrom) || a.uploadedAt.localeCompare(b.uploadedAt));
  const latest = byTo[byTo.length - 1];
  const earliest = byFrom[0];

  if (chain.firstDate >= earliest.periodFrom && chain.lastDate <= latest.periodTo) return { ok: true, status: 'within' };

  const hasRow = (date: string, balance: number) => ledger.some((l) => l.date === date && l.balance === balance);

  const startsAfter = chain.firstDate >= latest.periodTo;
  if (startsAfter && chain.openingBalance === latest.closingBalance) return { ok: true, status: 'continues' };
  if (chain.lastDate >= latest.periodTo && hasRow(latest.periodTo, latest.closingBalance)) return { ok: true, status: 'overlaps' };

  const endsBefore = chain.lastDate <= earliest.periodFrom;
  if (endsBefore && chain.closingBalance === earliest.openingBalance) return { ok: true, status: 'catch-up' };
  if (chain.firstDate <= earliest.periodFrom && hasRow(earliest.periodFrom, earliest.firstBalance)) return { ok: true, status: 'catch-up' };

  if (startsAfter) {
    return {
      ok: false,
      message:
        `Balances do not continue. This statement starts on ${chain.firstDate} from a balance of ${m2(chain.openingBalance)}, but the last loaded balance for this account is ` +
        `${m2(latest.closingBalance)} on ${latest.periodTo} (from "${latest.filename}"). A statement in between may be missing, or this file belongs to a different account.`,
    };
  }
  if (endsBefore) {
    return {
      ok: false,
      message:
        `Balances do not continue. This statement ends on ${chain.lastDate} at a balance of ${m2(chain.closingBalance)}, but the earliest loaded statement ` +
        `("${earliest.filename}") starts from ${m2(earliest.openingBalance)} on ${earliest.periodFrom}. A statement in between may be missing, or this file belongs to a different account.`,
    };
  }
  return {
    ok: false,
    message:
      `Balances do not continue. This statement (${chain.firstDate} to ${chain.lastDate}) overlaps statements already loaded for this account ` +
      `(${earliest.periodFrom} to ${latest.periodTo}), but its balances do not agree with them. Check that it is the right account and that no rows were edited.`,
  };
}
