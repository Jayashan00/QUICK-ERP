import { formatDate, formatDateTime } from '@/shared/utils/formatters';
import { useState } from 'react';
import { Modal } from '@/shared/components/common/Modal';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import { Button } from '@/shared/components/common/Button';
import type { Customer } from '@/features/customers/types/customer';
import { useTenant } from '@/core/tenant/tenant-context';
import { useBranch } from '@/core/branch/branch-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { TENANT_PERMISSIONS as P } from '@/core/permissions';
import { useAuth } from '@/core/auth/auth-context';
import { documentService } from '@/features/documents/documentService';
import { DocumentManager } from '@/shared/components/documents/DocumentManager';
import { Mail, Phone, MapPin, Globe, DollarSign, History } from 'lucide-react';
import { useTenantCurrency } from '@/features/settings/finance/currency';

interface CustomerDetailModalProps {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit?: (customer: Customer) => void;
}

export function CustomerDetailModal({
  customer,
  isOpen,
  onClose,
  onEdit,
}: CustomerDetailModalProps) {
  const { tenantId } = useTenant();
  const { branchId, branches } = useBranch();
  const { user } = useAuth();
  const { permissions, hasPermission } = usePermissions();
  const { formatWholeMoneyInCurrency } = useTenantCurrency();
  const [documentRevision, setDocumentRevision] = useState(0);
  if (!customer) return null;
  const documentScope = {
    tenantId: tenantId ?? '',
    branchId: customer.branchId,
    permittedBranchIds: branches.map((branch) => branch.id),
  };
  const linkedDocuments = tenantId && branchId && hasPermission(P.DOCUMENTS.VIEW)
    ? documentService.linked(documentScope, permissions, 'Customer', customer.id)
    : [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Customer Details"
      maxWidth="880px"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {onEdit && (
            <Button
              variant="primary"
              className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
              onClick={() => {
                onClose();
                onEdit(customer);
              }}
            >
              Edit Customer
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {/* Top Profile Header Card */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4">
          <div className="flex items-center gap-3.5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[#7c3aed] text-base font-bold text-white shadow-sm">
              {customer.name.charAt(0).toUpperCase()}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900">{customer.name}</h2>
                <span className="rounded-lg bg-purple-100 px-2 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]">
                  {customer.code}
                </span>
              </div>
              <div className="mt-0.5 text-sm capitalize text-slate-600">{customer.type} Account</div>
            </div>
          </div>

          <StatusBadge status={customer.status} />
        </div>

        <div className="grid gap-5 md:grid-cols-12">
          {/* Left Column: Account, Terms, Address & Notes */}
          <div className="space-y-4 md:col-span-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-slate-500">Email</div>
                <div className="mt-0.5 flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900">
                  <Mail size={14} className="shrink-0 text-slate-400" />
                  <span className="truncate">{customer.email}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-slate-500">Phone</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <Phone size={14} className="shrink-0 text-slate-400" />
                  <span>{customer.phone || '—'}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-slate-500">Credit Limit</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">
                  {customer.creditLimit === undefined
                    ? 'Not assigned'
                    : formatWholeMoneyInCurrency(customer.creditLimit, customer.currency)}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-slate-500">Payment Terms</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">
                  {customer.paymentTermsDays === undefined ? 'Not assigned' : `Net ${customer.paymentTermsDays} days`}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-slate-500">Currency</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <DollarSign size={14} className="shrink-0 text-slate-400" />
                  <span>{customer.currency}</span>
                </div>
              </div>

              {customer.website && (
                <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-500">Website</div>
                  <div className="mt-0.5 flex items-center gap-1.5 truncate text-sm font-semibold">
                    <Globe size={14} className="shrink-0 text-slate-400" />
                    <a href={customer.website} target="_blank" rel="noreferrer" className="truncate text-[#6d28d9] hover:underline">
                      {customer.website}
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* Billing & Shipping Addresses */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <MapPin size={14} className="text-[#6d28d9]" />
                <span>Billing Address</span>
              </div>
              <div className="mt-1.5 text-xs leading-relaxed text-slate-700">
                {customer.billingAddress.street && <div>{customer.billingAddress.street}</div>}
                <div>
                  {[
                    customer.billingAddress.city,
                    customer.billingAddress.state,
                    customer.billingAddress.postalCode,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </div>
                <div>{customer.billingAddress.country}</div>
              </div>

              {customer.shippingAddress && (
                <div className="mt-3 border-t border-slate-200/70 pt-3">
                  <div className="text-xs font-semibold text-slate-700">Shipping Address</div>
                  <div className="mt-1 text-xs leading-relaxed text-slate-700">
                    {customer.shippingAddress.street && <div>{customer.shippingAddress.street}</div>}
                    <div>
                      {[
                        customer.shippingAddress.city,
                        customer.shippingAddress.state,
                        customer.shippingAddress.postalCode,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </div>
                    <div>{customer.shippingAddress.country}</div>
                  </div>
                </div>
              )}
            </div>

            {Boolean(customer.primaryContact || customer.contacts?.length) && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600">Contacts</div>
                {(customer.contacts?.length
                  ? customer.contacts
                  : customer.primaryContact
                    ? [{ id: 'primary', ...customer.primaryContact, isPrimary: true }]
                    : []
                ).map((contact) => (
                  <div key={contact.id} className="rounded-xl border border-slate-200/80 bg-white/90 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{contact.name || 'Primary contact'}</span>
                      {contact.isPrimary && (
                        <span className="rounded-md bg-purple-100 px-2 py-0.5 text-[11px] font-semibold text-[#6d28d9]">
                          Primary
                        </span>
                      )}
                    </div>
                    {contact.jobTitle && <div className="mt-0.5 text-slate-500">{contact.jobTitle}</div>}
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
                      {contact.email && <span>{contact.email}</span>}
                      {contact.phone && <span>{contact.phone}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-600">Notes</div>
              <div className="min-h-[68px] whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-700">
                {customer.notes || 'No notes have been added.'}
              </div>
            </div>
          </div>

          {/* Right Column: Documents & Activity */}
          <div className="space-y-4 md:col-span-6">
            {hasPermission(P.DOCUMENTS.VIEW) && (
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
                <DocumentManager
                  key={documentRevision}
                  documents={linkedDocuments}
                  canUpload={hasPermission(P.CUSTOMERS.EDIT) && hasPermission(P.DOCUMENTS.UPLOAD)}
                  canDownload={hasPermission(P.DOCUMENTS.DOWNLOAD)}
                  canDelete={hasPermission(P.CUSTOMERS.EDIT) && hasPermission(P.DOCUMENTS.ARCHIVE)}
                  linkedEntity={{ type: 'Customer', reference: customer.code }}
                  onUpload={async (file, metadata) => {
                    if (!user) throw new Error('Sign in before uploading documents.');
                    await documentService.upload(documentScope, permissions, user, file, {
                      title: file.name.replace(/\.[^.]+$/, ''),
                      category: metadata.category,
                      expiryDate: metadata.expiryDate || undefined,
                      entityType: 'Customer',
                      entityId: customer.id,
                      entityReference: customer.code,
                      branchId: customer.branchId,
                    });
                    setDocumentRevision((revision) => revision + 1);
                  }}
                  onDownload={(document) => {
                    if (!user) return;
                    const file = documentService.download(documentScope, permissions, user, document.id);
                    const link = window.document.createElement('a');
                    link.href = file.url;
                    link.download = file.name;
                    link.click();
                  }}
                  onDelete={async (document) => {
                    if (!user) throw new Error('Sign in before removing documents.');
                    documentService.archive(documentScope, permissions, user, document.id);
                    setDocumentRevision((revision) => revision + 1);
                  }}
                />
              </div>
            )}

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <History size={15} className="text-[#6d28d9]" />
                <span>Activity &amp; History</span>
              </div>
              <div className="mt-3 space-y-2 text-xs text-slate-600">
                <div className="flex justify-between rounded-xl border border-slate-200/70 bg-white/90 px-3 py-2">
                  <span>Account Created</span>
                  <span className="font-semibold text-slate-900">{formatDate(customer.createdAt)}</span>
                </div>
                <div className="flex justify-between rounded-xl border border-slate-200/70 bg-white/90 px-3 py-2">
                  <span>Last Updated</span>
                  <span className="font-semibold text-slate-900">{formatDateTime(customer.updatedAt)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
