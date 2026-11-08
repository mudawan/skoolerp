import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PERMISSION_CODES, ROLE_PRESET_PERMISSIONS, SPECIALTY_PRESETS, isPermissionAllowed } from '../../src/utils/permissions';

test('dashboard.financials exists and the standard roles keep their dashboard figures', () => {
  assert.ok(ALL_PERMISSION_CODES.includes('dashboard.financials'));
  assert.ok(ROLE_PRESET_PERMISSIONS.Admin.includes('dashboard.financials'));
  assert.ok(ROLE_PRESET_PERMISSIONS.Accountant.includes('dashboard.financials'));
  assert.ok(ROLE_PRESET_PERMISSIONS.Viewer.includes('dashboard.financials'));
});

test('the executive preset sees figures and reports but not the fee screens', () => {
  const exec = SPECIALTY_PRESETS.find((p) => p.id === 'executive')!;
  const user = { role: 'Custom' as any, permissions: exec.permissions };
  assert.ok(isPermissionAllowed(user, 'dashboard.financials'));
  assert.ok(isPermissionAllowed(user, 'fees.report'));
  for (const denied of ['fees.view', 'fees.collect', 'defaulters.view', 'settings.view', 'fees.edit']) {
    assert.equal(isPermissionAllowed(user, denied), false, denied);
  }
});

import { isTabAllowedFor } from '../../src/utils/tabAccess';
const can = (perms: string[], tab: any, role = 'Custom') => isTabAllowedFor(tab, (c) => perms.includes(c), role);

test('screen access: an executive opens only the dashboard and reports', () => {
  const exec = SPECIALTY_PRESETS.find((p) => p.id === 'executive')!.permissions;
  const open = ['dashboard', 'reports'];
  const all = ['dashboard','students','families','classes','vouchers','collections','bankStatements','defaulters','monthEnd',
    'voucherLayout','feeDefaults','voucherRules','templates','transport','reports','audit','settings','profile','banks','users','appearance','database','cleanup'];
  for (const t of all) assert.equal(can(exec, t), open.includes(t), t);
});

test('screen access: fees.view alone opens Fee Vouchers and nothing borrowed', () => {
  for (const t of ['collections', 'defaulters', 'monthEnd', 'voucherLayout', 'feeDefaults', 'voucherRules', 'templates']) {
    assert.equal(can(['fees.view'], t), false, t);
  }
  assert.equal(can(['fees.view'], 'vouchers'), true);
});
