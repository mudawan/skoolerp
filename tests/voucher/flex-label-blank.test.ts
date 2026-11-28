import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasBlankFlexLabel } from '../../src/utils/voucherTheme';

test('blank flex label blocks saving; other heads and filled flex labels do not', () => {
  const ok = [
    { kind: 'Tuition', label: 'Tuition Fee' },
    { kind: 'Flex1', label: 'Lab' },
    { kind: 'Flex2', label: 'Trip' },
    { kind: 'Flex3', label: 'Books' },
    { kind: 'Flex4', label: 'Misc' },
  ];
  assert.equal(hasBlankFlexLabel(ok), false);
  for (const k of ['Flex1', 'Flex2', 'Flex3', 'Flex4']) {
    assert.equal(hasBlankFlexLabel(ok.map((i) => (i.kind === k ? { ...i, label: '' } : i))), true, k);
    assert.equal(hasBlankFlexLabel(ok.map((i) => (i.kind === k ? { ...i, label: '   ' } : i))), true, k + ' spaces');
  }
  assert.equal(hasBlankFlexLabel([{ kind: 'Tuition', label: '' }]), false, 'only flex heads are checked');
});
