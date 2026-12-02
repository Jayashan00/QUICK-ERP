import type { User } from '@/core/auth/types/user';
import { mockUsers } from '@/core/auth/mocks/users';
import { registerList } from '@/core/persistence/stateRegistry';
import { tenantEntitlementService } from '@/core/tenant/tenantEntitlements';
import { roleService } from '@/core/permissions/roleService';
import { branchService } from '@/core/branch/branchService';
import { departmentService } from '@/features/settings/organization/services/departmentService';
import { designationService } from '@/features/settings/organization/services/designationService';
import { toUniqueUrlSlug } from '@/shared/utils/slug';
import { apiClient } from '@/core/api';
import { isBackendEnabled } from '@/core/persistence/backendSession';
import { persistenceBridge } from '@/core/persistence/persistenceBridge';
import { registerMockTenantUser, unregisterMockTenantUser } from '@/core/auth/mocks/auth';

const departmentMap: Record<string, { id: string; name: string }> = {
  Administration: { id: 'dept-003', name: 'Administration & Operations' },
  Sales: { id: 'dept-002', name: 'Sales & Business Development' },
  Finance: { id: 'dept-004', name: 'Finance & Accounting' },
  'Human Resources': { id: 'dept-005', name: 'Human Resources' },
  Operations: { id: 'dept-003', name: 'Administration & Operations' },
};
const designationMap: Record<string, string> = {
  'System Administrator': 'des-001',
  'Sales Manager': 'des-002',
  'Sales Executive': 'des-003',
  'Senior Accountant': 'des-004',
};

let usersStore: User[] = mockUsers.map((user) => {
  const department = user.department ? departmentMap[user.department] : undefined;
  return {
    ...user,
    branchIds: [...user.branchIds],
    allowedBranchIds: [...(user.allowedBranchIds ?? user.branchIds)],
    departmentId: user.departmentId ?? department?.id,
    department: department?.name ?? user.department,
    designationId: user.designationId ?? (user.jobTitle ? designationMap[user.jobTitle] : undefined),
    designation: user.designation ?? user.jobTitle,
  };
});

function countBillableUsers(tenantId: string, rows: readonly User[]): number {
  const entitlements = tenantEntitlementService.get(tenantId);
  const includeAdmin = entitlements?.limits.includeAdminInUserLimit ?? false;
  const adminEmail = entitlements?.admin.email?.toLowerCase();

  return rows.filter((user) => {
    if (user.tenantId !== tenantId || user.isSuperAdmin || user.status === 'inactive') return false;
    if (includeAdmin) return true;
    const isTargetAdmin = Boolean(adminEmail && user.email.toLowerCase() === adminEmail);
    return !isTargetAdmin;
  }).length;
}

function synchronizeUserUsage(rows: readonly User[]) {
  const tenantIds = new Set(rows.filter((user) => !user.isSuperAdmin).map((user) => user.tenantId));
  for (const tenantId of tenantIds) {
    const currentUsers = countBillableUsers(tenantId, rows);
    tenantEntitlementService.updateUsage(tenantId, { currentUsers });
  }
}

synchronizeUserUsage(usersStore);

export interface GetUsersParams {
  search?: string;
  status?: string;
  roleId?: string;
  branchId?: string;
  departmentId?: string;
  page?: number;
  pageSize?: number;
}

export interface PaginatedUsersResult {
  data: User[];
  total: number;
  page: number;
  pageSize: number;
}

export type CreateUserInput = Omit<User, 'id' | 'createdAt' | 'updatedAt' | 'tenantId' | 'firstName' | 'lastName' | 'slug' | 'allowedBranchIds'>;
export interface CreatedUserAccess { user: User; temporaryPassword: string; emailedTo?: string; emailError?: string }

function temporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

const cloneUser = (user: User): User => ({ ...user, branchIds: [...user.branchIds], allowedBranchIds: [...user.allowedBranchIds] });

async function withEffectiveBranches(tenantId: string, users: User[]): Promise<User[]> {
  if (!users.some((user) => user.roleId === 'role-001')) return users.map(cloneUser);
  const branchIds = (await branchService.getAllBranches(tenantId)).map((branch) => branch.id);
  return users.map((user) => user.roleId === 'role-001'
    ? { ...cloneUser(user), branchIds: [...branchIds], allowedBranchIds: [...branchIds] }
    : cloneUser(user));
}

function splitName(name: string): { firstName: string; lastName: string } {
  const [firstName = '', ...remaining] = name.trim().split(/\s+/);
  return { firstName, lastName: remaining.join(' ') };
}

function normalizeUsers(rows: User[]): User[] {
  const reservedByTenant = new Map<string, Set<string>>();
  return rows.map((user) => {
    const reserved = reservedByTenant.get(user.tenantId) ?? new Set<string>();
    const slug = user.slug && !reserved.has(user.slug) ? user.slug : toUniqueUrlSlug(user.name, reserved);
    reserved.add(slug);
    reservedByTenant.set(user.tenantId, reserved);
    const name = splitName(user.name);
    const branchIds = user.allowedBranchIds?.length ? user.allowedBranchIds : user.branchIds;
    return { ...user, firstName: user.firstName || name.firstName, lastName: user.lastName ?? name.lastName, slug, branchIds: [...branchIds], allowedBranchIds: [...branchIds] };
  });
}

async function validateAccessAssignment(tenantId: string, roleId: string, branchIds: string[], defaultBranchId: string) {
  const [role, assignableRoles, tenantBranches] = await Promise.all([
    roleService.getRoleById(tenantId, roleId),
    roleService.getAssignableRoles(tenantId),
    branchService.getAllBranches(tenantId),
  ]);
  if (!role || !assignableRoles.some((candidate) => candidate.id === role.id)) {
    throw new Error('Select an active role whose permissions belong to modules enabled for this company.');
  }
  const tenantBranchIds = new Set(tenantBranches.map((branch) => branch.id));
  if (branchIds.length === 0 || branchIds.some((branchId) => !tenantBranchIds.has(branchId))) {
    throw new Error('Users can only be assigned to branches belonging to this company.');
  }
  if (!branchIds.includes(defaultBranchId)) throw new Error('The default branch must be one of the user’s permitted branches.');
  return role;
}

async function resolveOrganizationAssignment(tenantId: string, departmentId?: string, designationId?: string) {
  if (!departmentId && !designationId) return { departmentId: undefined, department: undefined, designationId: undefined, designation: undefined };
  if (!departmentId || !designationId) throw new Error('Select both a department and its designation.');
  const [department, designation] = await Promise.all([
    departmentService.getDepartmentById(tenantId, departmentId),
    designationService.getDesignationById(tenantId, designationId),
  ]);
  if (!department || !designation || designation.departmentId !== department.id) {
    throw new Error('Choose a valid department and its designation for this company.');
  }
  return { departmentId: department.id, department: department.name, designationId: designation.id, designation: designation.name };
}

export const userService = {
  async getUserCount(tenantId: string): Promise<number> {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return countBillableUsers(tenantId, usersStore);
  },

  async getUsers(tenantId: string, params: GetUsersParams = {}): Promise<PaginatedUsersResult> {
    await new Promise((resolve) => setTimeout(resolve, 200));
    let filtered = usersStore.filter((user) => user.tenantId === tenantId && !user.isSuperAdmin);
    if (params.search) {
      const query = params.search.toLowerCase();
      filtered = filtered.filter((user) =>
        [user.name, user.email, user.phone, user.roleName, user.department, user.designation]
          .some((value) => value?.toLowerCase().includes(query)),
      );
    }
    if (params.status && params.status !== 'all') filtered = filtered.filter((user) => user.status === params.status);
    if (params.roleId && params.roleId !== 'all') filtered = filtered.filter((user) => user.roleId === params.roleId);
    if (params.branchId && params.branchId !== 'all') {
      const tenantBranchIds = new Set((await branchService.getAllBranches(tenantId)).map((branch) => branch.id));
      filtered = tenantBranchIds.has(params.branchId)
        ? filtered.filter((user) => user.roleId === 'role-001' || user.branchIds.includes(params.branchId!))
        : [];
    }
    if (params.departmentId && params.departmentId !== 'all') filtered = filtered.filter((user) => user.departmentId === params.departmentId);
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 10;
    const total = filtered.length;
    return { data: await withEffectiveBranches(tenantId, filtered.slice((page - 1) * pageSize, page * pageSize)), total, page, pageSize };
  },

  async getUserById(tenantId: string, id: string): Promise<User | null> {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const user = usersStore.find((item) => item.tenantId === tenantId && item.id === id && !item.isSuperAdmin);
    return user ? (await withEffectiveBranches(tenantId, [user]))[0] : null;
  },

  async getUserOptions(tenantId: string) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    return (await withEffectiveBranches(tenantId, usersStore.filter((user) => user.tenantId === tenantId && !user.isSuperAdmin)))
      .map((user) => ({ id: user.id, name: user.name, roleId: user.roleId, roleName: user.roleName, jobTitle: user.jobTitle, departmentId: user.departmentId, departmentName: user.department, branchIds: [...user.branchIds], isActive: user.status === 'active' }));
  },

  async createUser(tenantId: string, data: CreateUserInput): Promise<User> {
    const user = await this.prepareNewUser(tenantId, data);
    usersStore = [user, ...usersStore];
    synchronizeUserUsage(usersStore);
    return cloneUser(user);
  },

  async prepareNewUser(tenantId: string, data: CreateUserInput): Promise<User> {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const branchIds = data.roleId === 'role-001' ? (await branchService.getAllBranches(tenantId)).map((branch) => branch.id) : data.branchIds;
    const role = await validateAccessAssignment(tenantId, data.roleId, branchIds, data.defaultBranchId);
    const assignment = await resolveOrganizationAssignment(tenantId, data.departmentId, data.designationId);
    const entitlements = tenantEntitlementService.get(tenantId);
    const currentUsers = usersStore.filter((user) => user.tenantId === tenantId && !user.isSuperAdmin).length;

    if (entitlements && currentUsers >= entitlements.limits.maxUsers) {
      throw new Error(`User limit reached (${currentUsers} / ${entitlements.limits.maxUsers}). Contact Quick Solutions Super Admin to increase your user limit.`);
    }
    if (usersStore.some((user) => user.tenantId === tenantId && user.email.toLowerCase() === data.email.toLowerCase())) {
      throw new Error('A user with this email already exists.');
    }
    const now = new Date().toISOString();
    const name = splitName(data.name);
    const slug = toUniqueUrlSlug(data.name, usersStore.filter((candidate) => candidate.tenantId === tenantId).map((candidate) => candidate.slug));
    const user: User = { ...data, ...assignment, ...name, slug, roleName: role.name, id: `usr-${crypto.randomUUID().slice(0, 8)}`, tenantId, branchIds: [...branchIds], allowedBranchIds: [...branchIds], createdAt: now, updatedAt: now };
    return user;
  },

  async createUserWithAccess(tenantId: string, data: CreateUserInput): Promise<CreatedUserAccess> {
    const user = await this.prepareNewUser(tenantId, data);
    if (isBackendEnabled()) {
      const { data: issued } = await apiClient.post<{ user: User; temporaryPassword: string; emailedTo?: string; emailError?: string; version: number }>(
        '/users/onboard', user,
      );
      usersStore = [issued.user, ...usersStore.filter((item) => item.id !== issued.user.id)];
      synchronizeUserUsage(usersStore);
      persistenceBridge.acceptServerCreatedRecord('core.users', issued.user.id, issued.user, issued.version);
      return { user: cloneUser(issued.user), temporaryPassword: issued.temporaryPassword, emailedTo: issued.emailedTo, emailError: issued.emailError };
    }
    const password = temporaryPassword();
    usersStore = [user, ...usersStore];
    registerMockTenantUser(user, password);
    synchronizeUserUsage(usersStore);
    return { user: cloneUser(user), temporaryPassword: password, emailError: 'Email delivery is unavailable in mock mode.' };
  },

  async updateUser(tenantId: string, id: string, data: Partial<User>): Promise<User> {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const index = usersStore.findIndex((user) => user.tenantId === tenantId && user.id === id && !user.isSuperAdmin);
    if (index < 0) throw new Error('User not found.');
    if (data.email && usersStore.some((user) => user.tenantId === tenantId && user.id !== id && user.email.toLowerCase() === data.email!.toLowerCase())) {
      throw new Error('A user with this email already exists.');
    }
    const existing = usersStore[index];
    if (existing.status === 'inactive' && data.status === 'active') {
      const entitlements = tenantEntitlementService.get(tenantId);
      const countedUsers = countBillableUsers(tenantId, usersStore);
      if (entitlements && countedUsers >= entitlements.limits.maxUsers) {
        throw new Error(`User limit reached (${countedUsers} / ${entitlements.limits.maxUsers}). Contact Quick Solutions Super Admin to increase your user limit.`);
      }
    }
    const name = data.name ? splitName(data.name) : { firstName: existing.firstName, lastName: existing.lastName };
    const branchIds = (data.roleId ?? existing.roleId) === 'role-001'
      ? (await branchService.getAllBranches(tenantId)).map((branch) => branch.id)
      : data.branchIds ? [...data.branchIds] : existing.branchIds;
    const candidate: User = { ...existing, ...data, ...name, slug: existing.slug, tenantId, branchIds, allowedBranchIds: [...branchIds], updatedAt: new Date().toISOString() };
    const role = await validateAccessAssignment(tenantId, candidate.roleId, candidate.branchIds, candidate.defaultBranchId);
    const assignment = data.departmentId !== undefined || data.designationId !== undefined
      ? await resolveOrganizationAssignment(tenantId, candidate.departmentId, candidate.designationId)
      : { departmentId: existing.departmentId, department: existing.department, designationId: existing.designationId, designation: existing.designation };
    const updated: User = { ...candidate, ...assignment, roleName: role.name };
    usersStore[index] = updated;
    synchronizeUserUsage(usersStore);
    return cloneUser(updated);
  },

  async deleteUser(tenantId: string, id: string): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 220));
    const user = usersStore.find((item) => item.tenantId === tenantId && item.id === id && !item.isSuperAdmin);
    if (!user) throw new Error('User not found.');
    if (isBackendEnabled()) {
      const { data } = await apiClient.delete<{ version: number }>(`/users/${encodeURIComponent(id)}`);
      persistenceBridge.acceptServerDeletedRecord('core.users', id, data.version);
    } else {
      unregisterMockTenantUser(id);
    }
    usersStore = usersStore.filter((item) => !(item.tenantId === tenantId && item.id === id));
    synchronizeUserUsage(usersStore);
  },

  async resendUserInvitation(tenantId: string, id: string): Promise<string> {
    const user = usersStore.find((item) => item.tenantId === tenantId && item.id === id && !item.isSuperAdmin);
    if (!user) throw new Error('Team member not found.');
    if (user.status !== 'active') throw new Error('Activate this team member before sending a sign-in email.');
    if (!isBackendEnabled()) throw new Error('Email delivery is unavailable in mock mode.');
    const { data } = await apiClient.post<{ emailedTo: string }>(`/users/${encodeURIComponent(id)}/invitation`);
    return data.emailedTo;
  },

  getAssignedRoleCount(tenantId: string, roleId: string): number {
    return usersStore.filter((user) => user.tenantId === tenantId && user.roleId === roleId && !user.isSuperAdmin).length;
  },

  getAssignedRoleUsers(tenantId: string, roleId: string): Array<Pick<User, 'id' | 'name' | 'email' | 'status'>> {
    return usersStore
      .filter((user) => user.tenantId === tenantId && user.roleId === roleId && !user.isSuperAdmin)
      .map(({ id, name, email, status }) => ({ id, name, email, status }));
  },

  syncRoleName(tenantId: string, roleId: string, roleName: string): void {
    usersStore = usersStore.map((user) => user.tenantId === tenantId && user.roleId === roleId
      ? { ...user, roleName, updatedAt: new Date().toISOString() }
      : user);
  },
};

// Backend persistence registration (see src/core/persistence).
registerList('core.users', () => usersStore, (rows) => {
  usersStore = normalizeUsers(rows);
  synchronizeUserUsage(usersStore);
});
