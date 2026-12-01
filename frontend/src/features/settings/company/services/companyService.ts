import type { Company } from '@/features/settings/company/types/company';
import { mockCompany } from '@/features/settings/company/mocks/company';
import type { Tenant } from '@/core/tenant/types/tenant';
import { registerList, replaceArray } from '@/core/persistence/stateRegistry';

const companyStore: Company[] = [{ ...mockCompany }];

function blankCompany(tenantId: string, tenant?: Tenant | null): Company {
  const now = new Date().toISOString();
  return {
    id: `comp-${tenantId}`,
    tenantId,
    name: tenant?.name ?? '',
    legalName: tenant?.name ?? '',
    registrationNumber: '',
    taxNumber: '',
    email: tenant?.ownerEmail ?? '',
    phone: tenant?.phone ?? '',
    website: '',
    currency: tenant?.currency ?? '',
    fiscalYearStartMonth: 1,
    logoUrl: '',
    address: { street: '', city: '', state: '', postalCode: '', country: tenant?.country ?? '' },
    createdAt: now,
    updatedAt: now,
  };
}

export const companyService = {
  async getCompany(tenantId: string, tenant?: Tenant | null): Promise<Company> {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const company = companyStore.find((c) => c.tenantId === tenantId);
    return { ...(company ?? blankCompany(tenantId, tenant)) };
  },

  async updateCompany(tenantId: string, data: Partial<Company>, tenant?: Tenant | null): Promise<Company> {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const index = companyStore.findIndex((c) => c.tenantId === tenantId);
    const now = new Date().toISOString();

    if (index === -1) {
      const newCompany: Company = {
        ...blankCompany(tenantId, tenant),
        ...data,
        id: `comp-${tenantId}`,
        tenantId,
        updatedAt: now,
      };
      companyStore.push(newCompany);
      return { ...newCompany };
    }

    const updated: Company = {
      ...companyStore[index],
      ...data,
      tenantId,
      address: {
        ...companyStore[index].address,
        ...(data.address || {}),
      },
      updatedAt: now,
    };
    companyStore[index] = updated;
    return { ...updated };
  },
};

// Backend persistence registration (see src/core/persistence).
registerList('settings.company', () => companyStore, (rows) => replaceArray(companyStore, rows));
