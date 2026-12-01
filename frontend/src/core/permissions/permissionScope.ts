import { PLATFORM_PERMISSIONS } from './platformPermissionConstants';
import { TENANT_PERMISSIONS } from './tenantPermissionConstants';

export type PermissionScope = 'tenant' | 'platform';
type PermissionDefinition = Record<string, Record<string, string>>;
const flatten = (definition: PermissionDefinition) => [...new Set(Object.values(definition).flatMap((group) => Object.values(group)))];
const catalogs: Record<PermissionScope, string[]> = { tenant: flatten(TENANT_PERMISSIONS), platform: flatten(PLATFORM_PERMISSIONS) };
// These tenant permissions are still used by the sidebar, presets, and feature guards.
// Keep them scoped without broadening access to platform permissions.
const tenantCompatibilityPermissions = new Set([
  'suppliers.view', 'suppliers.create', 'suppliers.edit', 'suppliers.delete',
  'audit.events.view', 'audit.view', 'audit.events.export',
]);

export const getPermissionsForScope = (scope: PermissionScope): string[] => [...catalogs[scope]];
export const isPermissionInScope = (permission: string, scope: PermissionScope): boolean =>
  permission === '*' || catalogs[scope].includes(permission) || (scope === 'tenant' && tenantCompatibilityPermissions.has(permission));
export const resolveScopedPermissions = (permissions: string[], scope: PermissionScope): string[] => permissions.includes('*') ? getPermissionsForScope(scope) : [...new Set(permissions.filter((permission) => isPermissionInScope(permission, scope)))];
export function assertPermissionsInScope(permissions: string[], scope: PermissionScope): void {
  const invalid = permissions.find((permission) => !isPermissionInScope(permission, scope));
  if (invalid) throw new Error(`${scope === 'tenant' ? 'Tenant' : 'Platform'} roles cannot be assigned permissions from another scope: ${invalid}.`);
}
