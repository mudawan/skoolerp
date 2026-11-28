import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLastPaymentMode, saveLastPaymentMode } from '../../src/utils/lastPaymentMode';

function stubStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  (globalThis as any).sessionStorage = {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => { data[k] = v; },
  };
}

test('the last chosen payment mode is remembered for the session, defaulting to Bank Deposit', () => {
  stubStorage();
  assert.equal(loadLastPaymentMode(), 'BankDeposit');
  saveLastPaymentMode('SchoolCashier');
  assert.equal(loadLastPaymentMode(), 'SchoolCashier');
  saveLastPaymentMode('OnlineTransfer');
  assert.equal(loadLastPaymentMode(), 'OnlineTransfer');
});

test('an unknown stored value or unavailable storage falls back to the default', () => {
  stubStorage({ 'skooler.lastPaymentMode.v1': 'Cheque' });
  assert.equal(loadLastPaymentMode(), 'BankDeposit');
  (globalThis as any).sessionStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(loadLastPaymentMode(), 'BankDeposit');
  assert.doesNotThrow(() => saveLastPaymentMode('SchoolCashier'));
});
