import { useEffect, useState } from 'react';
import { Controller } from 'react-hook-form';
import { Building2, Contact, CreditCard, FileText, MapPin, Truck } from 'lucide-react';
import { useAppForm } from '@/shared/hooks';
import { zodResolver } from '@hookform/resolvers/zod';

import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { CurrencyInput } from '@/shared/components/forms/CurrencyInput';
import { FormField } from '@/shared/components/forms/FormField';
import { Select } from '@/shared/components/forms/Select';
import { Textarea } from '@/shared/components/forms/Textarea';
import { TextInput } from '@/shared/components/forms/TextInput';
import { Checkbox } from '@/shared/components/forms/Checkbox';
import { getErrorMessage } from '@/shared/utils/errors';
import { appToast } from '@/shared/utils/toast';
import type { Customer } from '@/features/customers/types/customer';
import { PaymentTermSelect } from '@/features/settings/finance/components/PaymentTermSelect';
import { useTenantCurrency } from '@/features/settings/finance/currency';

import { customerSchema, type CustomerFormValues } from '../schemas/customerSchema';

interface CustomerFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: CustomerFormValues) => Promise<void>;
  customer?: Customer | null;
  initialValues?: Partial<CustomerFormValues>;
  title?: string;
  submitLabel?: string;
  successMessage?: string;
}

const FORM_ID = 'customer-form';

function getDefaultValues(
  customer?: Customer | null,
  initialValues?: Partial<CustomerFormValues>,
): CustomerFormValues {
  if (customer) {
    return {
      name: customer.name,
      type: customer.type,
      email: customer.email,
      phone: customer.phone,
      website: customer.website ?? '',
      taxNumber: customer.taxNumber ?? '',
      currency: customer.currency,
      creditLimit: customer.creditLimit,
      paymentTermCode: customer.paymentTermCode ?? (customer.paymentTermsDays === undefined ? '' : String(customer.paymentTermsDays)),
      paymentTermsDays: customer.paymentTermsDays,
      status: customer.status,
      billingAddress: {
        street: customer.billingAddress.street,
        city: customer.billingAddress.city,
        state: customer.billingAddress.state ?? '',
        postalCode: customer.billingAddress.postalCode,
        country: customer.billingAddress.country,
      },
      shippingSameAsBilling: !customer.shippingAddress,
      shippingAddress: {
        street: customer.shippingAddress?.street ?? '',
        city: customer.shippingAddress?.city ?? '',
        state: customer.shippingAddress?.state ?? '',
        postalCode: customer.shippingAddress?.postalCode ?? '',
        country: customer.shippingAddress?.country ?? '',
      },
      primaryContact: {
        name: customer.primaryContact?.name ?? '',
        jobTitle: customer.primaryContact?.jobTitle ?? '',
        email: customer.primaryContact?.email ?? '',
        phone: customer.primaryContact?.phone ?? '',
      },
      notes: customer.notes ?? '',
    };
  }

  const defaults: CustomerFormValues = {
    name: '',
    type: 'company',
    email: '',
    phone: '',
    website: '',
    taxNumber: '',
    currency: '',
    creditLimit: undefined,
    paymentTermCode: '',
    paymentTermsDays: undefined,
    status: 'active',
    billingAddress: {
      street: '',
      city: '',
      state: '',
      postalCode: '',
      country: 'US',
    },
    shippingSameAsBilling: true,
    shippingAddress: { street: '', city: '', state: '', postalCode: '', country: '' },
    primaryContact: { name: '', jobTitle: '', email: '', phone: '' },
    notes: '',
  };

  return {
    ...defaults,
    ...initialValues,
    billingAddress: {
      ...defaults.billingAddress,
      ...initialValues?.billingAddress,
    },
    shippingAddress: {
      ...defaults.shippingAddress,
      ...initialValues?.shippingAddress,
    },
    primaryContact: {
      ...defaults.primaryContact,
      ...initialValues?.primaryContact,
    },
  };
}

export function CustomerFormModal({
  isOpen,
  onClose,
  onSubmit,
  customer,
  initialValues,
  title,
  submitLabel,
  successMessage,
}: CustomerFormModalProps) {
  const { currencyCode, supportedCurrencies, isLoading: isCurrencyLoading } = useTenantCurrency();
  const currencyOptions = supportedCurrencies.map((code) => ({ value: code, label: code }));
  const isEditing = Boolean(customer);
  const {
    control,
    handleSubmit,
    register,
    reset,
    getValues,
    setValue,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useAppForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: getDefaultValues(customer, initialValues),
  });
  const shippingSameAsBilling = watch('shippingSameAsBilling');
  const customerType = watch('type');
  const selectedCurrency = watch('currency');
  const [activeTab, setActiveTab] = useState<'account' | 'addresses' | 'contact'>('account');

  useEffect(() => {
    if (isOpen) {
      setActiveTab('account');
      reset(getDefaultValues(customer, initialValues));
    }
  }, [customer, initialValues, isOpen, reset]);

  useEffect(() => {
    if (isOpen && currencyCode && !getValues('currency')) {
      setValue('currency', currencyCode);
    }
  }, [currencyCode, getValues, isOpen, setValue]);

  const submitForm = async (data: CustomerFormValues) => {
    try {
      await onSubmit({
        ...data,
        taxNumber: data.type === 'company' ? data.taxNumber : '',
      });
      appToast.success(successMessage ?? (isEditing ? 'Customer updated successfully.' : 'Customer created successfully.'));
      onClose();
    } catch (error) {
      const message = getErrorMessage(error, 'Unable to save the customer. Please try again.');
      if (message.toLowerCase().includes('email address already exists')) {
        setError('email', { type: 'validate', message });
      } else if (message.toLowerCase().includes('phone number already exists')) {
        setError('phone', { type: 'validate', message });
      }
      appToast.error(message);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => undefined : onClose}
      title={title ?? (isEditing ? 'Edit Customer' : 'Create New Customer')}
      maxWidth="840px"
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
            {submitLabel ?? (isEditing ? 'Save Changes' : 'Create Customer')}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} className="space-y-5" noValidate onSubmit={handleSubmit(submitForm)}>
        {/* Modal Section Tabs */}
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1">
          {(
            [
              { id: 'account', label: 'Account & Terms' },
              { id: 'addresses', label: 'Addresses' },
              { id: 'contact', label: 'Contact & Notes' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                activeTab === tab.id
                  ? 'bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Account & Commercial Terms */}
        <div className={activeTab === 'account' ? 'space-y-5' : 'hidden'}>
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Building2 size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Customer Details</h3>
                <p className="text-xs text-slate-500">Core account and contact information.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Customer Name" htmlFor="customer-name" required error={errors.name?.message}>
                <TextInput id="customer-name" required error={Boolean(errors.name)} aria-describedby={errors.name ? 'customer-name-error' : undefined} placeholder="e.g. Acme Corp" {...register('name')} />
              </FormField>

              <FormField label="Customer Type" htmlFor="customer-type" required error={errors.type?.message}>
                <Select id="customer-type" required error={Boolean(errors.type)} aria-describedby={errors.type ? 'customer-type-error' : undefined} options={[{ value: 'company', label: 'Company / Business' }, { value: 'individual', label: 'Individual Person' }]} {...register('type')} />
              </FormField>

              <FormField label="Status" htmlFor="customer-status" required error={errors.status?.message}>
                <Select id="customer-status" required error={Boolean(errors.status)} aria-describedby={errors.status ? 'customer-status-error' : undefined} options={[{ value: 'active', label: 'Active' }, { value: 'lead', label: 'Lead' }, { value: 'inactive', label: 'Inactive' }]} {...register('status')} />
              </FormField>

              <FormField label="Email Address" htmlFor="customer-email" required error={errors.email?.message}>
                <TextInput id="customer-email" type="email" required error={Boolean(errors.email)} aria-describedby={errors.email ? 'customer-email-error' : undefined} placeholder="billing@example.com" {...register('email')} />
              </FormField>

              <FormField label="Phone Number" htmlFor="customer-phone" required error={errors.phone?.message}>
                <TextInput id="customer-phone" type="tel" required error={Boolean(errors.phone)} aria-describedby={errors.phone ? 'customer-phone-error' : undefined} placeholder="+94 77 123 4567" {...register('phone')} />
              </FormField>

              <FormField label="Website" htmlFor="customer-website" error={errors.website?.message}>
                <TextInput id="customer-website" type="url" error={Boolean(errors.website)} aria-describedby={errors.website ? 'customer-website-error' : undefined} placeholder="https://example.com" {...register('website')} />
              </FormField>

              {customerType === 'company' && (
                <FormField
                  className="sm:col-span-2"
                  label="Tax Identification Number (TIN/VAT No.)"
                  htmlFor="customer-tax-number"
                  error={errors.taxNumber?.message}
                  hint="Optional. Enter this only when the customer is tax registered."
                >
                  <TextInput id="customer-tax-number" error={Boolean(errors.taxNumber)} aria-describedby={errors.taxNumber ? 'customer-tax-number-error' : 'customer-tax-number-hint'} placeholder="Enter TIN or VAT registration number" {...register('taxNumber')} />
                </FormField>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <CreditCard size={16} aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-900">Commercial Terms</h3>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Currency" htmlFor="customer-currency" required error={errors.currency?.message}>
                <Select
                  id="customer-currency"
                  required
                  placeholder={isCurrencyLoading ? 'Loading currencies...' : 'Select currency'}
                  disabled={isCurrencyLoading || currencyOptions.length === 0}
                  error={Boolean(errors.currency)}
                  aria-describedby={errors.currency ? 'customer-currency-error' : undefined}
                  options={currencyOptions}
                  {...register('currency')}
                />
              </FormField>

              <FormField label="Credit Limit" htmlFor="customer-credit-limit" error={errors.creditLimit?.message} hint="Leave empty when no credit limit is assigned.">
                <Controller name="creditLimit" control={control} render={({ field: { value, onChange, ...field } }) => (
                  <CurrencyInput {...field} id="customer-credit-limit" min={0} step={1} currency={selectedCurrency || currencyCode || ''} value={value ?? ''} error={Boolean(errors.creditLimit)} aria-describedby={errors.creditLimit ? 'customer-credit-limit-error' : 'customer-credit-limit-hint'} placeholder="0" onChange={(nextValue) => onChange(nextValue === '' ? undefined : Math.round(nextValue))} />
                )} />
              </FormField>

              <FormField className="sm:col-span-2" label="Payment Terms" htmlFor="customer-payment-terms" error={errors.paymentTermCode?.message} hint="Optional. Controls the automatically calculated invoice due date when assigned.">
                <Controller name="paymentTermCode" control={control} render={({ field }) => (
                  <PaymentTermSelect id="customer-payment-terms" allowEmpty value={field.value} error={Boolean(errors.paymentTermCode)} aria-describedby={errors.paymentTermCode ? 'customer-payment-terms-error' : 'customer-payment-terms-hint'} onChange={(code, term) => { field.onChange(code); setValue('paymentTermsDays', term?.dueDays); }} />
                )} />
              </FormField>
            </div>
          </section>
        </div>

        {/* Tab 2: Addresses */}
        <div className={activeTab === 'addresses' ? 'space-y-5' : 'hidden'}>
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <MapPin size={16} aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-900">Billing Address</h3>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField className="sm:col-span-2" label="Street Address" htmlFor="customer-street" error={errors.billingAddress?.street?.message}>
                <TextInput id="customer-street" error={Boolean(errors.billingAddress?.street)} aria-describedby={errors.billingAddress?.street ? 'customer-street-error' : undefined} placeholder="123 Business Way" {...register('billingAddress.street')} />
              </FormField>
              <FormField label="City" htmlFor="customer-city" error={errors.billingAddress?.city?.message}>
                <TextInput id="customer-city" error={Boolean(errors.billingAddress?.city)} aria-describedby={errors.billingAddress?.city ? 'customer-city-error' : undefined} placeholder="City" {...register('billingAddress.city')} />
              </FormField>
              <FormField label="State / Province" htmlFor="customer-state" error={errors.billingAddress?.state?.message}>
                <TextInput id="customer-state" error={Boolean(errors.billingAddress?.state)} aria-describedby={errors.billingAddress?.state ? 'customer-state-error' : undefined} placeholder="State or province" {...register('billingAddress.state')} />
              </FormField>
              <FormField label="Postal Code" htmlFor="customer-postal-code" error={errors.billingAddress?.postalCode?.message}>
                <TextInput id="customer-postal-code" error={Boolean(errors.billingAddress?.postalCode)} aria-describedby={errors.billingAddress?.postalCode ? 'customer-postal-code-error' : undefined} placeholder="Postal code" {...register('billingAddress.postalCode')} />
              </FormField>
              <FormField label="Country" htmlFor="customer-country" required error={errors.billingAddress?.country?.message}>
                <TextInput id="customer-country" required error={Boolean(errors.billingAddress?.country)} aria-describedby={errors.billingAddress?.country ? 'customer-country-error' : undefined} placeholder="Country" {...register('billingAddress.country')} />
              </FormField>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Truck size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Shipping Address</h3>
                <p className="text-xs text-slate-500">Use a separate delivery address when it differs from billing.</p>
              </div>
            </div>
            <div className="space-y-4">
              <Checkbox label="Shipping address is the same as billing" {...register('shippingSameAsBilling')} />
              {!shippingSameAsBilling && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField className="sm:col-span-2" label="Street Address" htmlFor="customer-shipping-street" error={errors.shippingAddress?.street?.message}>
                    <TextInput id="customer-shipping-street" error={Boolean(errors.shippingAddress?.street)} {...register('shippingAddress.street')} />
                  </FormField>
                  <FormField label="City" htmlFor="customer-shipping-city" error={errors.shippingAddress?.city?.message}>
                    <TextInput id="customer-shipping-city" error={Boolean(errors.shippingAddress?.city)} {...register('shippingAddress.city')} />
                  </FormField>
                  <FormField label="State / Province" htmlFor="customer-shipping-state" error={errors.shippingAddress?.state?.message}>
                    <TextInput id="customer-shipping-state" error={Boolean(errors.shippingAddress?.state)} {...register('shippingAddress.state')} />
                  </FormField>
                  <FormField label="Postal Code" htmlFor="customer-shipping-postal" error={errors.shippingAddress?.postalCode?.message}>
                    <TextInput id="customer-shipping-postal" error={Boolean(errors.shippingAddress?.postalCode)} {...register('shippingAddress.postalCode')} />
                  </FormField>
                  <FormField label="Country" htmlFor="customer-shipping-country" required error={errors.shippingAddress?.country?.message}>
                    <TextInput id="customer-shipping-country" error={Boolean(errors.shippingAddress?.country)} {...register('shippingAddress.country')} />
                  </FormField>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Tab 3: Primary Contact & Notes */}
        <div className={activeTab === 'contact' ? 'space-y-5' : 'hidden'}>
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Contact size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Primary Contact</h3>
                <p className="text-xs text-slate-500">Main person for commercial and account communication.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Contact Name" htmlFor="customer-contact-name" error={errors.primaryContact?.name?.message}>
                <TextInput id="customer-contact-name" error={Boolean(errors.primaryContact?.name)} {...register('primaryContact.name')} />
              </FormField>
              <FormField label="Job Title" htmlFor="customer-contact-title" error={errors.primaryContact?.jobTitle?.message}>
                <TextInput id="customer-contact-title" error={Boolean(errors.primaryContact?.jobTitle)} {...register('primaryContact.jobTitle')} />
              </FormField>
              <FormField label="Contact Email" htmlFor="customer-contact-email" error={errors.primaryContact?.email?.message}>
                <TextInput id="customer-contact-email" type="email" error={Boolean(errors.primaryContact?.email)} {...register('primaryContact.email')} />
              </FormField>
              <FormField label="Contact Phone" htmlFor="customer-contact-phone" error={errors.primaryContact?.phone?.message}>
                <TextInput id="customer-contact-phone" type="tel" error={Boolean(errors.primaryContact?.phone)} {...register('primaryContact.phone')} />
              </FormField>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <FileText size={16} aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-900">Notes</h3>
            </div>
            <FormField label="Customer Notes" htmlFor="customer-notes" error={errors.notes?.message}>
              <Textarea id="customer-notes" rows={4} error={Boolean(errors.notes)} aria-describedby={errors.notes ? 'customer-notes-error' : undefined} placeholder="Account notes, preferences, or billing instructions" {...register('notes')} />
            </FormField>
          </section>
        </div>
      </form>
    </Modal>
  );
}
