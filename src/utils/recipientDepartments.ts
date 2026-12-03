import type { Department } from '@/models';

export const ALL_DEPARTMENTS = 'All';

export interface DepartmentScopedRecipient {
  departmentId: string;
  departmentIds?: string[];
}

export const recipientDepartmentIds = (recipient: DepartmentScopedRecipient) =>
  [...new Set([recipient.departmentId, ...(recipient.departmentIds ?? [])])].filter(Boolean);

export const filterRecipientsByDepartment = <Recipient extends DepartmentScopedRecipient>(
  recipients: Recipient[],
  departmentId: string,
) => departmentId === ALL_DEPARTMENTS
  ? recipients
  : recipients.filter((recipient) => recipientDepartmentIds(recipient).includes(departmentId));

export const departmentsForRecipients = <Recipient extends DepartmentScopedRecipient>(
  departments: Department[],
  recipients: Recipient[],
) => {
  const availableIds = new Set(recipients.flatMap(recipientDepartmentIds));
  return departments
    .filter((department) => department.active && availableIds.has(department.id))
    .sort((left, right) => left.name.localeCompare(right.name));
};
