import type { Department } from '@/models';

export const ALL_DEPARTMENTS = 'All';

export interface DepartmentScopedRecipient {
  departmentId: string;
  departmentIds?: string[];
}

export interface NamedDepartmentRecipient extends DepartmentScopedRecipient {
  departmentName: string;
}

export const recipientDepartmentIds = (recipient: DepartmentScopedRecipient) =>
  [...new Set([recipient.departmentId, ...(recipient.departmentIds ?? [])])].filter(Boolean);

export const filterRecipientsByDepartment = <Recipient extends DepartmentScopedRecipient>(
  recipients: Recipient[],
  departmentId: string,
) => departmentId === ALL_DEPARTMENTS
  ? recipients
  : recipients.filter((recipient) => recipientDepartmentIds(recipient).includes(departmentId));

export const departmentsFromRecipients = <Recipient extends NamedDepartmentRecipient>(recipients: Recipient[]) =>
  [...new Map(recipients
    .filter((recipient) => recipient.departmentName)
    .map((recipient) => [recipient.departmentId, {
      id: recipient.departmentId,
      name: recipient.departmentName,
    }])).values()]
    .sort((left, right) => left.name.localeCompare(right.name));

export const departmentsForRecipients = <Recipient extends DepartmentScopedRecipient>(
  departments: Department[],
  recipients: Recipient[],
) => {
  const availableIds = new Set(recipients.flatMap(recipientDepartmentIds));
  return departments
    .filter((department) => department.active && availableIds.has(department.id))
    .sort((left, right) => left.name.localeCompare(right.name));
};
