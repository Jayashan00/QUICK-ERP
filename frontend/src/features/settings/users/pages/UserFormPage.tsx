import { useNavigate, useParams } from 'react-router-dom';
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/shared/components/common/Button';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { LoadingSpinner } from '@/shared/components/feedback/LoadingSpinner';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Modal } from '@/shared/components/common/Modal';
import { appToast } from '@/shared/utils/toast';
import { UserForm } from '@/features/settings/users/components/UserForm';
import { useUser } from '@/features/settings/users/hooks/useUser';
import { useUsers } from '@/features/settings/users/hooks/useUsers';
import { useTenant } from '@/core/tenant/tenant-context';
import type { UserFormValues } from '@/features/settings/users/schemas/userSchema';
import type { CreatedUserAccess } from '@/core/auth/userService';

const TENANT_SIGN_IN_URL = 'https://vyroerp.com/login';

export function UserFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const editing = Boolean(id);
  const detail = useUser(id);
  const mutations = useUsers();
  const { currentTenant } = useTenant();
  const [issuedAccess, setIssuedAccess] = useState<CreatedUserAccess | null>(null);
  const [isResending, setIsResending] = useState(false);

  const maxUsers = currentTenant?.entitlements.limits.maxUsers ?? 0;
  const currentUsers = mutations.userCount ?? currentTenant?.entitlements.usage.currentUsers ?? 0;
  const limitReached = !editing && Boolean(currentTenant && currentUsers >= maxUsers);

  if (editing && detail.isLoading) return <div className="flex h-64 items-center justify-center"><LoadingSpinner /></div>;
  if (editing && (detail.error || !detail.user)) return <ErrorState title="Team Member Not Found" message={detail.error ?? 'User not found.'} />;

  const submit = async (values: UserFormValues) => {
    if (limitReached) {
      appToast.error(`Maximum user limit reached (${currentUsers} / ${maxUsers}). Contact Super Admin to increase your limit.`);
      return;
    }
    try {
      if (id) {
        await mutations.updateUser(id, values);
        appToast.success('Team member updated.');
        navigate(`/settings/users/${id}`);
      } else {
        const created = await mutations.createUser({ ...values, isSuperAdmin: false });
        setIssuedAccess(created);
        appToast.success(created.emailedTo
          ? `Team member created. A password setup link was emailed to ${created.emailedTo}.`
          : 'Team member created, but the sign-in email was not sent. See the details below.');
      }
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to save team member.');
    }
  };

  const resendInvitation = async () => {
    if (!issuedAccess) return;
    setIsResending(true);
    try {
      const email = await mutations.resendUserInvitation(issuedAccess.user.id);
      setIssuedAccess({ ...issuedAccess, emailedTo: email });
      appToast.success(`A new password setup link was emailed to ${email}.`);
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to send sign-in email.');
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" leftIcon={<ArrowLeft size={16} />} onClick={() => navigate(id ? `/settings/users/${id}` : '/settings/users')}>
        Back
      </Button>
      <PageHeader
        title={editing ? `Edit Team Member: ${detail.user?.name}` : 'Add Team Member'}
        description="Assign a tenant role and branch access. Administrators receive access to every branch automatically."
      />
      {limitReached && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
          <p className="font-semibold">Company user limit reached ({currentUsers} / {maxUsers})</p>
          <p className="mt-1 text-xs">
            Your company has reached the maximum user limit configured by Quick Solutions Super Admin. You cannot create additional team members.
          </p>
        </div>
      )}
      <UserForm
        initialData={detail.user}
        onSubmit={submit}
        onCancel={() => navigate(id ? `/settings/users/${id}` : '/settings/users')}
        isLoading={mutations.isSaving}
        disabled={limitReached}
      />
      <Modal isOpen={issuedAccess !== null} title="Team member sign-in" onClose={() => { setIssuedAccess(null); navigate('/settings/users'); }}>
        {issuedAccess && (
          <div className="space-y-4">
            <p className={`rounded-lg border px-3 py-2 text-sm ${issuedAccess.emailedTo ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
              {issuedAccess.emailedTo
                ? <>A password setup link was emailed to <strong>{issuedAccess.emailedTo}</strong> (valid 72 hours).</>
                : <>{issuedAccess.emailError ?? 'Email was not sent.'} You can resend the sign-in email below or share the temporary password securely.</>}
            </p>
            <p className="text-sm text-slate-600">The temporary password is shown <strong>only once</strong>. The team member should change it after signing in.</p>
            <dl className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Sign-in page</dt><dd className="break-all font-mono">{TENANT_SIGN_IN_URL}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Email</dt><dd className="break-all font-mono">{issuedAccess.user.email}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Temporary password</dt><dd className="break-all font-mono select-all">{issuedAccess.temporaryPassword}</dd></div>
            </dl>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" isLoading={isResending} onClick={() => void resendInvitation()}>Resend credentials</Button>
              <Button variant="secondary" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`Sign-in: ${TENANT_SIGN_IN_URL}\nEmail: ${issuedAccess.user.email}\nTemporary password: ${issuedAccess.temporaryPassword}`);
                  appToast.success('Sign-in details copied.');
                } catch { appToast.error('Could not copy sign-in details.'); }
              }}>Copy details</Button>
              <Button variant="primary" onClick={() => { setIssuedAccess(null); navigate('/settings/users'); }}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
