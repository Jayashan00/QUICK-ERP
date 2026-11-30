import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, Pencil, Plus, RefreshCw, Search, Shield, ShieldAlert, Trash2 } from 'lucide-react';
import { platformUserSchema } from '@/features/platform/schemas/platformSchemas';
import type { PlatformRole, PlatformUserInput, PlatformUserRecord } from '@/features/platform/types/platform';
import { platformService } from '@/features/platform/services/platformService';
import { usePlatformFoundation, usePlatformMutation } from '@/features/platform/hooks/usePlatformFoundation';
import { PLATFORM_PERMISSIONS } from '@/core/permissions';
import { usePermissions } from '@/core/permissions/permission-context';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { FormField } from '@/shared/components/forms/FormField';
import { TextInput } from '@/shared/components/forms/TextInput';
import { Select } from '@/shared/components/forms/Select';
import { Skeleton } from '@/shared/components/feedback/Skeleton';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { appToast } from '@/shared/utils/toast';

const PLATFORM_ROLES: { value: PlatformRole; label: string; description: string }[] = [
  {
    value: 'Platform Administrator',
    label: 'Platform Administrator',
    description: 'Full access to the entire Quick ERP platform console (tenants, subscriptions, users, settings, and logs).',
  },
  {
    value: 'Support',
    label: 'Support',
    description: 'Access restricted strictly to viewing, responding to, and managing support tickets.',
  },
];

type UserFormData = {
  name: string;
  email: string;
  role: PlatformRole;
  status: 'active' | 'inactive';
};

const defaultValues: UserFormData = {
  name: '',
  email: '',
  role: 'Support',
  status: 'active',
};

const BADGE_COLORS = ['bg-[#7c3aed]', 'bg-[#0284c7]', 'bg-[#059669]', 'bg-[#d97706]'];
const PLATFORM_SIGN_IN_URL = 'https://vyroerp.com/login';

export function PlatformUsersPage() {
  const query = usePlatformFoundation();
  const { hasPermission } = usePermissions();
  const canManage =
    hasPermission(PLATFORM_PERMISSIONS.SUPER_ADMIN.USERS_CONFIGURE) ||
    hasPermission(PLATFORM_PERMISSIONS.SUPER_ADMIN.USERS_EDIT);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [editing, setEditing] = useState<PlatformUserRecord | null | undefined>();
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<PlatformUserRecord | null>(null);
  const [issuedCredentials, setIssuedCredentials] = useState<{
    email: string;
    temporaryPassword: string;
    invitationSent: boolean;
    status: PlatformUserRecord['status'];
  } | null>(null);

  const form = useForm<UserFormData>({
    resolver: zodResolver(platformUserSchema),
    defaultValues,
  });

  const saveMutation = usePlatformMutation((input: PlatformUserInput) =>
    platformService.saveUser(input, editing?.id),
  );
  const deleteMutation = usePlatformMutation((userId: string) => platformService.deleteUser(userId));
  const resendMutation = usePlatformMutation((userId: string) => platformService.resendUserInvitation(userId));

  const isSeedAdmin = Boolean(editing?.isSeed || editing?.id === 'platform-user-001');

  const openModal = (user?: PlatformUserRecord) => {
    setEditing(user ?? null);
    if (user) {
      form.reset({
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      });
    } else {
      form.reset(defaultValues);
    }
  };

  const selectedRole = form.watch('role');

  const rows = useMemo(
    () =>
      (query.data?.users ?? []).filter(
        (user) =>
          (roleFilter === 'all' || user.role === roleFilter) &&
          `${user.name} ${user.email} ${user.role}`.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    [query.data?.users, roleFilter, search],
  );

  return (
    <PageContainer>
      <PageHeader
        title="Platform Users & RBAC"
        description="Quick Solutions staff identities, strictly segregated from tenant users and companies."
        actions={
          canManage ? (
            <Button
              className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<Plus size={15} />}
              onClick={() => openModal()}
            >
              Create Platform User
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
              aria-label="Search platform staff"
              placeholder="Search staff name or email..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200/90 bg-white/85 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-purple-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <div className="w-48">
              <Select
                value={roleFilter}
                onChange={(event) => setRoleFilter(event.target.value)}
                options={[
                  { value: 'all', label: 'All roles' },
                  { value: 'Platform Administrator', label: 'Platform Administrator' },
                  { value: 'Support', label: 'Support' },
                ]}
              />
            </div>
            <button
              type="button"
              title="Refresh platform users"
              aria-label="Refresh platform users"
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
            <Skeleton height={160} />
          </div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">No platform staff found</p>
            <p className="mt-1 text-xs text-slate-500">Create a platform user or adjust your search filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/70 bg-slate-50/60 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">Platform Staff</th>
                  <th className="px-4 py-3.5">Platform Role</th>
                  <th className="px-4 py-3.5">Permission Scope</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Last Active</th>
                  {canManage && <th className="px-5 py-3.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60">
                {rows.map((r, idx) => {
                  const badgeColor = BADGE_COLORS[idx % BADGE_COLORS.length];
                  const isSeed = Boolean(r.isSeed || r.id === 'platform-user-001');

                  return (
                    <tr key={r.id} className="transition-colors hover:bg-purple-50/40">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-2xs ${badgeColor}`}
                          >
                            {r.name.charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-semibold text-slate-900">{r.name}</span>
                              {isSeed && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                                  <Shield size={11} />
                                  Seed
                                </span>
                              )}
                            </div>
                            <div className="truncate text-xs text-slate-500">{r.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-xs font-semibold ${
                            r.role === 'Platform Administrator'
                              ? 'bg-purple-100 text-[#6d28d9]'
                              : 'bg-sky-100 text-sky-700'
                          }`}
                        >
                          {r.role}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-xs font-medium">
                        {r.role === 'Platform Administrator' ? (
                          <span className="text-emerald-700">Full platform access (*)</span>
                        ) : (
                          <span className="text-slate-600">Support tickets only</span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            r.status === 'active'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <span
                            className={`size-1.5 rounded-full ${
                              r.status === 'active' ? 'bg-[#00b85c]' : 'bg-slate-400'
                            }`}
                          />
                          <span className="capitalize">{r.status}</span>
                        </span>
                      </td>
                      <td className="px-4 py-4 text-xs font-medium text-slate-700">
                        {r.lastActiveAt ? new Date(r.lastActiveAt).toLocaleString() : 'Never'}
                      </td>
                      {canManage && (
                        <td className="px-5 py-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              title="Edit platform access"
                              aria-label={`Edit ${r.name}`}
                              onClick={() => openModal(r)}
                              className="flex size-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-slate-600 transition-colors hover:border-purple-300 hover:text-[#6d28d9]"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              title="Send password setup email"
                              aria-label={`Send password setup email to ${r.name}`}
                              onClick={async () => {
                                try {
                                  await resendMutation.mutateAsync(r.id);
                                  appToast.success(`Password setup email sent to ${r.email}.`);
                                } catch (error) {
                                  appToast.error(
                                    error instanceof Error ? error.message : 'Unable to send the password setup email.',
                                  );
                                }
                              }}
                              className="flex size-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-slate-600 transition-colors hover:border-purple-300 hover:text-[#6d28d9]"
                            >
                              <Mail size={14} />
                            </button>
                            {!isSeed && (
                              <button
                                type="button"
                                title="Delete user"
                                aria-label={`Delete ${r.name}`}
                                onClick={() => setDeleteConfirmUser(r)}
                                className="flex size-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        isOpen={editing !== undefined}
        title={editing ? 'Edit platform user' : 'Create platform user'}
        onClose={() => setEditing(undefined)}
      >
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit(async (values) => {
            try {
              if (isSeedAdmin && values.status === 'inactive') {
                appToast.error('The seed administrator account cannot be deactivated.');
                return;
              }
              const saved = await saveMutation.mutateAsync({
                ...values,
                role: isSeedAdmin ? 'Platform Administrator' : values.role,
                status: isSeedAdmin ? 'active' : values.status,
              });
              setEditing(undefined);
              if (!editing && saved.temporaryPassword) {
                setIssuedCredentials({
                  email: saved.email,
                  temporaryPassword: saved.temporaryPassword,
                  invitationSent: Boolean(saved.invitationSent),
                  status: saved.status,
                });
                appToast.success('Platform user created. Save the sign-in details shown once.');
              } else if (!editing && saved.invitationSent) appToast.success(`Platform user created. Password setup email sent to ${saved.email}.`);
              else if (!editing && values.status === 'active') appToast.success('Platform user created, but the password setup email was not sent. Use the row action to resend it.');
              else appToast.success('Platform user saved.');
            } catch (error) {
              appToast.error(error instanceof Error ? error.message : 'Unable to save user.');
            }
          })}
        >
          {isSeedAdmin && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>Primary Seed Administrator:</strong> This core platform account is protected and cannot be deactivated or deleted.
              </div>
            </div>
          )}

          <FormField label="Name" error={form.formState.errors.name?.message}>
            <TextInput {...form.register('name')} />
          </FormField>

          <FormField label="Email" error={form.formState.errors.email?.message}>
            <TextInput type="email" {...form.register('email')} />
          </FormField>

          <FormField label="Platform role" error={form.formState.errors.role?.message}>
            <Select
              {...form.register('role')}
              disabled={isSeedAdmin}
              options={PLATFORM_ROLES.map((role) => ({
                value: role.value,
                label: role.label,
              }))}
            />
          </FormField>

          {/* Role access explanation banner */}
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Access Scope: </span>
            {selectedRole === 'Platform Administrator' ? (
              <span>Full administrator access across all platform screens, tenants, subscriptions, settings, and logs.</span>
            ) : (
              <span>Restricted strictly to viewing, responding to, and managing support tickets. No access to tenant management or platform settings.</span>
            )}
          </div>

          <FormField label="Status" error={form.formState.errors.status?.message}>
            <Select
              {...form.register('status')}
              disabled={isSeedAdmin}
              options={
                isSeedAdmin
                  ? [{ value: 'active', label: 'Active (Protected)' }]
                  : [
                      { value: 'active', label: 'Active' },
                      { value: 'inactive', label: 'Inactive' },
                    ]
              }
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(undefined)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Save Changes' : 'Create User'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={issuedCredentials !== null} title="Platform user sign-in" onClose={() => setIssuedCredentials(null)}>
        {issuedCredentials && (
          <div className="space-y-4">
            {issuedCredentials.invitationSent && (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                A password setup link was emailed to <strong>{issuedCredentials.email}</strong>. The details below can be used if the email does not arrive.
              </p>
            )}
            {issuedCredentials.status === 'inactive' && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                This account is inactive. Activate it before the user signs in.
              </p>
            )}
            <p className="text-sm text-slate-600">
              Give these details to the platform user. The temporary password is shown <strong>only once</strong>; ask the user to change it after signing in.
            </p>
            <dl className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Sign-in page</dt><dd className="break-all font-mono">{PLATFORM_SIGN_IN_URL}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Email</dt><dd className="break-all font-mono">{issuedCredentials.email}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Temporary password</dt><dd className="break-all font-mono select-all">{issuedCredentials.temporaryPassword}</dd></div>
            </dl>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`Sign-in: ${PLATFORM_SIGN_IN_URL}\nEmail: ${issuedCredentials.email}\nTemporary password: ${issuedCredentials.temporaryPassword}`);
                  appToast.success('Sign-in details copied.');
                } catch {
                  appToast.error('Could not copy sign-in details.');
                }
              }}>Copy details</Button>
              <Button variant="primary" onClick={() => setIssuedCredentials(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteConfirmUser)}
        title="Delete platform user?"
        message={`Are you sure you want to delete ${deleteConfirmUser?.name} (${deleteConfirmUser?.email})? This action cannot be undone.`}
        variant="danger"
        confirmLabel="Delete User"
        onCancel={() => setDeleteConfirmUser(null)}
        onConfirm={async () => {
          if (!deleteConfirmUser) return;
          try {
            await deleteMutation.mutateAsync(deleteConfirmUser.id);
            setDeleteConfirmUser(null);
            appToast.success('Platform user deleted.');
          } catch (error) {
            appToast.error(error instanceof Error ? error.message : 'Unable to delete user.');
          }
        }}
      />
    </PageContainer>
  );
}
