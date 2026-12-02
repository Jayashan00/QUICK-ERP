import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Globe,
  Landmark,
  Mail,
  MapPin,
  Phone,
  Receipt,
  Smartphone,
  Tag,
  User,
  Wallet,
  XCircle,
} from 'lucide-react';

import { Card } from '@/shared/components/common/Card';
import { formatDate } from '@/shared/utils/formatters';
import type { Supplier } from '../types/supplier';
import { SupplierStatusBadge } from './SupplierStatusBadge';
import {
  SUPPLIER_CATEGORY_LABELS,
  SUPPLIER_PAYMENT_METHOD_LABELS,
  formatMaskedAccountNumber,
} from '../schemas/supplier.schema';

interface SupplierOverviewProps {
  supplier: Supplier;
}

export function SupplierOverview({ supplier }: SupplierOverviewProps) {
  const formattedCreated = supplier.createdAt ? formatDate(supplier.createdAt) : '—';
  const formattedUpdated = supplier.updatedAt ? formatDate(supplier.updatedAt) : '—';

  const categoryLabel = supplier.category
    ? SUPPLIER_CATEGORY_LABELS[supplier.category] ?? supplier.category
    : 'Uncategorized';

  const statusIcon =
    supplier.status === 'active' ? (
      <CheckCircle2 size={22} aria-hidden="true" />
    ) : supplier.status === 'pending' ? (
      <Clock size={22} aria-hidden="true" />
    ) : (
      <XCircle size={22} aria-hidden="true" />
    );

  const statusIconBg =
    supplier.status === 'active'
      ? 'bg-[#00b85c]'
      : supplier.status === 'pending'
        ? 'bg-[#f97316]'
        : 'bg-slate-600';

  return (
    <div className="space-y-6">
      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div
            className={`flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-sm ${statusIconBg}`}
          >
            {statusIcon}
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Account Status
            </span>
            <div className="mt-1.5 flex items-center gap-2">
              <SupplierStatusBadge status={supplier.status} />
            </div>
            <p className="mt-2 text-xs text-slate-500">Current vendor standing</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <Tag size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Category / Type
            </span>
            <p className="mt-1 truncate text-base font-bold text-slate-900" title={categoryLabel}>
              {categoryLabel}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">Industry classification</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
            <CreditCard size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Payment &amp; Terms
            </span>
            <div className="mt-1 flex items-center gap-2 text-base font-bold text-slate-900">
              <span className="font-mono">{supplier.currency}</span>
              <span className="text-slate-300">•</span>
              <span className="text-sm font-semibold text-slate-700">
                {supplier.paymentTermsDays !== undefined && supplier.paymentTermsDays > 0
                  ? `Net ${supplier.paymentTermsDays}d`
                  : 'Immediate'}
              </span>
            </div>
            <p className="mt-1.5 truncate text-xs text-slate-500">
              {supplier.paymentMethod
                ? SUPPLIER_PAYMENT_METHOD_LABELS[supplier.paymentMethod] ?? supplier.paymentMethod
                : 'Payment method not set'}
            </p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#7c3aed] text-white shadow-sm">
            <User size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Primary Contact
            </span>
            <p
              className="mt-1 truncate text-base font-bold text-slate-900"
              title={supplier.contactPerson}
            >
              {supplier.contactPerson}
            </p>
            <p className="mt-1.5 truncate text-xs text-slate-500" title={supplier.email}>
              {supplier.email}
            </p>
          </div>
        </div>
      </div>

      {/* Main Detail Cards Grid */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Basic Information & Commercial Profile */}
        <Card className="glass-card rounded-2xl p-6">
          <h3 className="mb-4 flex items-center gap-2.5 text-sm font-semibold text-slate-900">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Building2 size={16} aria-hidden="true" />
            </span>
            Basic Supplier Information
          </h3>
          <dl className="divide-y divide-slate-200/70 text-sm">
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Supplier Name</dt>
              <dd className="text-right font-semibold text-slate-900">{supplier.name}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Supplier Code</dt>
              <dd>
                <span className="inline-flex rounded-lg bg-purple-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]">
                  {supplier.code}
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Category / Type</dt>
              <dd>
                <span className="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-800">
                  {categoryLabel}
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Commercial Currency</dt>
              <dd className="font-mono font-semibold text-slate-900">{supplier.currency}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Payment Terms</dt>
              <dd className="font-medium text-slate-900">
                {supplier.paymentTermsDays !== undefined && supplier.paymentTermsDays > 0
                  ? `Net ${supplier.paymentTermsDays} Days`
                  : 'Immediate / Due on receipt'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Account Status</dt>
              <dd>
                <SupplierStatusBadge status={supplier.status} />
              </dd>
            </div>
          </dl>
        </Card>

        {/* Contact Information */}
        <Card className="glass-card rounded-2xl p-6">
          <h3 className="mb-4 flex items-center gap-2.5 text-sm font-semibold text-slate-900">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <User size={16} aria-hidden="true" />
            </span>
            Contact Information
          </h3>
          <dl className="divide-y divide-slate-200/70 text-sm">
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Contact Person</dt>
              <dd className="text-right font-semibold text-slate-900">{supplier.contactPerson}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Email Address</dt>
              <dd className="min-w-0 font-medium text-slate-900">
                <a
                  href={`mailto:${supplier.email}`}
                  className="inline-flex items-center gap-1.5 text-[#6d28d9] hover:underline"
                >
                  <Mail size={14} className="shrink-0 text-purple-400" />
                  <span className="truncate">{supplier.email}</span>
                </a>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Primary Phone</dt>
              <dd className="font-medium text-slate-900">
                <a
                  href={`tel:${supplier.phone}`}
                  className="inline-flex items-center gap-1.5 text-[#6d28d9] hover:underline"
                >
                  <Phone size={14} className="shrink-0 text-purple-400" />
                  <span>{supplier.phone}</span>
                </a>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Mobile Phone</dt>
              <dd className="font-medium text-slate-900">
                {supplier.mobile ? (
                  <a
                    href={`tel:${supplier.mobile}`}
                    className="inline-flex items-center gap-1.5 text-[#6d28d9] hover:underline"
                  >
                    <Smartphone size={14} className="shrink-0 text-purple-400" />
                    <span>{supplier.mobile}</span>
                  </a>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Website</dt>
              <dd className="min-w-0 font-medium text-slate-900">
                {supplier.website ? (
                  <a
                    href={supplier.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[#6d28d9] hover:underline"
                  >
                    <Globe size={14} className="shrink-0 text-purple-400" />
                    <span className="truncate">{supplier.website}</span>
                    <ExternalLink size={12} className="shrink-0 text-purple-400" />
                  </a>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </dd>
            </div>
          </dl>
        </Card>

        {/* Physical Address Information */}
        <Card className="glass-card rounded-2xl p-6">
          <h3 className="mb-4 flex items-center gap-2.5 text-sm font-semibold text-slate-900">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <MapPin size={16} aria-hidden="true" />
            </span>
            Address Information
          </h3>
          <dl className="divide-y divide-slate-200/70 text-sm">
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Address Line 1</dt>
              <dd className="text-right font-medium text-slate-900">
                {supplier.address.street || '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Address Line 2</dt>
              <dd className="text-right font-medium text-slate-900">
                {supplier.address.street2 || '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">City</dt>
              <dd className="font-medium text-slate-900">{supplier.address.city || '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">State / Province</dt>
              <dd className="font-medium text-slate-900">{supplier.address.state || '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Postal / Zip Code</dt>
              <dd className="font-mono font-medium text-slate-900">
                {supplier.address.postalCode || '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Country</dt>
              <dd className="font-medium text-slate-900">{supplier.address.country || '—'}</dd>
            </div>
          </dl>
        </Card>

        {/* Tax / VAT Information */}
        <Card className="glass-card rounded-2xl p-6">
          <h3 className="mb-4 flex items-center gap-2.5 text-sm font-semibold text-slate-900">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Receipt size={16} aria-hidden="true" />
            </span>
            Tax / VAT Information
          </h3>
          <dl className="divide-y divide-slate-200/70 text-sm">
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Tax ID</dt>
              <dd className="font-mono font-semibold text-slate-800">{supplier.taxNumber || '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">VAT Number</dt>
              <dd className="font-mono font-semibold text-slate-800">{supplier.vatNumber || '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Registration Number</dt>
              <dd className="font-mono font-semibold text-slate-800">
                {supplier.registrationNumber || '—'}
              </dd>
            </div>
          </dl>
        </Card>

        {/* Payment Settings */}
        <Card className="glass-card rounded-2xl p-6">
          <h3 className="mb-4 flex items-center gap-2.5 text-sm font-semibold text-slate-900">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Wallet size={16} aria-hidden="true" />
            </span>
            Payment Settings
          </h3>
          <dl className="divide-y divide-slate-200/70 text-sm">
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Payment Terms</dt>
              <dd className="font-medium text-slate-900">
                {supplier.paymentTermsDays !== undefined && supplier.paymentTermsDays > 0
                  ? `Net ${supplier.paymentTermsDays} Days`
                  : 'Immediate / Due on receipt'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Preferred Payment Method</dt>
              <dd className="font-medium text-slate-900">
                {supplier.paymentMethod ? (
                  <span className="inline-flex items-center rounded-lg bg-purple-50 px-2.5 py-0.5 text-xs font-semibold text-[#6d28d9]">
                    {SUPPLIER_PAYMENT_METHOD_LABELS[supplier.paymentMethod] ?? supplier.paymentMethod}
                  </span>
                ) : (
                  <span className="text-slate-400">Not configured</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-slate-500">Commercial Currency</dt>
              <dd className="font-mono font-semibold text-slate-900">{supplier.currency}</dd>
            </div>
          </dl>
        </Card>

        {/* Bank / Payment Details */}
        <Card className="glass-card rounded-2xl p-6">
          <h3 className="mb-4 flex items-center gap-2.5 text-sm font-semibold text-slate-900">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Landmark size={16} aria-hidden="true" />
            </span>
            Bank / Payment Details
          </h3>
          {supplier.bankDetails && Object.values(supplier.bankDetails).some(Boolean) ? (
            <dl className="divide-y divide-slate-200/70 text-sm">
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-slate-500">Bank Name</dt>
                <dd className="font-medium text-slate-900">
                  {supplier.bankDetails.bankName || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-slate-500">Account Name / Holder</dt>
                <dd className="font-medium text-slate-900">
                  {supplier.bankDetails.accountName || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-slate-500">Account Number</dt>
                <dd className="font-mono font-semibold text-slate-900">
                  {formatMaskedAccountNumber(supplier.bankDetails.accountNumber)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-slate-500">Branch / Routing</dt>
                <dd className="font-medium text-slate-900">
                  {[supplier.bankDetails.branch, supplier.bankDetails.branchCode]
                    .filter(Boolean)
                    .join(' • ') || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-slate-500">SWIFT / BIC</dt>
                <dd className="font-mono font-semibold text-slate-800">
                  {supplier.bankDetails.swiftCode || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-slate-500">IBAN</dt>
                <dd className="font-mono font-semibold text-slate-800">
                  {supplier.bankDetails.iban || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-slate-500">Account Currency</dt>
                <dd className="font-mono font-semibold text-slate-900">
                  {supplier.bankDetails.currency || supplier.currency}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200/80 bg-white/50 p-6 text-center">
              <Landmark size={24} className="mx-auto text-slate-400" />
              <p className="mt-2 text-xs font-semibold text-slate-700">No Bank Account Configured</p>
              <p className="mt-1 text-xs text-slate-500">
                Banking details have not been provided for this vendor yet.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* Additional Information & Audit Card */}
      <Card className="glass-card rounded-2xl p-6">
        <h3 className="mb-4 flex items-center gap-2.5 text-sm font-semibold text-slate-900">
          <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
            <Calendar size={16} aria-hidden="true" />
          </span>
          Additional Information &amp; Audit
        </h3>
        <div className="space-y-4">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Internal Notes
            </span>
            <p className="mt-1.5 whitespace-pre-wrap rounded-xl border border-slate-200/60 bg-white/60 p-3.5 text-sm text-slate-700">
              {supplier.notes ? supplier.notes : 'No internal notes provided for this vendor.'}
            </p>
          </div>

          <dl className="grid grid-cols-1 gap-4 border-t border-slate-200/70 pt-3 text-sm sm:grid-cols-2">
            <div className="flex justify-between py-1">
              <dt className="text-slate-500">Created On</dt>
              <dd className="font-medium text-slate-700">{formattedCreated}</dd>
            </div>
            <div className="flex justify-between py-1">
              <dt className="text-slate-500">Last Updated</dt>
              <dd className="font-medium text-slate-700">{formattedUpdated}</dd>
            </div>
          </dl>
        </div>
      </Card>
    </div>
  );
}
