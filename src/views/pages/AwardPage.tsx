import { AlertTriangle, Award, CheckCircle2, Send } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Feedback } from '@/views/components/common/Feedback';
import { PageHeader } from '@/views/components/common/PageHeader';
import { PageTransition } from '@/views/components/common/PageTransition';
import { SparkBadge } from '@/views/components/common/SparkBadge';
import { SparkIcon } from '@/views/components/common/SparkIcon';
import { StatusBadge } from '@/views/components/common/StatusBadge';
import { EmptyState } from '@/views/components/common/EmptyState';
import { SelectField } from '@/views/components/ui/SelectField';
import { useSpark } from '@/controllers/SparkContext';
import { useAwardRecipients } from '@/controllers/useAwardRecipients';
import { useUserPreferences } from '@/controllers/UserPreferencesContext';
import type { AwardInput, SparkType } from '@/models';
import { selectGpmControlledCoordinators } from '@/models/selectors';
import { focusFirstInvalid } from '@/utils/accessibility';
import { formatDate } from '@/utils/formatters';
import { gpmWhiteAwardQuota, isQualityGateActive } from '@/utils/sparkRules';
import { quarterForDate, todayIso } from '@/utils/quarter';
import styles from '@/views/styles/app.module.css';import { LocalizedText } from '@/views/components/common/LocalizedText';
import { CategoryDetailsCard } from '@/views/components/common/CategoryDetailsCard';
import {
  ALL_DEPARTMENTS,
  departmentsForRecipients,
  filterRecipientsByDepartment,
} from '@/utils/recipientDepartments';


export function AwardPage() {
  const { localize } = useUserPreferences();
  const { snapshot, activeRole, currentUserId, createAward } = useSpark();
  const isRadiantAward = activeRole === 'Top Management';
  const allowedTypes = useMemo<SparkType[]>(
    () => activeRole === 'Top Management'
      ? ['Radiant']
      : activeRole === 'Head'
        ? ['White', 'Yellow', 'Blue']
        : activeRole === 'GPM'
          ? ['White', 'Yellow']
          : ['Yellow'],
    [activeRole],
  );
  const [form, setForm] = useState<AwardInput>({
    employeeId: '',
    sparkType: allowedTypes[0],
    category: '',
    description: '',
    fulfillmentContactId: '',
    radiantRewardKind: 'RadiantAcrylic',
    valuablePrizeDescription: '',
  });
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [departmentId, setDepartmentId] = useState(ALL_DEPARTMENTS);
  useEffect(() => {
    setForm({ employeeId: '', sparkType: allowedTypes[0], category: '', description: '',
      fulfillmentContactId: '', radiantRewardKind: 'RadiantAcrylic', valuablePrizeDescription: '' });
    setErrors({});
    setDepartmentId(ALL_DEPARTMENTS);
    setMessage((current) => current?.tone === 'success' ? current : null);
  }, [allowedTypes]);
  const categories = snapshot!.categories.filter(
    (category) =>
      category.active && category.usageType === 'Award' && category.sparkType === form.sparkType,
  );
  const definition = categories.find((category) => category.name === form.category);
  const amount = isRadiantAward ? 1 : (definition?.amount ?? 0);
  const awardDate = todayIso();
  const ownRequests = snapshot!.awardRequests
    .filter((request) => request.awardedBy === currentUserId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const selectedEmployee = snapshot!.employees.find((item) => item.id === form.employeeId);
  const eligibleEmployees = useAwardRecipients(snapshot!, currentUserId, activeRole);
  const departments = useMemo(
    () => departmentsForRecipients(snapshot!.departments, eligibleEmployees),
    [eligibleEmployees, snapshot],
  );
  const visibleEmployees = useMemo(
    () => filterRecipientsByDepartment(eligibleEmployees, departmentId),
    [departmentId, eligibleEmployees],
  );
  useEffect(() => {
    if (departmentId !== ALL_DEPARTMENTS && !departments.some((department) => department.id === departmentId))
      setDepartmentId(ALL_DEPARTMENTS);
  }, [departmentId, departments]);
  useEffect(() => {
    if (form.employeeId && !visibleEmployees.some((employee) => employee.id === form.employeeId))
      setForm((current) => ({ ...current, employeeId: '' }));
  }, [form.employeeId, visibleEmployees]);
  const selectDepartment = (value: string) => {
    setDepartmentId(value);
    const filtered = filterRecipientsByDepartment(eligibleEmployees, value);
    setForm((current) => current.employeeId && !filtered.some((employee) => employee.id === current.employeeId)
      ? { ...current, employeeId: '' }
      : current);
    setErrors((current) => ({ ...current, employeeId: '' }));
    setMessage((current) => current?.tone === 'success' ? current : null);
  };
  const controlledCoordinatorCount =
    activeRole === 'GPM'
      ? selectGpmControlledCoordinators(snapshot!, currentUserId).length
      : 0;
  const whiteQuota = gpmWhiteAwardQuota(
    controlledCoordinatorCount,
    snapshot!.settings.coordinatorTeamMultiplier,
  );
  const usedWhiteQuota = snapshot!.awardRequests.filter(
    (request) =>
      request.awardedBy === currentUserId &&
      request.sparkType === 'White' &&
      request.status !== 'Rejected' &&
      quarterForDate(request.createdAt) === snapshot!.settings.currentQuarter,
  ).length;
  const directYellow = useMemo(
    () =>
      snapshot!.transactions
        .filter(
          (item) =>
            item.employeeId === form.employeeId &&
            item.sparkType === 'Yellow' &&
            item.quarter === snapshot!.settings.currentQuarter &&
            ['Coordinator Award', 'GPM Award', 'Head of Department Award'].includes(item.source) &&
            item.amount > 0,
        )
        .reduce((sum, item) => sum + item.amount, 0),
    [snapshot, form.employeeId],
  );
  const reservedYellow = useMemo(
    () =>
      snapshot!.awardRequests
        .filter(
          (item) =>
            item.employeeId === form.employeeId &&
            item.sparkType === 'Yellow' &&
            item.status === 'Pending' &&
            quarterForDate(item.createdAt) === snapshot!.settings.currentQuarter,
        )
        .reduce((sum, item) => sum + item.amount, 0),
    [snapshot, form.employeeId],
  );
  const yellowUsage = snapshot!.yellowAwardUsage
    ? (snapshot!.yellowAwardUsage[form.employeeId] ?? 0)
    : directYellow + reservedYellow;
  const whiteBlocked = Boolean(
    form.employeeId &&
      form.sparkType === 'White' &&
      isQualityGateActive(form.employeeId, snapshot!.qualityGates),
  );
  const update = (field: keyof AwardInput, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '' }));
    setMessage((current) => current?.tone === 'success' ? current : null);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!form.employeeId) next.employeeId = 'Choose an employee.';
    else if (whiteBlocked)
      next.employeeId = 'White awards are blocked by this employee’s active Quality Gate.';
    if (!form.category.trim())
      next.category = isRadiantAward
        ? 'Describe the reason for this Radiant award.'
        : 'Choose a category.';
    if (!form.description.trim()) next.description = 'Describe the achievement.';
    if (isRadiantAward && !form.fulfillmentContactId) next.fulfillmentContactId = 'Choose the person responsible for fulfillment.';
    if (isRadiantAward && !form.radiantRewardKind) next.radiantRewardKind = 'Choose the physical award.';
    if (isRadiantAward && !form.valuablePrizeDescription?.trim())
      next.valuablePrizeDescription = 'Describe the valuable prize selected by management.';
    if (Object.keys(next).length) {
      setErrors(next);
      setMessage({ tone: 'error', text: 'Review the highlighted fields.' });
      focusFirstInvalid(event.currentTarget);
      return;
    }
    setSubmitting(true);
    try {
      const status = await createAward(form);
      setMessage({
        tone: 'success',
        text:
          status === 'Pending'
            ? 'Award request sent to the Head for approval.'
            : `${form.sparkType} Spark awarded and recorded in the Ledger.`,
      });
      setForm({ employeeId: '', sparkType: allowedTypes[0], category: '', description: '',
        fulfillmentContactId: '', radiantRewardKind: 'RadiantAcrylic', valuablePrizeDescription: '' });
    } catch (caught) {
      setMessage({
        tone: 'error',
        text: caught instanceof Error ? caught.message : 'Could not create the award.',
      });
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <PageTransition>
      <PageHeader
        eyebrow={`${activeRole} workspace`}
        title={activeRole === 'Top Management' ? 'Award a Radiant Spark' : 'Award a Spark'}
        description={activeRole === 'Coordinator'
            ? 'Yellow awards are available for eligible colleagues in your departments and are submitted to the recipient’s Head.'
            : activeRole === 'GPM'
              ? 'White and Yellow awards are available for eligible colleagues across the company and are submitted to the recipient’s Head. White allocation is based on the Coordinators and registrars under your control.'
            : 'Direct awards create an immediate, permanent transaction and achievement record.'}
      />
      {message && <Feedback tone={message.tone}>{message.text}</Feedback>}
      <div className={styles.formLayout}>
        <form className={styles.panel} onSubmit={(event) => void submit(event)} noValidate>
          <div className={styles.formIntro}>
            <span className={`${styles.largeIcon} ${styles[`tone${form.sparkType}`]}`}>
              {form.sparkType === 'Radiant' ? <SparkIcon type="Radiant" size={34} /> : <Award size={22} />}
            </span>
            <div>
              <h2><LocalizedText>Award details</LocalizedText></h2>
              <p><LocalizedText>
                {isRadiantAward
                  ? 'Top Management defines the reason; every Radiant award credits one permanent Spark.'
                  : 'Amounts are controlled by the selected category.'}
              </LocalizedText></p>
            </div>
          </div>
          <div className={styles.fieldGrid}>
            <label className={styles.formField}>
              <span><LocalizedText>Department filter</LocalizedText></span>
              <SelectField
                value={departmentId}
                onChange={selectDepartment}
                options={[
                  { value: ALL_DEPARTMENTS, label: 'All departments' },
                  ...departments.map((department) => ({
                    value: department.id,
                    label: department.name,
                  })),
                ]}
                ariaLabel="Filter award recipients by department"
              />
              <small><LocalizedText>Choose a department to narrow the recipient list.</LocalizedText></small>
            </label>
            <label className={styles.formField}>
              <span>
                <LocalizedText>Employee </LocalizedText><b>*</b>
              </span>
              <SelectField
                value={form.employeeId}
                onChange={(value) => update('employeeId', value)}
                options={[
                  { value: '', label: 'Select employee' },
                  ...visibleEmployees.map((employee) => ({
                    value: employee.id,
                    label: `${employee.name} · ${employee.title}`,
                  })),
                ]}
                ariaLabel="Employee"
                ariaInvalid={Boolean(errors.employeeId)}
                ariaDescribedBy={errors.employeeId ? 'award-employee-error' : undefined}
                required
              />
              {errors.employeeId && (
                <small id="award-employee-error" className={styles.fieldError}>
                  {errors.employeeId}
                </small>
              )}
              {!errors.employeeId && departmentId !== ALL_DEPARTMENTS && visibleEmployees.length === 0 && (
                <small><LocalizedText>No eligible colleagues in this department.</LocalizedText></small>
              )}
            </label>
            <label className={styles.formField}>
              <span><LocalizedText>Spark type</LocalizedText></span>
              <SelectField
                value={form.sparkType}
                onChange={(value) => {
                  setForm((current) => ({
                    ...current,
                    sparkType: value as SparkType,
                    category: '',
                  }));
                  setErrors({});
                  setMessage((current) => current?.tone === 'success' ? current : null);
                }}
                options={allowedTypes.map((type) => ({ value: type, label: type }))}
                ariaLabel="Spark type"
              />
            </label>
            {isRadiantAward ? (
              <label className={`${styles.formField} ${styles.fieldFull}`}>
                <span>
                  <LocalizedText>Reason </LocalizedText><b>*</b>
                </span>
                <input
                  value={form.category}
                  onChange={(event) => update('category', event.target.value)}
                  placeholder={localize('Name the company-wide impact being recognized…')}
                  maxLength={100}
                  aria-invalid={Boolean(errors.category)}
                  aria-describedby={errors.category ? 'award-category-error' : undefined}
                  required
                />
                {errors.category && (
                  <small id="award-category-error" className={styles.fieldError}>
                    {errors.category}
                  </small>
                )}
              </label>
            ) : (
              <label className={styles.formField}>
                <span>
                  <LocalizedText>Category </LocalizedText><b>*</b>
                </span>
                <SelectField
                  value={form.category}
                  onChange={(value) => update('category', value)}
                  options={[
                    { value: '', label: 'Select category' },
                    ...categories.map((category) => {
                      const unavailable =
                        form.sparkType === 'Yellow' &&
                        Boolean(form.employeeId) &&
                        yellowUsage + category.amount >
                          snapshot!.settings.yellowQuarterlyLimit;
                      return {
                        value: category.name,
                        label: unavailable
                          ? `${category.name} · quarterly limit`
                          : `${category.name} · +${category.amount} ${category.sparkType}`,
                        description: category.description,
                        disabled: unavailable,
                      };
                    }),
                  ]}
                  ariaLabel="Award category"
                  ariaInvalid={Boolean(errors.category)}
                  ariaDescribedBy={errors.category ? 'award-category-error' : undefined}
                  required
                />
                {errors.category && (
                  <small id="award-category-error" className={styles.fieldError}>
                    {errors.category}
                  </small>
                )}
              </label>
            )}
            <div className={styles.formField}>
              <span><LocalizedText>Reward</LocalizedText></span>
              <div className={styles.rewardPreview}>
                {amount > 0 ? (
                  <SparkBadge type={form.sparkType} amount={amount} />
                ) : (
                  <span><LocalizedText>Choose a category</LocalizedText></span>
                )}
              </div>
            </div>
            {isRadiantAward && (
              <div className={styles.formField}>
                <span><LocalizedText>Award date</LocalizedText></span>
                <div className={styles.rewardPreview}>
                  <time dateTime={awardDate}>{formatDate(awardDate)}</time>
                </div>
              </div>
            )}
            {isRadiantAward && (
              <>
                <label className={styles.formField}>
                  <span><LocalizedText>Physical award </LocalizedText><b>*</b></span>
                  <SelectField
                    value={form.radiantRewardKind ?? 'RadiantAcrylic'}
                    onChange={(value) => update('radiantRewardKind', value)}
                    options={[
                      { value: 'RadiantAcrylic', label: 'Radiant acrylic award in presentation box' },
                      { value: 'RadiantVesselModel', label: '3D-printed project vessel model' },
                    ]}
                    ariaLabel="Physical Radiant award"
                  />
                </label>
                <label className={styles.formField}>
                  <span><LocalizedText>Responsible for fulfillment </LocalizedText><b>*</b></span>
                  <SelectField
                    value={form.fulfillmentContactId ?? ''}
                    onChange={(value) => update('fulfillmentContactId', value)}
                    options={[
                      { value: '', label: 'Select responsible person' },
                      ...snapshot!.fulfillmentContacts.map((contact) => ({
                        value: contact.id,
                        label: `${contact.name} · ${contact.role}${contact.officeName ? ` · ${contact.officeName}` : ''}`,
                      })),
                    ]}
                    ariaLabel="Responsible for Radiant fulfillment"
                    ariaInvalid={Boolean(errors.fulfillmentContactId)}
                    ariaDescribedBy={errors.fulfillmentContactId ? 'award-contact-error' : undefined}
                    required
                  />
                  {errors.fulfillmentContactId && <small id="award-contact-error" className={styles.fieldError}>{errors.fulfillmentContactId}</small>}
                </label>
                <label className={`${styles.formField} ${styles.fieldFull}`}>
                  <span><LocalizedText>Valuable prize selected by management </LocalizedText><b>*</b></span>
                  <textarea
                    rows={3}
                    value={form.valuablePrizeDescription ?? ''}
                    onChange={(event) => update('valuablePrizeDescription', event.target.value)}
                    placeholder={localize("Describe the current year's valuable prize and any ordering notes…")}
                    maxLength={1000}
                    aria-invalid={Boolean(errors.valuablePrizeDescription)}
                    aria-describedby={errors.valuablePrizeDescription ? 'valuable-prize-error' : undefined}
                    required
                  />
                  {errors.valuablePrizeDescription && (
                    <small id="valuable-prize-error" className={styles.fieldError}>
                      {errors.valuablePrizeDescription}
                    </small>
                  )}
                </label>
              </>
            )}
            <label className={`${styles.formField} ${styles.fieldFull}`}>
              <span>
                <LocalizedText>Description </LocalizedText><b>*</b>
              </span>
              <textarea
                rows={5}
                value={form.description}
                onChange={(event) => update('description', event.target.value)}
                placeholder={localize('Describe the specific contribution and its impact…')}
                aria-invalid={Boolean(errors.description)}
                aria-describedby={errors.description ? 'award-description-error' : undefined}
                required
              />
              {errors.description && (
                <small id="award-description-error" className={styles.fieldError}>
                  {errors.description}
                </small>
              )}
            </label>
          </div>
          <div className={styles.formFooter}>
            <p>
              <CheckCircle2 size={15} />{' '}
              <LocalizedText>{isRadiantAward
                ? 'Role and permanence rules apply automatically'
                : 'Role and category rules apply automatically'}</LocalizedText>
            </p>
            <button className={styles.primaryButton} type="submit" disabled={submitting}>
              {submitting ? <span className={styles.spinner} /> : <Send size={16} />}
              <LocalizedText>{submitting
                ? 'Creating…'
                : activeRole === 'Coordinator' || activeRole === 'GPM'
                  ? 'Submit request'
                  : 'Award Spark'}</LocalizedText>
            </button>
          </div>
        </form>
        <aside className={styles.sideStack}>
          <section
            className={`${styles.panel} ${styles.awardTierPreview} ${styles[`tone${form.sparkType}`]}`}
            aria-live="polite"
          >
            <div className={styles.panelHeader}>
              <div>
                <p className={styles.eyebrow}><LocalizedText>Live preview</LocalizedText></p>
                <h2><LocalizedText>{selectedEmployee?.name ?? 'Select an employee'}</LocalizedText></h2>
              </div>
              <span className={styles.sparkOrb}>
                <SparkIcon type={form.sparkType} size={form.sparkType === 'Radiant' ? 42 : 22} />
              </span>
            </div>
            <div className={styles.awardPreview}>
              <SparkBadge type={form.sparkType} amount={amount || 1} />
              <strong><LocalizedText>
                {form.category ||
                  (isRadiantAward ? 'Radiant award reason' : `${form.sparkType} recognition`)}
              </LocalizedText></strong>
              <p><LocalizedText>
                {form.description ||
                  'The achievement description will appear here and remain in the employee history.'}
              </LocalizedText></p>
            </div>
          </section>
          {definition ? <CategoryDetailsCard category={definition} /> : null}
          {form.sparkType === 'Yellow' && (
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <p className={styles.eyebrow}><LocalizedText>Quarterly safeguard</LocalizedText></p>
                  <h2><LocalizedText>Direct Yellow limit</LocalizedText></h2>
                </div>
                <AlertTriangle size={19} />
              </div>
              <div className={styles.limitLine}>
                <div>
                  <span><LocalizedText>Awarded or reserved</LocalizedText></span>
                  <strong>
                    {yellowUsage} / {snapshot!.settings.yellowQuarterlyLimit}
                  </strong>
                </div>
                <div className={styles.progressTrack}>
                  <span
                    style={{
                      width: `${Math.min(
                        100,
                        (yellowUsage / snapshot!.settings.yellowQuarterlyLimit) * 100,
                      )}%`,
                    }}
                  />
                </div>
              </div>
              <p className={styles.mutedCopy}>
                <LocalizedText>Awards that would cross the limit are blocked entirely; amounts are never reduced
                automatically.
              </LocalizedText></p>
            </section>
          )}
          {activeRole === 'GPM' && form.sparkType === 'White' && (
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <p className={styles.eyebrow}><LocalizedText>Quarterly allocation</LocalizedText></p>
                  <h2><LocalizedText>GPM White awards</LocalizedText></h2>
                </div>
                <AlertTriangle size={19} />
              </div>
              <div className={styles.limitLine}>
                <div>
                  <span><LocalizedText>Awarded or reserved</LocalizedText></span>
                  <strong>
                    {usedWhiteQuota} / {whiteQuota}
                  </strong>
                </div>
                <div className={styles.progressTrack}>
                  <span
                    style={{
                      width: `${Math.min(100, whiteQuota ? (usedWhiteQuota / whiteQuota) * 100 : 100)}%`,
                    }}
                  />
                </div>
              </div>
              <p className={styles.mutedCopy}>
                <LocalizedText>{`${controlledCoordinatorCount} active ${controlledCoordinatorCount === 1 ? 'Coordinator or registrar' : 'Coordinators or registrars'} under your control. One White award is available for every group of up to ${snapshot!.settings.coordinatorTeamMultiplier}.`}</LocalizedText>
              </p>
            </section>
          )}
        </aside>
      </div>
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <p className={styles.eyebrow}><LocalizedText>Your submissions</LocalizedText></p>
            <h2><LocalizedText>Award history</LocalizedText></h2>
          </div>
          <span className={styles.subtlePill}>{ownRequests.length} <LocalizedText>requests</LocalizedText></span>
        </div>
        {ownRequests.length ? (
          <div className={styles.tableScroller} tabIndex={0} aria-label={localize('Scrollable award request history')}>
            <table className={styles.dataTable}>
              <caption className={styles.srOnly}><LocalizedText>Awards submitted by the current actor</LocalizedText></caption>
              <thead>
                <tr>
                  <th><LocalizedText>Date</LocalizedText></th>
                  <th><LocalizedText>Employee & contribution</LocalizedText></th>
                  <th><LocalizedText>Reward</LocalizedText></th>
                  <th><LocalizedText>Status</LocalizedText></th>
                </tr>
              </thead>
              <tbody>
                {ownRequests.map((request) => (
                  <tr key={request.id}>
                    <td>{formatDate(request.createdAt)}</td>
                    <td>
                      <strong>
                        {snapshot!.employees.find((employee) => employee.id === request.employeeId)?.name}
                      </strong>
                      <span>{request.category}</span>
                      {request.rejectionReason && (
                        <p className={styles.requestReason}><LocalizedText>Reason: </LocalizedText>{request.rejectionReason}</p>
                      )}
                    </td>
                    <td>
                      <SparkBadge type={request.sparkType} amount={request.amount} />
                    </td>
                    <td>
                      <StatusBadge status={request.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="Your first award starts here"
            description="Submitted requests and direct awards will appear here with their current status."
          />
        )}
      </section>
    </PageTransition>
  );
}
