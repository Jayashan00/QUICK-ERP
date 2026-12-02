import { useEffect, useState } from 'react';
import { Controller } from 'react-hook-form';
import {
  Building2,
  Contact,
  CreditCard,
  FileText,
  Landmark,
  MapPin,
  Receipt,
} from 'lucide-react';
import { useAppForm } from '@/shared/hooks';
import { zodResolver } from '@hookform/resolvers/zod';

import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { FormField } from '@/shared/components/forms/FormField';
import { FormSubmitError } from '@/shared/components/forms/FormSubmitError';
import { Select } from '@/shared/components/forms/Select';
import { Textarea } from '@/shared/components/forms/Textarea';
import { TextInput } from '@/shared/components/forms/TextInput';
import { getErrorMessage } from '@/shared/utils/errors';
import { appToast } from '@/shared/utils/toast';
import { PaymentTermSelect } from '@/features/settings/finance/components/PaymentTermSelect';
import { useTenantCurrency } from '@/features/settings/finance/currency';

import type { Supplier, SupplierCategory, SupplierPaymentMethod } from '../types/supplier';
import type { CreateSupplierInput } from '../services/supplierService';
import {
  supplierSchema,
  SUPPLIER_STATUS_OPTIONS,
  SUPPLIER_CATEGORY_OPTIONS,
  SUPPLIER_COUNTRIES,
  SUPPLIER_PAYMENT_METHOD_OPTIONS,
  type SupplierFormValues,
} from '../schemas/supplier.schema';

interface SupplierFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateSupplierInput) => Promise<void>;
  supplier?: Supplier | null;
  canEditStatus?: boolean;
}

const FORM_ID = 'supplier-modal-form';

function getDefaultValues(supplier?: Supplier | null): SupplierFormValues {
  if (supplier) {
    return {
      name: supplier.name,
      category: supplier.category ?? '',
      contactPerson: supplier.contactPerson,
      email: supplier.email,
      phone: supplier.phone,
      mobile: supplier.mobile ?? '',
      website: supplier.website ?? '',
      taxNumber: supplier.taxNumber ?? '',
      vatNumber: supplier.vatNumber ?? '',
      registrationNumber: supplier.registrationNumber ?? '',
      currency: supplier.currency,
      paymentTermCode:
        supplier.paymentTermCode ??
        (supplier.paymentTermsDays === undefined ? '' : String(supplier.paymentTermsDays)),
      paymentTermsDays: supplier.paymentTermsDays,
      paymentMethod: supplier.paymentMethod ?? 'bank_transfer',
      bankDetails: {
        bankName: supplier.bankDetails?.bankName ?? '',
        accountName: supplier.bankDetails?.accountName ?? '',
        accountNumber: supplier.bankDetails?.accountNumber ?? '',
        branch: supplier.bankDetails?.branch ?? '',
        branchCode: supplier.bankDetails?.branchCode ?? '',
        swiftCode: supplier.bankDetails?.swiftCode ?? '',
        iban: supplier.bankDetails?.iban ?? '',
        currency: supplier.bankDetails?.currency ?? '',
      },
      status: supplier.status,
      address: {
        street: supplier.address.street,
        street2: supplier.address.street2 ?? '',
        city: supplier.address.city,
        state: supplier.address.state ?? '',
        postalCode: supplier.address.postalCode,
        country: supplier.address.country,
      },
      notes: supplier.notes ?? '',
    };
  }

  return {
    name: '',
    category: '',
    contactPerson: '',
    email: '',
    phone: '',
    mobile: '',
    website: '',
    taxNumber: '',
    vatNumber: '',
    registrationNumber: '',
    currency: '',
    paymentTermCode: '',
    paymentTermsDays: 30,
    paymentMethod: 'bank_transfer',
    bankDetails: {
      bankName: '',
      accountName: '',
      accountNumber: '',
      branch: '',
      branchCode: '',
      swiftCode: '',
      iban: '',
      currency: '',
    },
    status: 'active',
    address: {
      street: '',
      street2: '',
      city: '',
      state: '',
      postalCode: '',
      country: 'US',
    },
    notes: '',
  };
}

function toSupplierPayload(values: SupplierFormValues): CreateSupplierInput {
  return {
    ...values,
    category: values.category ? (values.category as SupplierCategory) : undefined,
    paymentMethod: values.paymentMethod
      ? (values.paymentMethod as SupplierPaymentMethod)
      : undefined,
    bankDetails:
      values.paymentMethod === 'cash' || !values.bankDetails
        ? undefined
        : {
            bankName: values.bankDetails.bankName || undefined,
            accountName: values.bankDetails.accountName || undefined,
            accountNumber: values.bankDetails.accountNumber || undefined,
            branch: values.bankDetails.branch || undefined,
            branchCode: values.bankDetails.branchCode || undefined,
            swiftCode: values.bankDetails.swiftCode || undefined,
            iban: values.bankDetails.iban || undefined,
            currency: values.bankDetails.currency || undefined,
          },
    mobile: values.mobile || undefined,
    website: values.website || undefined,
    taxNumber: values.taxNumber || undefined,
    vatNumber: values.vatNumber || undefined,
    registrationNumber: values.registrationNumber || undefined,
    notes: values.notes || undefined,
    address: {
      ...values.address,
      street2: values.address.street2 || undefined,
      state: values.address.state || undefined,
    },
  };
}

export function SupplierFormModal({
  isOpen,
  onClose,
  onSubmit,
  supplier,
  canEditStatus = true,
}: SupplierFormModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const { currencyCode, supportedCurrencies, isLoading: isCurrencyLoading } = useTenantCurrency();
  const currencyOptions = supportedCurrencies.map((code) => ({ value: code, label: code }));
  const isEditing = Boolean(supplier);

  const {
    control,
    handleSubmit,
    register,
    reset,
    getValues,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useAppForm<SupplierFormValues>({
    resolver: zodResolver(supplierSchema),
    defaultValues: getDefaultValues(supplier),
  });

  const selectedPaymentMethod = watch('paymentMethod');

  useEffect(() => {
    if (isOpen) {
      setSubmitError(null);
      reset(getDefaultValues(supplier));
    }
  }, [isOpen, supplier, reset]);

  useEffect(() => {
    if (isOpen && !isEditing && currencyCode && !getValues('currency')) {
      setValue('currency', currencyCode);
    }
  }, [currencyCode, getValues, isEditing, isOpen, setValue]);

  const submitForm = async (data: SupplierFormValues) => {
    setSubmitError(null);
    try {
      await onSubmit(toSupplierPayload(data));
      appToast.success(
        isEditing
          ? `Supplier "${data.name}" updated successfully.`
          : `Supplier "${data.name}" created successfully.`,
      );
      onClose();
    } catch (error) {
      const msg = getErrorMessage(error, 'Unable to save the supplier. Please try again.');
      setSubmitError(msg);
      appToast.error(msg);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => undefined : onClose}
      title={isEditing ? `Edit Supplier: ${supplier?.name}` : 'Add New Supplier'}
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
            {isEditing ? 'Save Changes' : 'Create Supplier'}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} className="space-y-5" noValidate onSubmit={handleSubmit(submitForm)}>
        {submitError && <FormSubmitError message={submitError} />}

        {/* Supplier Details */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Building2 size={16} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Supplier Information</h3>
              <p className="text-xs text-slate-500">
                Core details identifying the vendor or supplier in your directory.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              className="sm:col-span-2"
              label="Supplier Name"
              htmlFor="modal-supplier-name"
              required
              error={errors.name?.message}
            >
              <TextInput
                id="modal-supplier-name"
                placeholder="e.g. Acme Industrial Supplies"
                error={Boolean(errors.name)}
                {...register('name')}
              />
            </FormField>
            <FormField
              label="Category / Classification"
              htmlFor="modal-supplier-category"
              error={errors.category?.message}
            >
              <Select
                id="modal-supplier-category"
                options={[
                  { value: '', label: 'Select category...' },
                  ...SUPPLIER_CATEGORY_OPTIONS,
                ]}
                error={Boolean(errors.category)}
                {...register('category')}
              />
            </FormField>
            <FormField
              label="Supplier Status"
              htmlFor="modal-supplier-status"
              required
              error={errors.status?.message}
              hint={!canEditStatus ? 'You do not have permission to modify status' : undefined}
            >
              <Select
                id="modal-supplier-status"
                options={SUPPLIER_STATUS_OPTIONS}
                error={Boolean(errors.status)}
                disabled={!canEditStatus}
                {...register('status')}
              />
            </FormField>
          </div>
        </section>

        {/* Contact Information */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Contact size={16} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Contact Information</h3>
              <p className="text-xs text-slate-500">
                Primary liaison, phone, email, and digital presence.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Contact Person"
              htmlFor="modal-supplier-contact"
              required
              error={errors.contactPerson?.message}
            >
              <TextInput
                id="modal-supplier-contact"
                placeholder="e.g. Jane Doe"
                error={Boolean(errors.contactPerson)}
                {...register('contactPerson')}
              />
            </FormField>
            <FormField
              label="Email Address"
              htmlFor="modal-supplier-email"
              required
              error={errors.email?.message}
            >
              <TextInput
                id="modal-supplier-email"
                type="email"
                placeholder="e.g. sales@vendor.com"
                error={Boolean(errors.email)}
                {...register('email')}
              />
            </FormField>
            <FormField
              label="Primary Phone Number"
              htmlFor="modal-supplier-phone"
              required
              error={errors.phone?.message}
            >
              <TextInput
                id="modal-supplier-phone"
                type="tel"
                placeholder="e.g. +94 77 123 4567"
                error={Boolean(errors.phone)}
                {...register('phone')}
              />
            </FormField>
            <FormField
              label="Mobile Phone"
              htmlFor="modal-supplier-mobile"
              error={errors.mobile?.message}
            >
              <TextInput
                id="modal-supplier-mobile"
                type="tel"
                placeholder="Optional direct line"
                error={Boolean(errors.mobile)}
                {...register('mobile')}
              />
            </FormField>
            <FormField
              className="sm:col-span-2"
              label="Website"
              htmlFor="modal-supplier-website"
              error={errors.website?.message}
            >
              <TextInput
                id="modal-supplier-website"
                type="url"
                placeholder="https://www.example.com"
                error={Boolean(errors.website)}
                {...register('website')}
              />
            </FormField>
          </div>
        </section>

        {/* Address Information */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <MapPin size={16} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Address Information</h3>
              <p className="text-xs text-slate-500">
                Mailing, headquarters, or warehouse location for shipping and invoicing.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              className="sm:col-span-2"
              label="Address Line 1"
              htmlFor="modal-supplier-street"
              required
              error={errors.address?.street?.message}
            >
              <TextInput
                id="modal-supplier-street"
                placeholder="e.g. 100 Industrial Parkway"
                error={Boolean(errors.address?.street)}
                {...register('address.street')}
              />
            </FormField>
            <FormField
              className="sm:col-span-2"
              label="Address Line 2"
              htmlFor="modal-supplier-street2"
              error={errors.address?.street2?.message}
            >
              <TextInput
                id="modal-supplier-street2"
                placeholder="Suite, building, floor (optional)"
                error={Boolean(errors.address?.street2)}
                {...register('address.street2')}
              />
            </FormField>
            <FormField
              label="City"
              htmlFor="modal-supplier-city"
              required
              error={errors.address?.city?.message}
            >
              <TextInput
                id="modal-supplier-city"
                placeholder="e.g. Colombo"
                error={Boolean(errors.address?.city)}
                {...register('address.city')}
              />
            </FormField>
            <FormField
              label="State / Province"
              htmlFor="modal-supplier-state"
              error={errors.address?.state?.message}
            >
              <TextInput
                id="modal-supplier-state"
                placeholder="e.g. Western"
                error={Boolean(errors.address?.state)}
                {...register('address.state')}
              />
            </FormField>
            <FormField
              label="Postal / Zip Code"
              htmlFor="modal-supplier-postal"
              required
              error={errors.address?.postalCode?.message}
            >
              <TextInput
                id="modal-supplier-postal"
                placeholder="e.g. 00100"
                error={Boolean(errors.address?.postalCode)}
                {...register('address.postalCode')}
              />
            </FormField>
            <FormField
              label="Country"
              htmlFor="modal-supplier-country"
              required
              error={errors.address?.country?.message}
            >
              <Select
                id="modal-supplier-country"
                options={SUPPLIER_COUNTRIES.map((c) => ({ value: c.value, label: c.label }))}
                error={Boolean(errors.address?.country)}
                {...register('address.country')}
              />
            </FormField>
          </div>
        </section>

        {/* Tax / VAT Information */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Receipt size={16} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Tax &amp; Registration</h3>
              <p className="text-xs text-slate-500">
                Optional fiscal identifiers and business registration details.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Tax ID" htmlFor="modal-supplier-tax" error={errors.taxNumber?.message}>
              <TextInput
                id="modal-supplier-tax"
                placeholder="Primary tax ID or TIN"
                error={Boolean(errors.taxNumber)}
                {...register('taxNumber')}
              />
            </FormField>
            <FormField label="VAT Number" htmlFor="modal-supplier-vat" error={errors.vatNumber?.message}>
              <TextInput
                id="modal-supplier-vat"
                placeholder="Value-added tax number"
                error={Boolean(errors.vatNumber)}
                {...register('vatNumber')}
              />
            </FormField>
            <FormField
              className="sm:col-span-2"
              label="Registration Number"
              htmlFor="modal-supplier-registration"
              error={errors.registrationNumber?.message}
            >
              <TextInput
                id="modal-supplier-registration"
                placeholder="Corporate or trade register ID"
                error={Boolean(errors.registrationNumber)}
                {...register('registrationNumber')}
              />
            </FormField>
          </div>
        </section>

        {/* Payment Settings */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <CreditCard size={16} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Payment Settings</h3>
              <p className="text-xs text-slate-500">
                Currency, agreed payment terms, and preferred disbursement method.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Commercial Currency"
              htmlFor="modal-supplier-currency"
              required
              error={errors.currency?.message}
            >
              <Select
                id="modal-supplier-currency"
                options={currencyOptions}
                error={Boolean(errors.currency)}
                disabled={isCurrencyLoading || currencyOptions.length === 0}
                {...register('currency')}
              />
            </FormField>
            <FormField
              label="Payment Terms"
              htmlFor="modal-supplier-terms"
              required
              error={errors.paymentTermCode?.message}
            >
              <Controller
                name="paymentTermCode"
                control={control}
                render={({ field }) => (
                  <PaymentTermSelect
                    id="modal-supplier-terms"
                    required
                    value={field.value || String(supplier?.paymentTermsDays ?? '')}
                    onChange={(code, term) => {
                      field.onChange(code);
                      setValue('paymentTermsDays', term?.dueDays);
                    }}
                    error={Boolean(errors.paymentTermCode)}
                  />
                )}
              />
            </FormField>
            <FormField
              className="sm:col-span-2"
              label="Preferred Payment Method"
              htmlFor="modal-supplier-payment-method"
              error={errors.paymentMethod?.message}
            >
              <Select
                id="modal-supplier-payment-method"
                options={[
                  { value: '', label: 'Select payment method...' },
                  ...SUPPLIER_PAYMENT_METHOD_OPTIONS,
                ]}
                error={Boolean(errors.paymentMethod)}
                {...register('paymentMethod')}
              />
            </FormField>
          </div>
        </section>

        {/* Bank Details */}
        {selectedPaymentMethod === 'bank_transfer' && (
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Landmark size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Bank / Payment Details</h3>
                <p className="text-xs text-slate-500">
                  Banking account information for electronic fund transfers. Account numbers are masked when viewed.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Bank Name"
                htmlFor="modal-supplier-bank-name"
                required
                error={errors.bankDetails?.bankName?.message}
              >
                <TextInput
                  id="modal-supplier-bank-name"
                  placeholder="e.g. Commercial Bank"
                  error={Boolean(errors.bankDetails?.bankName)}
                  {...register('bankDetails.bankName')}
                />
              </FormField>
              <FormField
                label="Account Name / Holder"
                htmlFor="modal-supplier-account-name"
                required
                error={errors.bankDetails?.accountName?.message}
              >
                <TextInput
                  id="modal-supplier-account-name"
                  placeholder="e.g. Acme Supplies Ltd"
                  error={Boolean(errors.bankDetails?.accountName)}
                  {...register('bankDetails.accountName')}
                />
              </FormField>
              <FormField
                label="Account Number"
                htmlFor="modal-supplier-account-number"
                required
                error={errors.bankDetails?.accountNumber?.message}
              >
                <TextInput
                  id="modal-supplier-account-number"
                  placeholder="e.g. 1234567890"
                  error={Boolean(errors.bankDetails?.accountNumber)}
                  {...register('bankDetails.accountNumber')}
                />
              </FormField>
              <FormField
                label="Branch Name"
                htmlFor="modal-supplier-branch"
                error={errors.bankDetails?.branch?.message}
              >
                <TextInput
                  id="modal-supplier-branch"
                  placeholder="e.g. Main Branch"
                  error={Boolean(errors.bankDetails?.branch)}
                  {...register('bankDetails.branch')}
                />
              </FormField>
              <FormField
                label="Branch Code / Routing"
                htmlFor="modal-supplier-branch-code"
                error={errors.bankDetails?.branchCode?.message}
              >
                <TextInput
                  id="modal-supplier-branch-code"
                  placeholder="e.g. 021000021"
                  error={Boolean(errors.bankDetails?.branchCode)}
                  {...register('bankDetails.branchCode')}
                />
              </FormField>
              <FormField
                label="SWIFT / BIC Code"
                htmlFor="modal-supplier-swift"
                error={errors.bankDetails?.swiftCode?.message}
              >
                <TextInput
                  id="modal-supplier-swift"
                  placeholder="e.g. CCEYLKLX"
                  className="font-mono text-sm uppercase"
                  error={Boolean(errors.bankDetails?.swiftCode)}
                  {...register('bankDetails.swiftCode')}
                />
              </FormField>
              <FormField
                label="IBAN"
                htmlFor="modal-supplier-iban"
                error={errors.bankDetails?.iban?.message}
              >
                <TextInput
                  id="modal-supplier-iban"
                  placeholder="International Bank Account Number"
                  className="font-mono text-sm uppercase"
                  error={Boolean(errors.bankDetails?.iban)}
                  {...register('bankDetails.iban')}
                />
              </FormField>
              <FormField
                label="Account Currency"
                htmlFor="modal-supplier-bank-currency"
                error={errors.bankDetails?.currency?.message}
              >
                <Select
                  id="modal-supplier-bank-currency"
                  options={[
                    { value: '', label: 'Same as supplier currency' },
                    ...currencyOptions,
                  ]}
                  error={Boolean(errors.bankDetails?.currency)}
                  disabled={isCurrencyLoading || currencyOptions.length === 0}
                  {...register('bankDetails.currency')}
                />
              </FormField>
            </div>
          </section>
        )}

        {/* Notes */}
        <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <FileText size={16} aria-hidden="true" />
            </span>
            <h3 className="text-sm font-semibold text-slate-900">Additional Notes</h3>
          </div>
          <FormField label="Internal Notes" htmlFor="modal-supplier-notes" error={errors.notes?.message}>
            <Textarea
              id="modal-supplier-notes"
              rows={3}
              placeholder="Add any specific vendor requirements, contract terms, or special conditions..."
              error={Boolean(errors.notes)}
              {...register('notes')}
            />
          </FormField>
        </section>
      </form>
    </Modal>
  );
}
