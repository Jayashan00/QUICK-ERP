import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Building2,
  Filter,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { platformTenantSchema } from '@/features/platform/schemas/platformSchemas';
import type { PlatformTenantInput } from '@/features/platform/types/platform';
import { platformService } from '@/features/platform/services/platformService';
import { usePlatformFoundation, usePlatformMutation } from '@/features/platform/hooks/usePlatformFoundation';
import { usePermissions } from '@/core/permissions/permission-context';
import { PLATFORM_PERMISSIONS } from '@/core/permissions';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { FormField } from '@/shared/components/forms/FormField';
import { TextInput } from '@/shared/components/forms/TextInput';
import { Select } from '@/shared/components/forms/Select';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { Skeleton } from '@/shared/components/feedback/Skeleton';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { appToast } from '@/shared/utils/toast';
import { getErrorMessage } from '@/shared/utils/errors';
import type { PlatformTenant } from '@/features/platform/types/platform';

const fieldLabels: Record<keyof PlatformTenantInput, string> = {
  name: 'Company Name',
  subdomain: 'Subdomain',
  ownerEmail: 'Owner Email',
  contactName: 'Contact Name',
  country: 'Country',
  adminName: 'Admin Name',
  adminEmail: 'Admin Email',
};

const emptyTenant: PlatformTenantInput = {
  name: '',
  subdomain: '',
  ownerEmail: '',
  contactName: '',
  country: 'Sri Lanka',
  adminName: '',
  adminEmail: '',
};

const BADGE_COLORS = ['bg-[#7c3aed]', 'bg-[#0284c7]', 'bg-[#059669]', 'bg-[#d97706]'];

export function TenantsPage() {
  const navigate = useNavigate();
  const query = usePlatformFoundation();
  const { hasPermission } = usePermissions();
  const canCreate = hasPermission(PLATFORM_PERMISSIONS.SUPER_ADMIN.TENANTS_CREATE);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [creating, setCreating] = useState(false);
  const [tenantToDelete, setTenantToDelete] = useState<PlatformTenant | null>(null);
  const [tenantNeedingSuspension, setTenantNeedingSuspension] = useState<PlatformTenant | null>(null);
  const form = useForm<PlatformTenantInput>({
    resolver: zodResolver(platformTenantSchema),
    defaultValues: emptyTenant,
  });
  const create = usePlatformMutation(platformService.createTenant);
  const deleteMutation = usePlatformMutation((tenantId: string) => platformService.deleteTenant(tenantId));
  const statusMutation = usePlatformMutation(({ id, status }: { id: string; status: 'active' | 'suspended' }) =>
    platformService.setTenantStatus(id, status),
  );

  const rows = useMemo(
    () =>
      (query.data?.tenants ?? []).filter(
        (tenant) =>
          (status === 'all' || tenant.status === status) &&
          `${tenant.name} ${tenant.subdomain} ${tenant.admin.email}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [query.data, search, status],
  );

  if (query.error) {
    return (
      <PageContainer>
        <ErrorState message="Unable to load tenant companies." onRetry={() => void query.refetch()} />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title="Companies & Tenants"
        description="Manage tenant companies, their subscriptions, modules and platform access."
        actions={
          canCreate ? (
            <Button
              className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<Plus size={16} />}
              onClick={() => {
                form.reset(emptyTenant);
                setCreating(true);
              }}
            >
              Create Company
            </Button>
          ) : undefined
        }
      />

      <div className="glass-card overflow-hidden rounded-2xl">
        {/* Search & Filter Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/70 p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              aria-label="Search companies"
              placeholder="Search company, subdomain or admin..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200/90 bg-white/85 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-purple-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <div className="w-44">
              <Select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'active', label: 'Active' },
                  { value: 'pending', label: 'Pending Activation' },
                  { value: 'suspended', label: 'Suspended' },
                  { value: 'expired', label: 'Expired' },
                ]}
              />
            </div>
            <button
              type="button"
              title="Reset filters"
              aria-label="Reset filters"
              onClick={() => {
                setSearch('');
                setStatus('all');
              }}
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/85 text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
            >
              <Filter size={16} />
            </button>
            <button
              type="button"
              title="Refresh companies"
              aria-label="Refresh companies"
              onClick={() => void query.refetch()}
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/85 text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
            >
              <RefreshCw size={16} className={query.isFetching ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Table */}
        {query.isLoading ? (
          <div className="p-6">
            <Skeleton height={180} />
          </div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">No companies found</p>
            <p className="mt-1 text-xs text-slate-500">Create a company or adjust your search filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/70 bg-slate-50/60 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">Company</th>
                  <th className="px-4 py-3.5">Modules</th>
                  <th className="px-4 py-3.5">Users &amp; Team</th>
                  <th className="px-4 py-3.5">Branches</th>
                  <th className="px-4 py-3.5">Plan</th>
                  <th className="px-4 py-3.5">Expires</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60">
                {rows.map((tenant, idx) => {
                  const badgeColor = BADGE_COLORS[idx % BADGE_COLORS.length];
                  const expiryText = tenant.subscription?.expiry
                    ? new Date(`${tenant.subscription.expiry}T00:00:00`).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : '—';

                  return (
                    <tr
                      key={tenant.id}
                      onClick={() => navigate(`/super-admin/tenants/${tenant.id}`)}
                      className="cursor-pointer transition-colors hover:bg-purple-50/40"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-2xs ${badgeColor}`}
                          >
                            {tenant.name.charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900">{tenant.name}</div>
                            <div className="truncate text-xs text-slate-500">{tenant.subdomain}.vyro.cloud</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 font-medium text-slate-700">
                        {tenant.enabledModules.length} modules
                      </td>
                      <td className="px-4 py-4 font-medium text-slate-700">
                        <span className="inline-flex items-center gap-1.5">
                          <Users size={15} className="text-slate-400" aria-hidden="true" />
                          <span>
                            <strong className="text-slate-900">{tenant.usage.currentUsers}</strong> /{' '}
                            {tenant.limits.maxUsers}
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-4 font-medium text-slate-700">
                        <span className="inline-flex items-center gap-1.5">
                          <Building2 size={15} className="text-slate-400" aria-hidden="true" />
                          <span>
                            <strong className="text-slate-900">{tenant.usage.currentBranches}</strong> /{' '}
                            {tenant.limits.maxBranches}
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <span className="inline-flex rounded-lg bg-purple-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-[#6d28d9]">
                          {tenant.subscription?.plan ?? '—'}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-slate-700">{expiryText}</td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            tenant.status === 'active'
                              ? 'bg-emerald-100 text-emerald-700'
                              : tenant.status === 'suspended'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          <span
                            className={`size-1.5 rounded-full ${
                              tenant.status === 'active'
                                ? 'bg-[#00b85c]'
                                : tenant.status === 'suspended'
                                  ? 'bg-rose-500'
                                  : 'bg-amber-500'
                            }`}
                          />
                          <span className="capitalize">{tenant.status}</span>
                        </span>
                      </td>
                      <td className="px-5 py-4" onClick={(event) => event.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          {tenant.status === 'suspended' ? (
                            <button
                              type="button"
                              title="Reactivate company"
                              aria-label={`Reactivate ${tenant.name}`}
                              onClick={async () => {
                                try {
                                  await statusMutation.mutateAsync({ id: tenant.id, status: 'active' });
                                  appToast.success(`"${tenant.name}" has been reactivated.`);
                                } catch (err) {
                                  appToast.error(getErrorMessage(err, 'Unable to reactivate company.'));
                                }
                              }}
                              className="flex size-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-emerald-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50"
                            >
                              <Play size={14} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              title="Suspend company"
                              aria-label={`Suspend ${tenant.name}`}
                              onClick={() => setTenantNeedingSuspension(tenant)}
                              className="flex size-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-slate-600 transition-colors hover:border-amber-300 hover:text-amber-700"
                            >
                              <Pause size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Delete company"
                            aria-label={`Delete ${tenant.name}`}
                            onClick={() =>
                              tenant.status === 'suspended'
                                ? setTenantToDelete(tenant)
                                : setTenantNeedingSuspension(tenant)
                            }
                            className="flex size-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal isOpen={creating} title="Create company" onClose={() => setCreating(false)}>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit(async (values) => {
            const trimmedName = values.name.trim().toLowerCase();
            const isDuplicateName = (query.data?.tenants ?? []).some(
              (t) => t.name.trim().toLowerCase() === trimmedName,
            );
            if (isDuplicateName) {
              form.setError('name', {
                type: 'validate',
                message: 'A company with this name already exists.',
              });
              appToast.error('A company with this name already exists.');
              return;
            }

            const trimmedSubdomain = values.subdomain.trim().toLowerCase();
            const isDuplicateSubdomain = (query.data?.tenants ?? []).some(
              (t) => t.subdomain.trim().toLowerCase() === trimmedSubdomain,
            );
            if (isDuplicateSubdomain) {
              form.setError('subdomain', {
                type: 'validate',
                message: 'Subdomain is already in use.',
              });
              appToast.error('Subdomain is already in use.');
              return;
            }

            try {
              const tenant = await create.mutateAsync(values);
              appToast.success('Company created in pending status. Please configure subscription and generate invoice.');
              setCreating(false);
              navigate(`/super-admin/tenants/${tenant.id}`);
            } catch (error) {
              const message = getErrorMessage(error, 'Unable to create company.');
              if (
                message.toLowerCase().includes('company') ||
                message.toLowerCase().includes('name already exists') ||
                message.toLowerCase().includes('name is already in use')
              ) {
                form.setError('name', { type: 'validate', message });
              } else if (message.toLowerCase().includes('subdomain')) {
                form.setError('subdomain', { type: 'validate', message });
              }
              appToast.error(message);
            }
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {(['name', 'subdomain', 'ownerEmail', 'contactName', 'country', 'adminName', 'adminEmail'] as const).map(
              (name) => (
                <FormField
                  key={name}
                  label={fieldLabels[name] || name}
                  error={form.formState.errors[name]?.message}
                >
                  <TextInput {...form.register(name)} />
                </FormField>
              ),
            )}
          </div>
          <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 border border-amber-200">
            The company is created in <strong>PENDING</strong> status with ERP access blocked. You can configure modules, pricing, generate the invoice, record payment, and activate access.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={create.isPending}>
              Create Company
            </Button>
          </div>
        </form>
      </Modal>

      {/* Prompt to suspend before deletion */}
      <ConfirmDialog
        isOpen={Boolean(tenantNeedingSuspension)}
        title="Company Must Be Suspended"
        message={`"${tenantNeedingSuspension?.name}" is currently ${tenantNeedingSuspension?.status.toUpperCase()}. A company must be suspended before it can be deleted. Would you like to suspend this company now?`}
        confirmLabel="Suspend Company"
        cancelLabel="Cancel"
        variant="warning"
        isLoading={statusMutation.isPending}
        onConfirm={async () => {
          if (!tenantNeedingSuspension) return;
          try {
            await statusMutation.mutateAsync({ id: tenantNeedingSuspension.id, status: 'suspended' });
            appToast.success(`"${tenantNeedingSuspension.name}" has been suspended. You may now delete the company.`);
            const suspendedTenant = { ...tenantNeedingSuspension, status: 'suspended' as const };
            setTenantNeedingSuspension(null);
            setTenantToDelete(suspendedTenant);
          } catch (error) {
            appToast.error(getErrorMessage(error, 'Unable to suspend company.'));
          }
        }}
        onCancel={() => setTenantNeedingSuspension(null)}
      />

      {/* Confirm Permanent Deletion */}
      <ConfirmDialog
        isOpen={Boolean(tenantToDelete)}
        title={`Delete "${tenantToDelete?.name}"?`}
        message={`Are you sure you want to permanently delete "${tenantToDelete?.name}" (${tenantToDelete?.subdomain}.vyro.cloud)? All tenant data, configurations, and user accounts will be permanently removed. This action cannot be undone.`}
        confirmLabel="Delete Company"
        cancelLabel="Cancel"
        variant="danger"
        isLoading={deleteMutation.isPending}
        onConfirm={async () => {
          if (!tenantToDelete) return;
          try {
            await deleteMutation.mutateAsync(tenantToDelete.id);
            appToast.success(`Company "${tenantToDelete.name}" was permanently deleted.`);
            setTenantToDelete(null);
          } catch (error) {
            appToast.error(getErrorMessage(error, 'Unable to delete company.'));
          }
        }}
        onCancel={() => setTenantToDelete(null)}
      />
    </PageContainer>
  );
}
