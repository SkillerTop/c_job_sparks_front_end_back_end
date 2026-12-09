export type AuditEventFilter = 'all' | 'employee' | 'award' | 'task' | 'shop';

const AUDIT_ACTION_PREFIXES: Record<Exclude<AuditEventFilter, 'all'>, readonly string[]> = {
  employee: [
    'ACCESS_',
    'REGISTRATION_',
    'PASSWORD_',
    'EMPLOYEE_',
    'DEPARTMENT_',
    'PROJECT_',
    'MICROSOFT_',
  ],
  award: [
    'RECOGNITION_',
    'AWARD_',
    'SPARKS_',
    'BALANCE_',
    'DISENCHANT_',
    'QUALITY_GATE_',
    'PERFORMANCE_',
    'IMPORT_',
    'CATEGORY_',
    'RULE_SET_',
    'SETTINGS_',
    'ACHIEVEMENT_',
    'LEDGER_',
  ],
  task: ['TASK_BOARD_', 'TASK_'],
  shop: ['PRODUCT_', 'PURCHASE_', 'PREORDER_', 'INVENTORY_', 'REWARD_FULFILLMENT_', 'SHOP_', 'STOCK_'],
};

export const auditEventMatchesFilter = (action: string, filter: AuditEventFilter) => {
  if (filter === 'all') return true;
  const normalizedAction = action.trim().toUpperCase();
  return AUDIT_ACTION_PREFIXES[filter].some((prefix) => normalizedAction.startsWith(prefix));
};
