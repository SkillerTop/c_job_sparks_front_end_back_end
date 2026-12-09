import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { auditEventMatchesFilter } from '@/models/audit';

test('Admin Audit groups known actions into the requested event filters', () => {
  const examples = {
    employee: ['EMPLOYEE_UPDATED', 'ACCESS_APPROVED', 'DEPARTMENT_CREATED', 'MICROSOFT_DIRECTORY_PROFILE_SYNCED'],
    award: ['AWARD_APPROVED', 'RECOGNITION_REQUESTED', 'SPARKS_CONVERTED', 'PERFORMANCE_IMPORTED', 'DISENCHANT_PAID'],
    task: ['TASK_BOARD_CREATED', 'TASK_BOARD_COMPLETED'],
    shop: ['PRODUCT_VERSION_CREATED', 'PURCHASE_COMPLETED', 'PREORDER_PLACED', 'INVENTORY_ACTIVATED', 'REWARD_FULFILLMENT_STATUS_CHANGED'],
  };

  for (const [filter, actions] of Object.entries(examples)) {
    for (const action of actions) assert.equal(auditEventMatchesFilter(action, filter), true, `${action} -> ${filter}`);
  }
  assert.equal(auditEventMatchesFilter('UNKNOWN_FUTURE_EVENT', 'all'), true);
  assert.equal(auditEventMatchesFilter('UNKNOWN_FUTURE_EVENT', 'employee'), false);
});

test('Admin Audit renders every event filter and an explicit empty state', () => {
  const adminPage = readFileSync(fileURLToPath(new URL('../src/views/pages/AdminPage.tsx', import.meta.url)), 'utf8');
  for (const label of ['All events', 'Employee updates', 'Award updates', 'Task updates', 'Shop updates']) {
    assert.match(adminPage, new RegExp(`label: '${label}'`));
  }
  assert.match(adminPage, /auditEventMatchesFilter\(event\.action, auditFilter\)/);
  assert.match(adminPage, /No events in this category/);
  assert.match(adminPage, /aria-live="polite"/);
});
