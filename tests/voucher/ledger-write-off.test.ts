import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getStudentLedgerSummary } from '../../src/utils/feeMath';
import { planWriteOff } from '../../src/utils/writeOff';
import { buildLedgerWriteOffLines, ledgerRowStatus, isOpenLedgerStatus, sumWriteOffLines } from '../../src/utils/ledgerWriteOff';

const mk = (id: string, month: string, net: number, paid: number, status: string, extra: any = {}) =>
  ({
    id, voucherNo: id, studentId: 's1', month, classId: 'c', issueDate: '', dueDate: '', createdDate: `${month}-05`,
    particulars: [{ kind: 'Tuition', label: 'Tuition Fee', amount: net }],
    grossTotal: net, discountTotal: 0, prevBalance: 0, lateFeeRate: 0, roundingMultiple: 1,
    netDue: net, amountPaid: paid, status, ...extra,
  }) as any;

const wo = (id: string, amount: number, date: string, extra: any = {}) =>
  ({ id, writeOffNo: `WO-${id}`, studentId: 's1', month: '2026-11', date, amount, reason: 'Left school', sources: [], ...extra }) as any;

test('ledger equation: billed - paid - written off = outstanding after a write-off', () => {
  const list = [mk('sep', '2026-09', 3000, 3000, 'Paid'), mk('oct', '2026-10', 3000, 1000, 'Partial'), mk('nov', '2026-11', 3000, 0, 'Issued')];
  const r = planWriteOff(list, 's1', '2026-11', 'w1');
  assert.ok(r.ok);
  if (!r.ok) return;
  const after = list.map((v) => r.plan.updated.find((u) => u.id === v.id) || v);
  const lines = buildLedgerWriteOffLines([wo('w1', r.plan.outstanding, '2026-11-20')], 's1');
  const written = sumWriteOffLines(lines);
  const paid = 4000;
  const s = getStudentLedgerSummary(after, 's1', paid, undefined, written);
  assert.equal(s.outstanding, 0);
  assert.equal(s.writtenOff, written);
  assert.equal(s.billed - paid - s.writtenOff, s.outstanding);
});

test('without write-offs the summary reports writtenOff 0', () => {
  const s = getStudentLedgerSummary([mk('a', '2026-10', 1000, 400, 'Partial')], 's1', 400);
  assert.equal(s.writtenOff, 0);
  assert.equal(s.billed - 400 - s.writtenOff, s.outstanding);
});

test('reversed write-offs and other students are not ledger lines; lines sorted by date', () => {
  const lines = buildLedgerWriteOffLines(
    [wo('b', 50, '2026-11-25'), wo('a', 100, '2026-11-20'), wo('r', 70, '2026-11-21', { reversedAt: '2026-11-22' }), wo('x', 9, '2026-11-20', { studentId: 's2' })],
    's1'
  );
  assert.deepEqual(lines.map((l) => l.id), ['a', 'b']);
  assert.equal(sumWriteOffLines(lines), 150);
});

test('row status: written off, paid, partial, carried, issued', () => {
  assert.equal(ledgerRowStatus({ status: 'Carried', netDue: 1000, writeOffId: 'w' } as any, 0), 'Written off');
  assert.equal(ledgerRowStatus({ status: 'Carried', netDue: 1000 } as any, 0), 'Carried');
  assert.equal(ledgerRowStatus({ status: 'Issued', netDue: 1000 } as any, 1000), 'Paid');
  assert.equal(ledgerRowStatus({ status: 'Issued', netDue: 1000 } as any, 300), 'Partial');
  assert.equal(ledgerRowStatus({ status: 'Issued', netDue: 1000 } as any, 0), 'Issued');
});

test('only Issued/Partial count as unpaid vouchers; reversed write-off returns voucher to normal display', () => {
  assert.equal(isOpenLedgerStatus('Written off'), false);
  assert.equal(isOpenLedgerStatus('Carried'), false);
  assert.equal(isOpenLedgerStatus('Partial'), true);
  assert.equal(ledgerRowStatus({ status: 'Partial', netDue: 1000, writeOffId: undefined } as any, 400), 'Partial');
});
