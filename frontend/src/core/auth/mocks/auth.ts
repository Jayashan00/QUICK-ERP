import { mockUsers } from './users';
import type { PlatformUserRecord } from '@/features/platform/types/platform';
import type { User } from '@/core/auth/types/user';

const MOCK_PASSWORD = 'QuickERP123!';

const mockCredentials: Record<string, string> = Object.fromEntries(
  mockUsers.map((user) => [user.id, MOCK_PASSWORD]),
);

export function verifyMockPassword(userId: string, password: string) {
  return mockCredentials[userId] === password;
}

export function updateMockPassword(userId: string, password: string) {
  if (!(userId in mockCredentials)) throw new Error('Mock user not found.');
  mockCredentials[userId] = password;
}

export function registerMockPlatformUser(record: PlatformUserRecord, password: string) {
  const nameParts = record.name.trim().split(/\s+/);
  const now = new Date().toISOString();
  mockUsers.push({
    id: record.id,
    name: record.name,
    firstName: nameParts[0] ?? record.name,
    lastName: nameParts.slice(1).join(' '),
    slug: record.id,
    email: record.email,
    roleId: record.role === 'Platform Administrator' ? 'role-003' : 'role-platform-support',
    roleName: record.role,
    tenantId: 'platform',
    allowedBranchIds: [],
    branchIds: [],
    defaultBranchId: '',
    status: record.status,
    isSuperAdmin: true,
    createdAt: now,
    updatedAt: now,
  });
  mockCredentials[record.id] = password;
}

export function registerMockTenantUser(user: User, password: string) {
  if (!mockUsers.some((candidate) => candidate.id === user.id)) mockUsers.push(user);
  mockCredentials[user.id] = password;
}

export function unregisterMockTenantUser(userId: string) {
  const index = mockUsers.findIndex((candidate) => candidate.id === userId && !candidate.isSuperAdmin);
  if (index >= 0) mockUsers.splice(index, 1);
  delete mockCredentials[userId];
}

export async function authenticateMockUser(email: string, password: string) {
  await new Promise((resolve) => window.setTimeout(resolve, 350));

  const normalizedEmail = email.trim().toLowerCase();
  const user = mockUsers.find((candidate) => candidate.email.toLowerCase() === normalizedEmail);

  if (!user || !verifyMockPassword(user.id, password)) {
    throw new Error('Invalid email or password.');
  }

  if (user.status !== 'active') {
    throw new Error('This account is inactive. Contact your administrator.');
  }

  return user;
}

export const MOCK_LOGIN_HINT = {
  email: 'admin@quickerp.test',
  password: MOCK_PASSWORD,
} as const;
