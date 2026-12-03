import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { RecognitionInput } from '@/models';
import { useSpark } from '@/controllers/SparkContext';
import { useRecognitionRecipients } from '@/controllers/useRecognitionRecipients';
import { recognitionQuota } from '@/utils/sparkRules';
import { calculateBalances } from '@/utils/sparkRules';
import { quarterForDate } from '@/utils/quarter';
import {
  ALL_DEPARTMENTS,
  departmentsForRecipients,
  filterRecipientsByDepartment,
} from '@/utils/recipientDepartments';

const emptyForm: RecognitionInput = {
  recipientId: '',
  category: '',
  description: '',
  isAnonymous: false,
  fundingSource: 'Allocation',
};

export function useRecognitionController() {
  const { snapshot, currentUserId, activeRole, createRecognition } = useSpark();
  const [searchParams] = useSearchParams();
  const [form, setForm] = useState<RecognitionInput>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [departmentId, setDepartmentId] = useState(ALL_DEPARTMENTS);

  const allRecipients = useRecognitionRecipients(snapshot, currentUserId);
  const departments = useMemo(
    () => departmentsForRecipients(snapshot?.departments ?? [], allRecipients),
    [allRecipients, snapshot?.departments],
  );
  const recipients = useMemo(
    () => filterRecipientsByDepartment(allRecipients, departmentId),
    [allRecipients, departmentId],
  );
  useEffect(() => {
    if (departmentId !== ALL_DEPARTMENTS && !departments.some((department) => department.id === departmentId))
      setDepartmentId(ALL_DEPARTMENTS);
  }, [departmentId, departments]);
  useEffect(() => {
    if (form.recipientId && !recipients.some((recipient) => recipient.id === form.recipientId))
      setForm((current) => ({ ...current, recipientId: '' }));
  }, [form.recipientId, recipients]);
  const requestedRecipient = searchParams.get('recipient');
  useEffect(() => {
    if (!requestedRecipient || !recipients.some((employee) => employee.id === requestedRecipient)) return;
    setForm((current) =>
      current.recipientId ? current : { ...current, recipientId: requestedRecipient },
    );
  }, [requestedRecipient, recipients]);
  const ownRecognitions = useMemo(
    () =>
      snapshot?.recognitions
        .filter((item) => item.senderId === currentUserId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)) ?? [],
    [snapshot, currentUserId],
  );
  const usedCount = ownRecognitions.filter(
    (item) =>
      item.fundingSource === 'Allocation' &&
      ['Pending', 'Approved'].includes(item.status) &&
      quarterForDate(item.createdAt) === snapshot?.settings.currentQuarter,
  ).length;
  const quota = snapshot
    ? recognitionQuota(
        currentUserId,
        activeRole,
        snapshot.settings,
        snapshot.employees,
        snapshot.projectTeams,
      )
    : 1;
  const remaining = Math.max(0, quota - usedCount);
  const selectedCategory = snapshot?.categories.find(
    (category) => category.active && category.usageType === 'PeerRecognition' && category.name === form.category,
  );
  const personalWhiteBalance = snapshot?.shell?.balances.White ??
    (snapshot ? calculateBalances(snapshot.transactions, currentUserId).White : 0);
  const personalFundingSelected = form.fundingSource === 'PersonalWhite';
  const fundingBlocked = remaining === 0 && !personalFundingSelected;
  useEffect(() => {
    if (remaining > 0 && form.fundingSource === 'PersonalWhite')
      setForm((current) => ({ ...current, fundingSource: 'Allocation' }));
  }, [form.fundingSource, remaining]);

  const setField = <Key extends keyof RecognitionInput>(field: Key, value: RecognitionInput[Key]) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '' }));
    setMessage(null);
  };

  const selectDepartment = (value: string) => {
    setDepartmentId(value);
    const visibleRecipients = filterRecipientsByDepartment(allRecipients, value);
    setForm((current) => current.recipientId && !visibleRecipients.some((item) => item.id === current.recipientId)
      ? { ...current, recipientId: '' }
      : current);
    setErrors((current) => ({ ...current, recipientId: '' }));
    setMessage(null);
  };

  const submit = async () => {
    const nextErrors: Record<string, string> = {};
    if (!form.recipientId) nextErrors.recipientId = 'Choose a recipient.';
    if (!form.category) nextErrors.category = 'Choose a recognition category.';
    if (!form.description.trim()) nextErrors.description = 'Describe the contribution.';
    if (remaining === 0 && !personalFundingSelected)
      nextErrors.fundingSource = 'Use your own White Sparks to continue after your nomination is used.';
    if (personalFundingSelected && selectedCategory && personalWhiteBalance < selectedCategory.amount)
      nextErrors.fundingSource = `Not enough White Sparks. Available: ${personalWhiteBalance}; required: ${selectedCategory.amount}.`;
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      setMessage({ tone: 'error', text: 'Review the highlighted fields.' });
      return false;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      await createRecognition(form);
      setForm(emptyForm);
      setMessage({ tone: 'success', text: "Recognition sent to the recipient's Head for approval." });
      return true;
    } catch (caught) {
      setMessage({
        tone: 'error',
        text: caught instanceof Error ? caught.message : 'Could not create the recognition.',
      });
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  return {
    form,
    setField,
    errors,
    submitting,
    message,
    recipients,
    departments,
    departmentId,
    selectDepartment,
    ownRecognitions,
    quota,
    usedCount,
    remaining,
    personalWhiteBalance,
    fundingBlocked,
    categories:
      snapshot?.categories
        .filter((category) => category.active && category.usageType === 'PeerRecognition')
        .map((category) => ({
          id: category.id,
          name: category.name,
          description: category.description,
          sparkType: category.sparkType,
          usageType: category.usageType,
          amount: category.amount,
          period: category.period,
          active: category.active,
        })) ?? [],
    submit,
  };
}
