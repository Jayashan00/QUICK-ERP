import { useEffect } from 'react';
import { Controller } from 'react-hook-form';
import { FileText, Target, User } from 'lucide-react';
import { useAppForm } from '@/shared/hooks';
import { zodResolver } from '@hookform/resolvers/zod';

import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { CurrencyInput } from '@/shared/components/forms/CurrencyInput';
import { DatePicker } from '@/shared/components/forms/DatePicker';
import { FormField } from '@/shared/components/forms/FormField';
import { Select } from '@/shared/components/forms/Select';
import { Textarea } from '@/shared/components/forms/Textarea';
import { TextInput } from '@/shared/components/forms/TextInput';
import { getLocalDateInputValue } from '@/shared/validation';
import { getErrorMessage } from '@/shared/utils/errors';
import { appToast } from '@/shared/utils/toast';
import type { Lead } from '@/features/crm/leads/types/lead';
import { useUserOptions } from '@/features/settings/users/hooks/useUserOptions';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { resolveCrmValueCurrency } from '@/features/crm/valueCurrency';

import { leadSchema, type LeadFormInput, type LeadFormValues } from '../schemas/leadSchema';

interface LeadFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: LeadFormValues) => Promise<void>;
  lead?: Lead | null;
}

const FORM_ID = 'lead-form';

const sourceOptions = [
  { value: 'website', label: 'Website' },
  { value: 'referral', label: 'Referral' },
  { value: 'social_media', label: 'Social Media' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'event', label: 'Event' },
  { value: 'advertisement', label: 'Advertisement' },
  { value: 'other', label: 'Other' },
];

const statusOptions = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'qualified', label: 'Qualified' },
  { value: 'unqualified', label: 'Unqualified' },
  { value: 'lost', label: 'Lost' },
];


const lostReasonOptions = [
  { value: 'price', label: 'Price' },
  { value: 'competitor', label: 'Lost to competitor' },
  { value: 'timing', label: 'Timing' },
  { value: 'no_budget', label: 'No budget' },
  { value: 'no_response', label: 'No response' },
  { value: 'not_a_fit', label: 'Not a fit' },
  { value: 'other', label: 'Other' },
];

function getDefaultValues(lead?: Lead | null): LeadFormValues {
  if (lead) {
    return {
      firstName: lead.firstName,
      lastName: lead.lastName,
      company: lead.company ?? '',
      email: lead.email,
      phone: lead.phone,
      source: lead.source,
      status: lead.status,
      assignedTo: lead.assignedTo ?? '',
      estimatedCurrency: resolveCrmValueCurrency(lead.estimatedCurrency),
      estimatedValue: lead.estimatedValue,
      nextFollowUpAt: lead.nextFollowUpAt ?? '',
      notes: lead.notes ?? '',
      lostReason: lead.lostReason,
      lostNote: lead.lostNote ?? '',
    };
  }

  return {
    firstName: '',
    lastName: '',
    company: '',
    email: '',
    phone: '',
    source: 'website',
    status: 'new',
    assignedTo: '',
    estimatedCurrency: '',
    estimatedValue: undefined,
    nextFollowUpAt: '',
    notes: '',
    lostReason: undefined,
    lostNote: '',
  };
}

export function LeadFormModal({ isOpen, onClose, onSubmit, lead }: LeadFormModalProps) {
  const { users } = useUserOptions();
  const { currencyCode, supportedCurrencies, isLoading: isCurrencyLoading } = useTenantCurrency();
  const currencyOptions = supportedCurrencies.map((code) => ({ value: code, label: code }));
  const assignedUserOptions = users.map(user => ({ value: user.id, label: user.name }));
  const isEditing = Boolean(lead);
  const {
    control,
    handleSubmit,
    register,
    reset,
    getValues,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useAppForm<LeadFormInput, unknown, LeadFormValues>({
    resolver: zodResolver(leadSchema),
    defaultValues: getDefaultValues(lead),
  });
  const selectedStatus = watch('status');
  const selectedCurrency = watch('estimatedCurrency');

  useEffect(() => {
    if (isOpen) reset(getDefaultValues(lead));
  }, [isOpen, lead, reset]);

  useEffect(() => {
    if (isOpen && currencyCode && !getValues('estimatedCurrency')) {
      setValue('estimatedCurrency', currencyCode);
    }
  }, [currencyCode, getValues, isOpen, setValue]);

  const submitForm = async (data: LeadFormValues) => {
    try {
      await onSubmit(data);
      appToast.success(isEditing ? 'Lead updated successfully.' : 'Lead created successfully.');
      onClose();
    } catch (error) {
      appToast.error(getErrorMessage(error, 'Unable to save the lead. Please try again.'));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => undefined : onClose}
      title={isEditing ? 'Edit Lead' : 'Create New Lead'}
      maxWidth="820px"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
            isLoading={isSubmitting}
          >
            {isEditing ? 'Save Changes' : 'Create Lead'}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} className="space-y-5" noValidate onSubmit={handleSubmit(submitForm)}>
        {/* Lead Details */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <User size={16} aria-hidden="true" />
            </span>
            <h3 className="text-sm font-semibold text-slate-900">Lead Details</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="First Name" htmlFor="lead-first-name" required error={errors.firstName?.message}>
              <TextInput id="lead-first-name" required error={Boolean(errors.firstName)} aria-describedby={errors.firstName ? 'lead-first-name-error' : undefined} placeholder="First name" {...register('firstName')} />
            </FormField>
            <FormField label="Last Name" htmlFor="lead-last-name" required error={errors.lastName?.message}>
              <TextInput id="lead-last-name" required error={Boolean(errors.lastName)} aria-describedby={errors.lastName ? 'lead-last-name-error' : undefined} placeholder="Last name" {...register('lastName')} />
            </FormField>
            <FormField label="Email Address" htmlFor="lead-email" required error={errors.email?.message}>
              <TextInput id="lead-email" type="email" required error={Boolean(errors.email)} aria-describedby={errors.email ? 'lead-email-error' : undefined} placeholder="lead@example.com" {...register('email')} />
            </FormField>
            <FormField label="Phone Number" htmlFor="lead-phone" required error={errors.phone?.message}>
              <TextInput id="lead-phone" type="tel" required error={Boolean(errors.phone)} aria-describedby={errors.phone ? 'lead-phone-error' : undefined} placeholder="+94 77 123 4567" {...register('phone')} />
            </FormField>
            <FormField className="sm:col-span-2" label="Company" htmlFor="lead-company" error={errors.company?.message}>
              <TextInput id="lead-company" error={Boolean(errors.company)} aria-describedby={errors.company ? 'lead-company-error' : undefined} placeholder="Company name (optional)" {...register('company')} />
            </FormField>
          </div>
        </section>

        {/* Qualification */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Target size={16} aria-hidden="true" />
            </span>
            <h3 className="text-sm font-semibold text-slate-900">Qualification &amp; Value</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Lead Source" htmlFor="lead-source" required error={errors.source?.message}>
              <Select id="lead-source" required error={Boolean(errors.source)} aria-describedby={errors.source ? 'lead-source-error' : undefined} options={sourceOptions} {...register('source')} />
            </FormField>
            <FormField label="Status" htmlFor="lead-status" required error={errors.status?.message}>
              <Select
                id="lead-status"
                required
                error={Boolean(errors.status)}
                aria-describedby={errors.status ? 'lead-status-error' : undefined}
                options={lead?.status === 'converted' ? [{ value: 'converted', label: 'Converted' }] : statusOptions}
                {...register('status')}
              />
            </FormField>
            <FormField label="Assigned To" htmlFor="lead-assigned-to" error={errors.assignedTo?.message}>
              <Select id="lead-assigned-to" placeholder="Select salesperson" error={Boolean(errors.assignedTo)} aria-describedby={errors.assignedTo ? 'lead-assigned-to-error' : undefined} options={assignedUserOptions} {...register('assignedTo')} />
            </FormField>
            <FormField label="Next Follow-up" htmlFor="lead-next-follow-up" error={errors.nextFollowUpAt?.message}>
              <DatePicker id="lead-next-follow-up" min={getLocalDateInputValue()} error={Boolean(errors.nextFollowUpAt)} aria-describedby={errors.nextFollowUpAt ? 'lead-next-follow-up-error' : undefined} {...register('nextFollowUpAt')} />
            </FormField>
            <FormField label="Estimated Currency" htmlFor="lead-estimated-currency" error={errors.estimatedCurrency?.message}>
              <Select
                id="lead-estimated-currency"
                placeholder={isCurrencyLoading ? "Loading currencies..." : "Select currency"}
                disabled={isCurrencyLoading || currencyOptions.length === 0}
                error={Boolean(errors.estimatedCurrency)}
                aria-describedby={errors.estimatedCurrency ? 'lead-estimated-currency-error' : undefined}
                options={currencyOptions}
                {...register('estimatedCurrency')}
              />
            </FormField>
            <FormField label="Estimated Value" htmlFor="lead-estimated-value" error={errors.estimatedValue?.message}>
              <Controller name="estimatedValue" control={control} render={({ field: { value, onChange, ...field } }) => (
                <CurrencyInput {...field} id="lead-estimated-value" min={0} step={1} currency={selectedCurrency || currencyCode || ''} value={value ?? ''} error={Boolean(errors.estimatedValue)} aria-describedby={errors.estimatedValue ? 'lead-estimated-value-error' : undefined} placeholder="0" onChange={(nextValue) => onChange(nextValue === '' ? '' : Math.round(nextValue))} />
              )} />
            </FormField>
            {selectedStatus === 'lost' && (
              <>
                <FormField label="Lost Reason" htmlFor="lead-lost-reason" required error={errors.lostReason?.message}>
                  <Select id="lead-lost-reason" placeholder="Select reason" error={Boolean(errors.lostReason)} options={lostReasonOptions} {...register('lostReason')} />
                </FormField>
                <FormField className="sm:col-span-2" label="Lost Note" htmlFor="lead-lost-note" error={errors.lostNote?.message}>
                  <Textarea id="lead-lost-note" rows={3} error={Boolean(errors.lostNote)} placeholder="Record what was learned and any future follow-up..." {...register('lostNote')} />
                </FormField>
              </>
            )}
          </div>
        </section>

        {/* Notes */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <FileText size={16} aria-hidden="true" />
            </span>
            <h3 className="text-sm font-semibold text-slate-900">Notes</h3>
          </div>
          <FormField label="Lead Notes" htmlFor="lead-notes" error={errors.notes?.message}>
            <Textarea id="lead-notes" rows={3} error={Boolean(errors.notes)} aria-describedby={errors.notes ? 'lead-notes-error' : undefined} placeholder="Add notes about this lead..." {...register('notes')} />
          </FormField>
        </section>
      </form>
    </Modal>
  );
}
