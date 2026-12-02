import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Controller } from 'react-hook-form';
import { useAppForm } from '@/shared/hooks';
import { zodResolver } from '@hookform/resolvers/zod';
import { BriefcaseBusiness, FileText, Save, Target } from 'lucide-react';

import { Modal } from '@/shared/components/common/Modal';
import { Button } from '@/shared/components/common/Button';
import { CurrencyInput } from '@/shared/components/forms/CurrencyInput';
import { DatePicker } from '@/shared/components/forms/DatePicker';
import { FormField } from '@/shared/components/forms/FormField';
import { FormSubmitError } from '@/shared/components/forms/FormSubmitError';
import { NumberInput } from '@/shared/components/forms/NumberInput';
import { Select } from '@/shared/components/forms/Select';
import { Textarea } from '@/shared/components/forms/Textarea';
import { TextInput } from '@/shared/components/forms/TextInput';
import { LoadingSpinner } from '@/shared/components/feedback/LoadingSpinner';
import { getErrorMessage, getLocalDateInputValue } from '@/shared/validation';
import { OPPORTUNITY_STAGES, OPPORTUNITY_STATUSES } from '@/features/crm/opportunities/types/opportunity';
import { useUserOptions } from '@/features/settings/users/hooks/useUserOptions';
import { useCustomers } from '@/features/customers/hooks/useCustomers';
import { mockLeads } from '@/features/crm/leads/mocks';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { resolveCrmValueCurrency } from '@/features/crm/valueCurrency';
import { appToast } from '@/shared/utils/toast';

import { opportunitySchema, type OpportunityFormValues } from '../schemas/opportunitySchema';
import { useOpportunity } from '../hooks/useOpportunity';
import { useOpportunities } from '../hooks/useOpportunities';

const stageOptions = OPPORTUNITY_STAGES.map((s) => ({ value: s.value, label: s.label }));
const statusOptions = OPPORTUNITY_STATUSES.map((s) => ({ value: s.value, label: s.label }));
const lostReasonOptions = [
  { value: 'price', label: 'Price' },
  { value: 'competitor', label: 'Lost to competitor' },
  { value: 'timing', label: 'Timing' },
  { value: 'no_budget', label: 'No budget' },
  { value: 'no_decision', label: 'No decision' },
  { value: 'other', label: 'Other' },
];

const leadOptions = mockLeads.map((lead) => ({
  value: lead.id,
  label: `${lead.firstName} ${lead.lastName}${lead.company ? ` - ${lead.company}` : ''}`,
}));

const FORM_ID = 'opportunity-form';

interface OpportunityFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  opportunityId?: string;
  initialValues?: {
    name?: string;
    leadId?: string;
    leadName?: string;
    expectedValue?: number;
    ownerId?: string;
  };
  navigateOnSave?: boolean;
}

export function OpportunityFormModal({
  isOpen,
  onClose,
  opportunityId,
  initialValues,
  navigateOnSave = false,
}: OpportunityFormModalProps) {
  const isEditing = Boolean(opportunityId);
  const navigate = useNavigate();
  const { users } = useUserOptions({ includeInactive: true });
  const { customers, isLoading: areCustomersLoading } = useCustomers({
    status: 'active',
    pageSize: 100,
  });
  const { currencyCode, supportedCurrencies, isLoading: isCurrencyLoading } = useTenantCurrency();
  const currencyOptions = supportedCurrencies.map((code) => ({ value: code, label: code }));
  const customerOptions = customers.map((customer) => ({
    value: customer.id,
    label: customer.name,
  }));
  const salesOwnerOptions = users.map((user) => ({ value: user.id, label: user.name }));
  const initialOwner = users.find((user) => user.id === initialValues?.ownerId);

  const { opportunity, isLoading: isFetching } = useOpportunity(isOpen ? opportunityId : undefined);
  const { createOpportunity, updateOpportunity } = useOpportunities();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    register,
    reset,
    setValue,
    getFieldState,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useAppForm<OpportunityFormValues>({
    resolver: zodResolver(opportunitySchema),
    defaultValues: {
      name: initialValues?.name ?? '',
      customerId: '',
      customerName: '',
      leadId: initialValues?.leadId ?? '',
      leadName: initialValues?.leadName ?? '',
      salesOwnerId: initialOwner?.id ?? '',
      salesOwnerName: initialOwner?.name ?? '',
      stage: 'prospecting',
      status: 'open',
      expectedCloseDate: '',
      expectedCurrency: currencyCode ?? '',
      expectedValue: initialValues?.expectedValue ?? 0,
      probability: 20,
      description: '',
      notes: '',
      lostReason: undefined,
      lostNote: '',
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    if (!isEditing) {
      reset({
        name: initialValues?.name ?? '',
        customerId: '',
        customerName: '',
        leadId: initialValues?.leadId ?? '',
        leadName: initialValues?.leadName ?? '',
        salesOwnerId: initialOwner?.id ?? '',
        salesOwnerName: initialOwner?.name ?? '',
        stage: 'prospecting',
        status: 'open',
        expectedCloseDate: '',
        expectedCurrency: currencyCode ?? '',
        expectedValue: initialValues?.expectedValue ?? 0,
        probability: 20,
        description: '',
        notes: '',
        lostReason: undefined,
        lostNote: '',
      });
    }
  }, [isOpen, isEditing, initialValues, initialOwner, currencyCode, reset]);

  useEffect(() => {
    if (isOpen && !isEditing && initialOwner && !getFieldState('salesOwnerId').isDirty) {
      setValue('salesOwnerId', initialOwner.id);
      setValue('salesOwnerName', initialOwner.name);
    }
  }, [isOpen, initialOwner, isEditing, getFieldState, setValue]);

  const selectedStage = watch('stage');
  const selectedStatus = watch('status');
  const selectedCurrency = watch('expectedCurrency');
  const isLost = selectedStage === 'closed_lost' || selectedStatus === 'lost';

  useEffect(() => {
    if (isOpen && currencyCode && !selectedCurrency) {
      setValue('expectedCurrency', currencyCode);
    }
  }, [isOpen, currencyCode, selectedCurrency, setValue]);

  useEffect(() => {
    if (isOpen && opportunity) {
      reset({
        name: opportunity.name,
        customerId: opportunity.customerId ?? '',
        customerName: opportunity.customerName ?? '',
        leadId: opportunity.leadId ?? '',
        leadName: opportunity.leadName ?? '',
        salesOwnerId: opportunity.salesOwnerId ?? '',
        salesOwnerName: opportunity.salesOwnerName ?? '',
        stage: opportunity.stage,
        status: opportunity.status,
        expectedCloseDate: opportunity.expectedCloseDate ?? '',
        expectedCurrency: resolveCrmValueCurrency(opportunity.expectedCurrency),
        expectedValue: opportunity.expectedValue,
        probability: opportunity.probability,
        description: opportunity.description ?? '',
        notes: opportunity.notes ?? '',
        lostReason: opportunity.lostReason,
        lostNote: opportunity.lostNote ?? '',
      });
    }
  }, [isOpen, opportunity, reset]);

  const onCustomerChange = (customerId: string) => {
    const cust = customers.find((customer) => customer.id === customerId);
    setValue('customerId', customerId, { shouldDirty: true });
    setValue('customerName', cust ? cust.name : '', { shouldDirty: true, shouldValidate: true });
  };

  const onSalesOwnerChange = (userId: string) => {
    const user = users.find((u) => u.id === userId);
    setValue('salesOwnerId', userId, { shouldDirty: true });
    setValue('salesOwnerName', user ? user.name : '', { shouldDirty: true });
  };

  const onSubmitForm = async (data: OpportunityFormValues) => {
    setSubmitError(null);
    try {
      if (isEditing && opportunityId) {
        await updateOpportunity(opportunityId, data);
        appToast.success('Opportunity updated successfully.');
        if (navigateOnSave) navigate(`/crm/opportunities/${opportunityId}`);
        else onClose();
      } else {
        const created = await createOpportunity(data);
        appToast.success('Opportunity created successfully.');
        if (navigateOnSave) navigate(created ? `/crm/opportunities/${created.id}` : '/crm/opportunities');
        else onClose();
      }
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Failed to save opportunity. Please review the form.'));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => undefined : onClose}
      title={isEditing ? `Edit Opportunity${opportunity?.name ? ` · ${opportunity.name}` : ''}` : 'Create New Opportunity'}
      maxWidth="820px"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
            isLoading={isSubmitting}
            disabled={isSubmitting || (isEditing && !isDirty)}
            leftIcon={<Save size={16} />}
          >
            {isEditing ? 'Save Changes' : 'Create Opportunity'}
          </Button>
        </div>
      }
    >
      {isEditing && isFetching ? (
        <div className="flex h-64 items-center justify-center">
          <LoadingSpinner />
        </div>
      ) : (
        <form id={FORM_ID} onSubmit={handleSubmit(onSubmitForm)} className="space-y-5" noValidate>
          <FormSubmitError message={submitError} />

          {/* General Information */}
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <BriefcaseBusiness size={16} aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-900">General Information</h3>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Opportunity Name" error={errors.name?.message} required>
                <TextInput
                  {...register('name')}
                  placeholder="e.g. Enterprise License Expansion"
                />
              </FormField>

              <FormField
                label="Customer / Account"
                error={errors.customerName?.message}
                required
              >
                <Controller
                  name="customerId"
                  control={control}
                  render={({ field }) => (
                    <Select
                      options={customerOptions}
                      placeholder={areCustomersLoading ? 'Loading customers...' : 'Select customer...'}
                      disabled={areCustomersLoading}
                      value={field.value ?? ''}
                      onChange={(e) => onCustomerChange(e.target.value)}
                    />
                  )}
                />
              </FormField>

              <FormField label="Sales Owner / Representative" error={errors.salesOwnerName?.message}>
                <Controller
                  name="salesOwnerId"
                  control={control}
                  render={({ field }) => (
                    <Select
                      options={salesOwnerOptions}
                      placeholder="Assign sales owner..."
                      value={field.value ?? ''}
                      onChange={(e) => onSalesOwnerChange(e.target.value)}
                    />
                  )}
                />
              </FormField>

              <FormField label="Lead Reference" error={errors.leadId?.message}>
                <Controller
                  name="leadId"
                  control={control}
                  render={({ field }) => (
                    <Select
                      options={leadOptions}
                      placeholder="Select source lead (optional)..."
                      value={field.value ?? ''}
                      onChange={(event) => {
                        const selected = mockLeads.find((lead) => lead.id === event.target.value);
                        field.onChange(event.target.value);
                        setValue('leadName', selected ? `${selected.firstName} ${selected.lastName}` : '', { shouldDirty: true });
                      }}
                    />
                  )}
                />
              </FormField>
            </div>
          </section>

          {/* Commercials & Forecast */}
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Target size={16} aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-900">Commercials &amp; Forecast</h3>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Pipeline Stage" error={errors.stage?.message} required>
                <Controller
                  name="stage"
                  control={control}
                  render={({ field }) => (
                    <Select
                      options={stageOptions}
                      value={field.value}
                      onChange={field.onChange}
                    />
                  )}
                />
              </FormField>

              <FormField label="Deal Status" error={errors.status?.message} required>
                <Controller
                  name="status"
                  control={control}
                  render={({ field }) => (
                    <Select
                      options={statusOptions}
                      value={field.value}
                      onChange={field.onChange}
                    />
                  )}
                />
              </FormField>

              <FormField label="Expected Currency" error={errors.expectedCurrency?.message} required>
                <Select
                  options={currencyOptions}
                  placeholder={isCurrencyLoading ? 'Loading currencies...' : 'Select currency'}
                  disabled={isCurrencyLoading || currencyOptions.length === 0}
                  {...register('expectedCurrency')}
                />
              </FormField>

              <FormField label="Expected Value" error={errors.expectedValue?.message} required>
                <Controller
                  name="expectedValue"
                  control={control}
                  render={({ field: { value, onChange, ...field } }) => (
                    <CurrencyInput
                      {...field}
                      min={0}
                      step={1}
                      value={value}
                      onChange={(nextValue) => onChange(nextValue === '' ? 0 : Math.round(nextValue))}
                      currency={selectedCurrency || currencyCode || ''}
                      placeholder="0"
                    />
                  )}
                />
              </FormField>

              <FormField label="Win Probability (%)" error={errors.probability?.message} required>
                <Controller
                  name="probability"
                  control={control}
                  render={({ field }) => (
                    <NumberInput
                      value={field.value}
                      onChange={field.onChange}
                      min={0}
                      max={100}
                    />
                  )}
                />
              </FormField>

              <FormField label="Target Close Date" error={errors.expectedCloseDate?.message}>
                <Controller
                  name="expectedCloseDate"
                  control={control}
                  render={({ field }) => (
                    <DatePicker
                      value={field.value ?? ''}
                      onChange={field.onChange}
                      min={getLocalDateInputValue()}
                    />
                  )}
                />
              </FormField>

              {isLost && (
                <>
                  <FormField label="Lost Reason" error={errors.lostReason?.message} required>
                    <Select options={lostReasonOptions} placeholder="Select reason..." {...register('lostReason')} />
                  </FormField>
                  <FormField label="Lost Note" error={errors.lostNote?.message} className="sm:col-span-2">
                    <Textarea {...register('lostNote')} rows={2} placeholder="Record why this opportunity was lost..." />
                  </FormField>
                </>
              )}
            </div>
          </section>

          {/* Scope & Notes */}
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <FileText size={16} aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-900">Scope &amp; Notes</h3>
            </div>
            <div className="space-y-4">
              <FormField label="Description" error={errors.description?.message}>
                <Textarea
                  {...register('description')}
                  placeholder="Provide scope, client requirements, or tender details..."
                  rows={2}
                />
              </FormField>

              <FormField label="Internal Notes" error={errors.notes?.message}>
                <Textarea
                  {...register('notes')}
                  placeholder="Internal team notes, competitor context, key stakeholder dynamics..."
                  rows={2}
                />
              </FormField>
            </div>
          </section>
        </form>
      )}
    </Modal>
  );
}
