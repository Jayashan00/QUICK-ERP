export const TENANT_MODULES = [
  'hr', 'inventory', 'stock', 'crm', 'customers', 'suppliers', 'products', 'sales',
  'purchases', 'finance', 'projects', 'pos', 'web_store', 'reports', 'documents',
  'notifications', 'chatbot', 'settings',
] as const;

export type TenantModule = (typeof TENANT_MODULES)[number];

export interface TenantModuleDefinition {
  id: TenantModule;
  label: string;
  group: 'People' | 'Commerce' | 'Operations' | 'Finance' | 'Workspace';
  description: string;
  dependencies?: TenantModule[];
}

export interface TenantLimits {
  maxUsers: number;
  maxBranches: number;
  maxWarehouses?: number;
  maxStorageGb?: number;
  includeAdminInUserLimit?: boolean;
}

export interface TenantUsage {
  currentUsers: number;
  currentBranches: number;
  currentWarehouses?: number;
  storageGb?: number;
}

export interface TenantAdmin {
  name: string;
  email: string;
  status: 'active' | 'invited' | 'locked';
  lastActiveAt?: string;
}

export interface TenantSubscriptionInfo {
  plan?: string;
  start?: string;
  expiry?: string;
  status?: 'active' | 'suspended' | 'expired' | 'pending';
  daysRemaining?: number;
}

export interface TenantEntitlements {
  enabledModules: TenantModule[];
  limits: TenantLimits;
  usage: TenantUsage;
  admin: TenantAdmin;
  subscription?: TenantSubscriptionInfo;
}

export const TENANT_MODULE_CATALOG: TenantModuleDefinition[] = [
  { id: 'hr', label: 'HR & Payroll', group: 'People', description: 'Employees, attendance, leave and payroll.' },
  { id: 'crm', label: 'CRM', group: 'Commerce', description: 'Leads, opportunities and pipeline.' },
  { id: 'customers', label: 'Customers', group: 'Commerce', description: 'Customer records and relationships.' },
  { id: 'suppliers', label: 'Suppliers', group: 'Commerce', description: 'Supplier records and relationships.' },
  { id: 'products', label: 'Products & Services', group: 'Commerce', description: 'Product, service and pricing master data.' },
  { id: 'sales', label: 'Sales', group: 'Commerce', description: 'Quotations, orders and invoices.', dependencies: ['customers', 'products'] },
  { id: 'purchases', label: 'Purchases', group: 'Commerce', description: 'Purchase orders and supplier payments.', dependencies: ['suppliers', 'products'] },
  { id: 'inventory', label: 'Inventory', group: 'Operations', description: 'Warehouses, balances and inventory workflows.', dependencies: ['products'] },
  { id: 'stock', label: 'Stock', group: 'Operations', description: 'Stock movements, counts and locations.', dependencies: ['inventory'] },
  { id: 'projects', label: 'Projects', group: 'Operations', description: 'Projects, assignments and delivery tracking.' },
  { id: 'pos', label: 'Point of Sale', group: 'Operations', description: 'Registers, shifts and POS sales.', dependencies: ['sales', 'inventory'] },
  { id: 'web_store', label: 'Web Store', group: 'Operations', description: 'Public catalogue, orders and reviews.', dependencies: ['sales', 'inventory'] },
  { id: 'finance', label: 'Finance & Accounting', group: 'Finance', description: 'Ledgers, journals, banking and tax.' },
  { id: 'reports', label: 'Reports', group: 'Workspace', description: 'Operational and analytical reporting.' },
  { id: 'documents', label: 'Documents', group: 'Workspace', description: 'Company documents and attachments.' },
  { id: 'notifications', label: 'Notifications', group: 'Workspace', description: 'Role-aware notifications, notices and delivery preferences.' },
  { id: 'chatbot', label: 'AI Chatbot', group: 'Workspace', description: 'AI assistant access and conversational ERP help.' },
  { id: 'settings', label: 'Settings', group: 'Workspace', description: 'Tenant users, roles, branches and company settings.' },
];

const records = new Map<string, TenantEntitlements>([
  ['tenant-001', { enabledModules: [...TENANT_MODULES], limits: { maxUsers: 25, maxBranches: 5, maxWarehouses: 10, maxStorageGb: 50 }, usage: { currentUsers: 9, currentBranches: 2, currentWarehouses: 2, storageGb: 18.4 }, admin: { name: 'John Doe', email: 'admin@acme.test', status: 'active', lastActiveAt: '2026-10-29T08:30:00Z' } }],
  ['tenant-002', { enabledModules: ['hr', 'inventory', 'stock', 'products', 'settings'], limits: { maxUsers: 30, maxBranches: 5 }, usage: { currentUsers: 4, currentBranches: 1 }, admin: { name: 'Maya Perera', email: 'admin@beta.test', status: 'active', lastActiveAt: '2026-10-28T04:15:00Z' } }],
  ['tenant-003', { enabledModules: ['crm', 'customers', 'products', 'sales', 'finance', 'reports', 'settings'], limits: { maxUsers: 50, maxBranches: 10 }, usage: { currentUsers: 42, currentBranches: 8 }, admin: { name: 'Sam Lee', email: 'owner@nexus.test', status: 'locked', lastActiveAt: '2026-09-28T08:00:00Z' } }],
]);

const clone = (value: TenantEntitlements): TenantEntitlements => structuredClone(value);

export const tenantEntitlementService = {
  get(tenantId: string): TenantEntitlements | null { const value = records.get(tenantId); return value ? clone(value) : null; },
  set(tenantId: string, value: TenantEntitlements): TenantEntitlements { records.set(tenantId, clone(value)); return clone(value); },
  delete(tenantId: string) { records.delete(tenantId); },
  updateUsage(tenantId: string, usage: Partial<TenantUsage>) { const current = records.get(tenantId); if (current) current.usage = { ...current.usage, ...usage }; },
  isModuleEnabled(tenantId: string, module: TenantModule) { return records.get(tenantId)?.enabledModules.includes(module) ?? false; },
};

const permissionModuleAliases: Record<string, TenantModule> = {
  hr: 'hr', payroll: 'hr', employees: 'hr', inventory: 'inventory', stock: 'stock', warehouses: 'inventory',
  crm: 'crm', leads: 'crm', opportunities: 'crm', customers: 'customers', suppliers: 'suppliers',
  products: 'products', sales: 'sales', quotation: 'sales', salesOrder: 'sales', delivery: 'sales', invoice: 'sales', payment: 'sales', salesReturn: 'sales', creditNote: 'sales',
  pos: 'pos', purchases: 'purchases', purchasing: 'purchases', purchase: 'purchases', rfq: 'purchases', grn: 'purchases', purchaseInvoice: 'purchases',
  finance: 'finance', accounting: 'finance', projects: 'projects', storefront: 'web_store', reports: 'reports',
  documents: 'documents', notifications: 'notifications', notices: 'notifications', notificationPreferences: 'notifications',
  ai_assistant: 'chatbot', chatbot: 'chatbot',
  settings: 'settings', users: 'settings', roles: 'settings', branches: 'settings',
};

const commonTenantPermissionPrefixes = new Set(['audit', 'support', 'sync']);

export function isCommonTenantPermission(permission: string): boolean {
  return permission !== '*' && commonTenantPermissionPrefixes.has(permission.split('.')[0]);
}

export function moduleForPermission(permission: string): TenantModule | null {
  if (permission === '*') return null;
  if (/^(stock\.|inventory\.(stock|movements|batches|serial_numbers|expiry|adjustments|transfers|requests|counts|returns|velocity|reorder))/.test(permission)) return 'stock';
  if (/^settings\.(departments|designations)\./.test(permission)) return 'hr';
  if (/^settings\.(financial_year|taxes|payment_terms|settlement_bank)\./.test(permission)) return 'finance';
  if (/^settings\.(notification_preferences|email_integration|sms_integration|whatsapp_integration)\./.test(permission)) return 'notifications';
  if (/^settings\.(barcode_scanner|printers|cash_drawer|customer_display)\./.test(permission)) return 'pos';
  if (/^settings\.biometric_device\./.test(permission)) return 'hr';
  return permissionModuleAliases[permission.split('.')[0]] ?? null;
}

export function isPermissionEnabled(permission: string, enabledModules: readonly TenantModule[]): boolean {
  if (permission === '*') return true;
  const required = new Set<TenantModule>();
  const primary = moduleForPermission(permission);
  if (primary) required.add(primary);
  if (permission.startsWith('reports.')) {
    required.add('reports');
    const category = permission.split('.')[1];
    const categoryModule = permissionModuleAliases[category];
    if (categoryModule && categoryModule !== 'reports') required.add(categoryModule);
  }
  if (required.size === 0) return isCommonTenantPermission(permission);
  return [...required].every((module) => enabledModules.includes(module));
}

export function isRoleAssignable(permissions: readonly string[], enabledModules: readonly TenantModule[]): boolean {
  // A new custom role may be assigned before access is configured; it grants no permissions.
  if (permissions.length === 0) return true;
  if (permissions.includes('*')) return true;
  const modulePermissions = permissions.filter((permission) => moduleForPermission(permission) !== null);
  if (modulePermissions.length > 0) {
    return modulePermissions.some((permission) => isPermissionEnabled(permission, enabledModules));
  }
  return permissions.some(isCommonTenantPermission);
}

export function moduleForPath(path: string): TenantModule | null {
  const mappings: Array<[string, TenantModule]> = [
    ['/settings/departments', 'hr'], ['/settings/designations', 'hr'], ['/settings/devices/biometric', 'hr'],
    ['/settings/financial-year', 'finance'], ['/settings/taxes', 'finance'], ['/settings/payment-terms', 'finance'],
    ['/settings/settlement-bank', 'finance'],
    ['/settings/notification-preferences', 'notifications'], ['/settings/integrations/email', 'notifications'],
    ['/settings/integrations/sms', 'notifications'], ['/settings/integrations/whatsapp', 'notifications'],
    ['/settings/devices/barcode-scanner', 'pos'], ['/settings/devices/printer', 'pos'],
    ['/settings/devices/cash-drawer', 'pos'], ['/settings/devices/customer-display', 'pos'],
    ['/inventory/stocks', 'stock'], ['/inventory/batches', 'stock'], ['/inventory/serials', 'stock'], ['/inventory/expiry', 'stock'],
    ['/inventory/movements', 'stock'], ['/inventory/adjustments', 'stock'], ['/inventory/transfers', 'stock'], ['/inventory/requests', 'stock'],
    ['/inventory/counts', 'stock'], ['/inventory/returns-wastage', 'stock'], ['/inventory/velocity', 'stock'], ['/inventory/reorder', 'stock'], ['/inventory/reports', 'stock'],
    ['/hr', 'hr'], ['/inventory', 'inventory'], ['/stock', 'stock'], ['/crm', 'crm'], ['/customers', 'customers'],
    ['/suppliers', 'suppliers'], ['/products', 'products'], ['/sales', 'sales'], ['/purchases', 'purchases'],
    ['/accounting', 'finance'], ['/finance', 'finance'], ['/projects', 'projects'], ['/pos', 'pos'], ['/storefront', 'web_store'],
    ['/documents', 'documents'], ['/notifications', 'notifications'], ['/settings', 'settings'],
  ];
  return mappings.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] ?? null;
}

export function expandModuleDependencies(modules: TenantModule[]): TenantModule[] {
  const result = new Set<TenantModule>([...modules, 'settings']);
  let changed = true;
  while (changed) {
    changed = false;
    for (const definition of TENANT_MODULE_CATALOG) if (result.has(definition.id)) {
      for (const dependency of definition.dependencies ?? []) if (!result.has(dependency)) { result.add(dependency); changed = true; }
    }
  }
  return TENANT_MODULES.filter((module) => result.has(module));
}

export function getDependentModules(target: TenantModule, currentlyEnabled: readonly TenantModule[]): TenantModule[] {
  const toRemove = new Set<TenantModule>([target]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const def of TENANT_MODULE_CATALOG) {
      if (currentlyEnabled.includes(def.id) && !toRemove.has(def.id)) {
        if (def.dependencies?.some((dep) => toRemove.has(dep))) {
          toRemove.add(def.id);
          changed = true;
        }
      }
    }
  }
  toRemove.delete(target);
  return TENANT_MODULES.filter((m) => toRemove.has(m) && currentlyEnabled.includes(m));
}

export function getModuleLabel(moduleId: TenantModule): string {
  return TENANT_MODULE_CATALOG.find((m) => m.id === moduleId)?.label ?? moduleId;
}

export function computeSubscriptionStatus(subscription?: TenantSubscriptionInfo): 'active' | 'suspended' | 'expired' | 'pending' {
  if (!subscription) return 'active';
  if (subscription.status === 'pending') return 'pending';
  if (subscription.status === 'suspended') return 'suspended';
  if (subscription.status === 'expired') return 'expired';
  if (subscription.expiry) {
    const exp = new Date(subscription.expiry);
    exp.setHours(23, 59, 59, 999);
    if (exp < new Date()) return 'expired';
  }
  return subscription.status ?? 'active';
}

export function computeDaysRemaining(expiry?: string): number | null {
  if (!expiry) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(expiry + 'T00:00:00');
  return Math.ceil((exp.getTime() - today.getTime()) / 86_400_000);
}
