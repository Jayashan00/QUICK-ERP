import { useEffect } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { useAppForm } from '@/shared/hooks';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { Button } from '@/shared/components/common/Button';
import { Card } from '@/shared/components/common/Card';
import { FormField } from '@/shared/components/forms/FormField';
import { FormSection } from '@/shared/components/forms/FormSection';
import { MultiSelect } from '@/shared/components/forms/MultiSelect';
import { Select } from '@/shared/components/forms/Select';
import { TextInput } from '@/shared/components/forms/TextInput';
import type { User } from '@/core/auth/types/user';
import { useBranchOptions } from '@/features/settings/branches/hooks/useBranchOptions';
import { useRoleOptions } from '@/features/settings/roles/hooks/useRoleOptions';
import { useDepartmentOptions } from '@/features/settings/organization/hooks/useDepartmentOptions';
import { useDesignationOptions } from '@/features/settings/organization/hooks/useDesignationOptions';
import { userSchema, type UserFormValues } from '@/features/settings/users/schemas/userSchema';

export function UserForm({ initialData, onSubmit, onCancel, isLoading, disabled }: { initialData?: User | null; onSubmit: (values: UserFormValues) => Promise<void>; onCancel: () => void; isLoading?: boolean; disabled?: boolean }) {
  const { roles, isLoading: rolesLoading } = useRoleOptions();
  const { branches, isLoading: branchesLoading } = useBranchOptions();
  const { departments, isLoading: departmentsLoading } = useDepartmentOptions(true);
  const { designations, isLoading: designationsLoading } = useDesignationOptions(undefined, true);
  const { register, control, handleSubmit, setValue, formState: { errors, isSubmitting } } = useAppForm<UserFormValues>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      name: initialData?.name ?? '', email: initialData?.email ?? '', phone: initialData?.phone ?? '',
      roleId: initialData?.roleId ?? '', roleName: initialData?.roleName ?? '',
      departmentId: initialData?.departmentId ?? '', designationId: initialData?.designationId ?? '',
      branchIds: initialData?.branchIds ?? [], defaultBranchId: initialData?.defaultBranchId ?? '',
      status: initialData?.status ?? 'active',
    },
  });
  const branchIds = useWatch({ control, name: 'branchIds' }) ?? [];
  const roleId = useWatch({ control, name: 'roleId' });
  const defaultBranchId = useWatch({ control, name: 'defaultBranchId' });
  const departmentId = useWatch({ control, name: 'departmentId' });
  const busy = Boolean(isLoading || isSubmitting);
  const departmentOptions = departments.filter((row) => row.status === 'active' || row.id === initialData?.departmentId);
  const designationOptions = designations.filter((row) => row.departmentId === departmentId && (row.status === 'active' || row.id === initialData?.designationId));

  useEffect(() => {
    if (roleId !== 'role-001' || branchesLoading) return;
    const allBranchIds = branches.map((branch) => branch.id);
    if (branchIds.length !== allBranchIds.length || allBranchIds.some((id) => !branchIds.includes(id))) {
      setValue('branchIds', allBranchIds, { shouldValidate: true });
    }
    if (!allBranchIds.includes(defaultBranchId ?? '')) setValue('defaultBranchId', allBranchIds[0] ?? '', { shouldValidate: true });
  }, [roleId, branches, branchesLoading, branchIds, defaultBranchId, setValue]);

  return <Card className="p-6"><form className="space-y-6" onSubmit={handleSubmit(onSubmit)} noValidate>
    <FormSection title="Team Member" description="Identity, access role, and allowed branches.">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Name" required error={errors.name?.message}><TextInput error={Boolean(errors.name)} {...register('name')} /></FormField>
        <FormField label="Email" required error={errors.email?.message}><TextInput type="email" error={Boolean(errors.email)} {...register('email')} /></FormField>
        <FormField label="Phone" required error={errors.phone?.message}><TextInput error={Boolean(errors.phone)} {...register('phone')} /></FormField>
        <FormField label="Role" required error={errors.roleId?.message}><Controller name="roleId" control={control} render={({ field }) => <Select value={field.value} placeholder="Select role" options={roles.map((role) => ({ value: role.id, label: `${role.name}${role.isSystem ? ' (Default)' : role.permissions.length === 0 ? ' (No permissions)' : ''}` }))} disabled={rolesLoading} error={Boolean(errors.roleId)} onChange={(event) => { field.onChange(event); setValue('roleName', roles.find((role) => role.id === event.target.value)?.name ?? ''); }} />} /></FormField>
        <FormField label="Department" error={errors.departmentId?.message}><Controller name="departmentId" control={control} render={({ field }) => <Select value={field.value} options={[{ value: '', label: 'Not assigned' }, ...departmentOptions.map((row) => ({ value: row.id, label: row.name }))]} disabled={departmentsLoading} error={Boolean(errors.departmentId)} onChange={(event) => { field.onChange(event); setValue('designationId', ''); }} />} /></FormField>
        <FormField label="Designation" error={errors.designationId?.message}><Controller name="designationId" control={control} render={({ field }) => <Select value={field.value} options={[{ value: '', label: 'Not assigned' }, ...designationOptions.map((row) => ({ value: row.id, label: row.name }))]} disabled={!departmentId || designationsLoading} error={Boolean(errors.designationId)} onChange={field.onChange} />} /></FormField>
        <FormField className="sm:col-span-2" label="Allowed Branches" required error={errors.branchIds?.message}>{roleId === 'role-001'
          ? <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">Administrators automatically have access to every company branch, including new branches.</p>
          : <Controller name="branchIds" control={control} render={({ field }) => <MultiSelect value={field.value} onChange={(values) => { const next = values.map(String); field.onChange(next); if (!next.includes(defaultBranchId ?? '')) setValue('defaultBranchId', next[0] ?? ''); }} options={branches.map((branch) => ({ value: branch.id, label: `${branch.name} (${branch.code})` }))} disabled={branchesLoading} error={Boolean(errors.branchIds)} />} />}</FormField>
        <FormField label="Default Branch" required error={errors.defaultBranchId?.message}><Select options={branches.filter((branch) => branchIds.includes(branch.id)).map((branch) => ({ value: branch.id, label: branch.name }))} error={Boolean(errors.defaultBranchId)} {...register('defaultBranchId')} /></FormField>
        <FormField label="Status" required error={errors.status?.message}><Select options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'suspended', label: 'Suspended' }, { value: 'invited', label: 'Invited' }]} {...register('status')} /></FormField>
      </div>
    </FormSection>
    <div className="flex justify-end gap-2 border-t border-slate-200 pt-5"><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit" leftIcon={<Save size={16} />} isLoading={busy} disabled={disabled || busy}>Save Team Member</Button></div>
  </form></Card>;
}
