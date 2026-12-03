import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  Building,
  CheckCircle2,
  CreditCard,
  Download,
  Edit,
  ExternalLink,
  FileText,
  KeyRound,
  Layers3,
  Power,
  Printer,
  Save,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import {
  platformTenantSchema,
  recordPaymentSchema,
  tenantConfigurationSchema,
} from '@/features/platform/schemas/platformSchemas';
import type {
  PlatformTenantInput,
  RecordPaymentInput,
  TenantConfigurationInput,
} from '@/features/platform/types/platform';
import { platformService } from '@/features/platform/services/platformService';
import { tenantInvoicePdfService } from '@/features/platform/services/tenantInvoicePdfService';
import { usePlatformFoundation, usePlatformMutation } from '@/features/platform/hooks/usePlatformFoundation';
import {
  TENANT_MODULE_CATALOG,
  expandModuleDependencies,
  getDependentModules,
  getModuleLabel,
  type TenantModule,
} from '@/core/tenant/tenantEntitlements';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { Card } from '@/shared/components/common/Card';
import { Button } from '@/shared/components/common/Button';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { LoadingSpinner } from '@/shared/components/feedback/LoadingSpinner';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { TextInput } from '@/shared/components/forms/TextInput';
import { FormField } from '@/shared/components/forms/FormField';
import { Select } from '@/shared/components/forms/Select';
import { Modal } from '@/shared/components/common/Modal';
import type { IssuedAccessCredentials } from '@/features/platform/services/platformService';
import { appToast } from '@/shared/utils/toast';
import { getErrorMessage } from '@/shared/utils/errors';
import { convertPlatformCurrency } from '@/core/currency/platformCurrency';
import { formatCurrency } from '@/shared/utils/formatters';

const TENANT_ADMIN_SIGN_IN_URL = 'https://vyroerp.com/login';

const SUBSCRIPTION_PLANS = [
  { value: 'starter', label: 'Starter' },
  { value: 'business', label: 'Business' },
  { value: 'enterprise', label: 'Enterprise' },
  { value: 'custom', label: 'Custom' },
];

const TENANT_STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'expired', label: 'Expired' },
];

const usageBar = (used: number, limit: number) => `${Math.min(100, Math.round((used / Math.max(limit, 1)) * 100))}%`;

export function TenantDetailPage() {
  const { tenantId = '' } = useParams();
  const navigate = useNavigate();
  const query = usePlatformFoundation();
  const tenant = query.data?.tenants.find((item) => item.id === tenantId);
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [pendingModules, setPendingModules] = useState<TenantModule[]>([]);
  const [statusConfirm, setStatusConfirm] = useState(false);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [suspendPromptModal, setSuspendPromptModal] = useState(false);
  const [disableConfirm, setDisableConfirm] = useState<{ module: TenantModule; dependents: TenantModule[] } | null>(null);
  const [editingCompany, setEditingCompany] = useState(false);
  const [configTab, setConfigTab] = useState<'modules' | 'limits' | 'billing'>('modules');

  // Onboarding & Payment Modals
  const [previewInvoiceModal, setPreviewInvoiceModal] = useState(false);
  const [recordPaymentModal, setRecordPaymentModal] = useState(false);
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedAccessCredentials | null>(null);
  const [activateConfirmModal, setActivateConfirmModal] = useState(false);

  const form = useForm<TenantConfigurationInput>({
    resolver: zodResolver(tenantConfigurationSchema),
    defaultValues: {
      enabledModules: [],
      maxUsers: 10,
      maxBranches: 2,
      includeAdminInUserLimit: false,
      revenueAmount: 0,
      revenueCurrency: 'USD',
      billingCycle: 'monthly',
      renewalDate: '',
      discountAmount: 0,
      additionalCharges: 0,
      taxRatePercent: 0,
      paymentInstructions: '',
      terms: '',
      subscriptionPlan: 'business',
      subscriptionStart: '',
      subscriptionExpiry: '',
      tenantStatus: 'pending',
    },
  });

  const editForm = useForm<PlatformTenantInput>({
    resolver: zodResolver(platformTenantSchema),
    defaultValues: {
      name: '',
      subdomain: '',
      ownerEmail: '',
      contactName: '',
      country: '',
      adminName: '',
      adminEmail: '',
    },
  });

  const paymentForm = useForm<RecordPaymentInput>({
    resolver: zodResolver(recordPaymentSchema),
    defaultValues: {
      paidAmount: 0,
      paymentMethod: 'Bank Transfer',
      transactionReference: '',
      paymentDate: new Date().toISOString().slice(0, 10),
      notes: '',
    },
  });

  useEffect(() => {
    if (tenant) {
      setPendingModules(tenant.enabledModules);
      const today = new Date().toISOString().slice(0, 10);
      const defaultExpiry = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      const rawStart = tenant.subscription?.start;
      const initialStart = (tenant.status === 'pending' && rawStart && rawStart < today) || !rawStart
        ? today
        : rawStart;
      const rawExpiry = tenant.subscription?.expiry;
      const initialExpiry = (tenant.status === 'pending' && rawExpiry && rawExpiry < initialStart) || !rawExpiry
        ? defaultExpiry
        : rawExpiry;
      const rawRenewal = tenant.revenue?.renewalDate;
      const initialRenewal = (tenant.status === 'pending' && rawRenewal && rawRenewal < today) || !rawRenewal
        ? defaultExpiry
        : rawRenewal;

      form.reset({
        enabledModules: tenant.enabledModules,
        maxUsers: tenant.limits.maxUsers,
        maxBranches: tenant.limits.maxBranches,
        maxWarehouses: tenant.limits.maxWarehouses,
        maxStorageGb: tenant.limits.maxStorageGb,
        includeAdminInUserLimit: tenant.limits.includeAdminInUserLimit ?? false,
        revenueAmount: tenant.revenue.amount,
        revenueCurrency: tenant.revenue.currency,
        billingCycle: tenant.revenue.billingCycle,
        renewalDate: initialRenewal,
        discountAmount: tenant.revenue.discountAmount ?? 0,
        additionalCharges: tenant.revenue.additionalCharges ?? 0,
        taxRatePercent: tenant.revenue.taxRatePercent ?? 0,
        paymentInstructions: tenant.revenue.paymentInstructions ?? '',
        terms: tenant.revenue.terms ?? '',
        subscriptionPlan: (tenant.subscription?.plan ?? 'business') as 'starter' | 'business' | 'enterprise' | 'custom',
        subscriptionStart: initialStart,
        subscriptionExpiry: initialExpiry,
        tenantStatus: tenant.status,
      });

      const totalDue = tenant.onboarding?.invoice?.totalAmount ?? tenant.revenue.amount ?? 0;
      paymentForm.reset({
        paidAmount: totalDue,
        paymentMethod: 'Bank Transfer',
        transactionReference: '',
        paymentDate: new Date().toISOString().slice(0, 10),
        notes: '',
      });
    }
  }, [form, paymentForm, tenant]);

  const configure = usePlatformMutation((input: TenantConfigurationInput) =>
    platformService.configureTenant(tenantId, input),
  );
  const status = usePlatformMutation(() =>
    platformService.setTenantStatus(tenantId, tenant?.status === 'active' ? 'suspended' : 'active'),
  );
  const resetAdmin = usePlatformMutation((email: string) => platformService.resetTenantAdmin(tenantId, email));
  const updateCompany = usePlatformMutation((input: PlatformTenantInput) =>
    platformService.updateTenant(tenantId, input),
  );
  const deleteMutation = usePlatformMutation(() =>
    platformService.deleteTenant(tenantId),
  );

  // Workflow mutations
  const generateInvoice = usePlatformMutation(() =>
    platformService.generateInvoice(tenantId, {
      discountAmount: form.getValues('discountAmount'),
      additionalCharges: form.getValues('additionalCharges'),
      taxRatePercent: form.getValues('taxRatePercent'),
      paymentInstructions: form.getValues('paymentInstructions'),
    }),
  );
  const sendInvoiceEmail = usePlatformMutation(() => platformService.sendInvoiceEmail(tenantId));
  const recordPayment = usePlatformMutation((input: RecordPaymentInput) =>
    platformService.recordPayment(tenantId, input),
  );
  const activateAccess = usePlatformMutation(() => platformService.activateTenant(tenantId));

  const grouped = useMemo(
    () =>
      TENANT_MODULE_CATALOG.reduce<Record<string, typeof TENANT_MODULE_CATALOG>>((groups, module) => {
        groups[module.group] = groups[module.group] ?? [];
        groups[module.group]!.push(module);
        return groups;
      }, {}),
    [],
  );

  const baseCurrency = query.data?.settings.baseCurrency ?? 'LKR';
  const convertedRevenue = useMemo(() => {
    if (!tenant) return 0;
    return convertPlatformCurrency(tenant.revenue.amount, tenant.revenue.currency, baseCurrency);
  }, [baseCurrency, tenant]);

  // Outdated invoice and stage determination
  const isInvoiceOutdated = Boolean(tenant?.onboarding?.invoice?.isOutdated);
  const isCompanyCreated = Boolean(tenant?.id);
  const isPlanConfigured = Boolean(tenant?.onboarding?.planConfiguredAt || (tenant?.enabledModules && tenant.enabledModules.length > 0));
  const isInvoiceGenerated = Boolean(tenant?.onboarding?.invoice) && !isInvoiceOutdated;
  const isInvoiceSent = Boolean(tenant?.onboarding?.email?.status === 'sent') && !isInvoiceOutdated;
  const isPaymentConfirmed = tenant?.onboarding?.payment?.status === 'paid';
  const isAccessActive = tenant?.status === 'active' && Boolean(tenant?.onboarding?.invitation || tenant?.onboarding?.stage === 'access_activated');

  // Unsaved changes detection
  const watchedValues = form.watch();
  const hasUnsavedChanges = useMemo(() => {
    if (!tenant) return false;
    // Check modules
    const savedModules = [...(tenant.enabledModules || [])].sort().join(',');
    const currentModules = [...pendingModules].sort().join(',');
    if (savedModules !== currentModules) return true;

    // Check configuration inputs against persisted tenant
    if (Number(watchedValues.maxUsers) !== (tenant.limits?.maxUsers ?? 10)) return true;
    if (Number(watchedValues.maxBranches) !== (tenant.limits?.maxBranches ?? 2)) return true;
    if ((watchedValues.maxWarehouses ? Number(watchedValues.maxWarehouses) : undefined) !== tenant.limits?.maxWarehouses) return true;
    if ((watchedValues.maxStorageGb ? Number(watchedValues.maxStorageGb) : undefined) !== tenant.limits?.maxStorageGb) return true;
    if (Boolean(watchedValues.includeAdminInUserLimit) !== Boolean(tenant.limits?.includeAdminInUserLimit)) return true;
    if (Number(watchedValues.revenueAmount) !== (tenant.revenue?.amount ?? 0)) return true;
    if (watchedValues.revenueCurrency !== (tenant.revenue?.currency ?? 'USD')) return true;
    if (watchedValues.billingCycle !== (tenant.revenue?.billingCycle ?? 'monthly')) return true;
    if (watchedValues.renewalDate !== (tenant.revenue?.renewalDate ?? '')) return true;
    if (Number(watchedValues.discountAmount ?? 0) !== (tenant.revenue?.discountAmount ?? 0)) return true;
    if (Number(watchedValues.additionalCharges ?? 0) !== (tenant.revenue?.additionalCharges ?? 0)) return true;
    if (Number(watchedValues.taxRatePercent ?? 0) !== (tenant.revenue?.taxRatePercent ?? 0)) return true;
    if ((watchedValues.paymentInstructions ?? '') !== (tenant.revenue?.paymentInstructions ?? '')) return true;
    if ((watchedValues.terms ?? '') !== (tenant.revenue?.terms ?? '')) return true;
    if (watchedValues.subscriptionPlan !== (tenant.subscription?.plan ?? 'business')) return true;
    if (watchedValues.subscriptionStart !== (tenant.subscription?.start ?? '')) return true;
    if (watchedValues.subscriptionExpiry !== (tenant.subscription?.expiry ?? '')) return true;
    if (tenant.status !== 'pending' && watchedValues.tenantStatus !== tenant.status) return true;
    return false;
  }, [tenant, pendingModules, watchedValues]);

  // Discard changes
  const handleDiscardChanges = () => {
    if (!tenant) return;
    setPendingModules(tenant.enabledModules);
    const today = new Date().toISOString().slice(0, 10);
    const defaultExpiry = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const rawStart = tenant.subscription?.start;
    const initialStart = (tenant.status === 'pending' && rawStart && rawStart < today) || !rawStart
      ? today
      : rawStart;
    const rawExpiry = tenant.subscription?.expiry;
    const initialExpiry = (tenant.status === 'pending' && rawExpiry && rawExpiry < initialStart) || !rawExpiry
      ? defaultExpiry
      : rawExpiry;
    const rawRenewal = tenant.revenue?.renewalDate;
    const initialRenewal = (tenant.status === 'pending' && rawRenewal && rawRenewal < today) || !rawRenewal
      ? defaultExpiry
      : rawRenewal;

    form.reset({
      enabledModules: tenant.enabledModules,
      maxUsers: tenant.limits.maxUsers,
      maxBranches: tenant.limits.maxBranches,
      maxWarehouses: tenant.limits.maxWarehouses,
      maxStorageGb: tenant.limits.maxStorageGb,
      includeAdminInUserLimit: tenant.limits.includeAdminInUserLimit ?? false,
      revenueAmount: tenant.revenue.amount,
      revenueCurrency: tenant.revenue.currency,
      billingCycle: tenant.revenue.billingCycle,
      renewalDate: initialRenewal,
      discountAmount: tenant.revenue.discountAmount ?? 0,
      additionalCharges: tenant.revenue.additionalCharges ?? 0,
      taxRatePercent: tenant.revenue.taxRatePercent ?? 0,
      paymentInstructions: tenant.revenue.paymentInstructions ?? '',
      terms: tenant.revenue.terms ?? '',
      subscriptionPlan: (tenant.subscription?.plan ?? 'business') as 'starter' | 'business' | 'enterprise' | 'custom',
      subscriptionStart: initialStart,
      subscriptionExpiry: initialExpiry,
      tenantStatus: tenant.status,
    });
    appToast.info('Unsaved changes discarded.');
  };

  // Warning when leaving the page with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  if (query.isLoading) {
    return (
      <PageContainer>
        <div className="flex h-64 items-center justify-center">
          <LoadingSpinner />
        </div>
      </PageContainer>
    );
  }

  if (!tenant) {
    return (
      <PageContainer>
        <ErrorState
          title="Company not found"
          message="This tenant does not exist or is outside your platform access."
          onRetry={() => navigate('/super-admin/tenants')}
        />
      </PageContainer>
    );
  }

  const toggleModule = (module: TenantModule) => {
    if (module === 'settings') return;
    if (pendingModules.includes(module)) {
      const dependents = getDependentModules(module, pendingModules);
      setDisableConfirm({ module, dependents });
      return;
    }
    const next = expandModuleDependencies([...pendingModules, module]);
    setPendingModules(next);
    form.setValue('enabledModules', next, { shouldDirty: true });
  };

  const saveConfiguration = form.handleSubmit(async (values) => {
    try {
      await configure.mutateAsync({ ...values, enabledModules: pendingModules });
      appToast.success('Tenant subscription, modules, limits and pricing updated.');
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to update tenant configuration.');
    }
  });

  const handleGenerateInvoice = async () => {
    if (hasUnsavedChanges) {
      appToast.error('Please save tenant configuration changes first before generating an invoice.');
      return;
    }
    try {
      await generateInvoice.mutateAsync();
      appToast.success('Subscription invoice PDF generated successfully.');
      setPreviewInvoiceModal(true);
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Failed to generate invoice.');
    }
  };

  const handleSendInvoiceEmail = async () => {
    if (isInvoiceOutdated) {
      appToast.error('Current invoice is outdated. Generate an updated invoice before sending.');
      return;
    }
    try {
      await sendInvoiceEmail.mutateAsync();
      appToast.success(`Plan details and invoice sent to ${tenant.admin.email}.`);
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Failed to send invoice email.');
    }
  };

  const handleConfirmPayment = paymentForm.handleSubmit(async (values) => {
    try {
      await recordPayment.mutateAsync(values);
      appToast.success('Customer payment successfully recorded.');
      setRecordPaymentModal(false);
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to record payment.');
    }
  });

  const handleActivateAccess = async () => {
    if (isInvoiceOutdated) {
      appToast.error('Cannot activate tenant while invoice is outdated. Generate an updated invoice and confirm payment.');
      return;
    }
    if (!isPaymentConfirmed) {
      appToast.error('Tenant access cannot be activated until invoice payment is fully confirmed as PAID.');
      return;
    }
    try {
      const activated = await activateAccess.mutateAsync();
      setActivateConfirmModal(false);
      if (activated.accessCredentials) {
        setIssuedCredentials(activated.accessCredentials);
        appToast.success(activated.accessCredentials.emailedTo
          ? `Company activated. A password setup link was emailed to ${activated.accessCredentials.emailedTo}.`
          : 'Company activated. Give the administrator the sign-in details shown.');
      } else {
        appToast.success('Tenant access activated! Secure invitation setup link generated.');
      }
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Failed to activate tenant.');
    }
  };

  return (
    <PageContainer>
      {/* 1. Sticky Action Bar for Unsaved Configuration Changes */}
      {hasUnsavedChanges && (
        <div className="sticky top-2 z-50 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/95 p-4 shadow-lg backdrop-blur-xs animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <AlertTriangle size={20} />
            </span>
            <div>
              <strong className="text-sm font-semibold text-amber-950">Unsaved Configuration Changes Detected</strong>
              <p className="text-xs text-amber-800">
                You have modified modules, limits, or pricing. Save configurations to persist changes and enable updated invoice generation.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleDiscardChanges}
              disabled={configure.isPending}
            >
              Discard Changes
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void saveConfiguration()}
              isLoading={configure.isPending}
            >
              Save Configurations
            </Button>
          </div>
        </div>
      )}

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-purple-100 text-[#6d28d9] shadow-2xs">
            <Building size={22} />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold tracking-tight text-slate-900">{tenant.name}</h1>
            <p className="text-sm text-slate-600">Company Overview</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            className="rounded-xl border-slate-200/90 bg-white/85 shadow-2xs hover:bg-white"
            leftIcon={<Edit size={15} />}
            onClick={() => {
              editForm.reset({
                name: tenant.name,
                subdomain: tenant.subdomain,
                ownerEmail: tenant.ownerEmail,
                contactName: tenant.contactName,
                country: tenant.country,
                adminName: tenant.admin.name,
                adminEmail: tenant.admin.email,
              });
              setEditingCompany(true);
            }}
          >
            Edit Company
          </Button>
          <Button
            variant="secondary"
            className="rounded-xl border-slate-200/90 bg-white/85 shadow-2xs hover:bg-white"
            leftIcon={<KeyRound size={15} />}
            onClick={() => { setResetEmail(tenant.admin.email); setResetConfirm(true); }}
          >
            Reset Admin Access
          </Button>
          {tenant.status === 'active' && (
            <Button
              variant="danger"
              className="rounded-xl shadow-2xs"
              leftIcon={<Power size={15} />}
              onClick={() => setStatusConfirm(true)}
            >
              Suspend
            </Button>
          )}
          {tenant.status === 'suspended' && (
            <>
              <Button
                variant="primary"
                className="rounded-xl shadow-2xs"
                leftIcon={<Power size={15} />}
                onClick={() => setStatusConfirm(true)}
              >
                Reactivate
              </Button>
              <Button
                variant="danger"
                className="rounded-xl shadow-2xs"
                leftIcon={<Trash2 size={15} />}
                onClick={() => setDeleteConfirm(true)}
              >
                Delete Company
              </Button>
            </>
          )}
          {tenant.status !== 'suspended' && (
            <Button
              variant="secondary"
              className="rounded-xl border-slate-200/90 bg-white/85 shadow-2xs hover:bg-white"
              leftIcon={<Trash2 size={15} />}
              onClick={() => setSuspendPromptModal(true)}
              title="Company must be suspended before deletion"
            >
              Delete Company
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-6">
        {/* Section 1: Onboarding Progress */}
        <section className="glass-card rounded-2xl p-6">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3.5">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-purple-100 text-[#6d28d9]">
                <Layers3 size={20} />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">Onboarding Progress</h2>
                <p className="mt-0.5 text-xs font-medium text-slate-600">
                  Company setup and activation status.
                </p>
              </div>
            </div>

            <div className="flex flex-1 items-start justify-between gap-2 lg:max-w-xl">
              {[
                { id: 'created', label: 'Created', done: isCompanyCreated },
                { id: 'plan', label: 'Plan Setup', done: isPlanConfigured },
                { id: 'payment', label: 'Payment Confirmed', done: isPaymentConfirmed },
                { id: 'active', label: 'Active', done: isAccessActive },
              ].map((step, idx, arr) => {
                const isLastActive = step.id === 'active' && step.done;
                return (
                  <div key={step.id} className="relative flex flex-1 flex-col items-center text-center">
                    {idx < arr.length - 1 && (
                      <div
                        className={`absolute left-1/2 top-3.5 h-0.5 w-full ${
                          step.done ? 'bg-[#00b85c]' : 'bg-slate-200'
                        }`}
                      />
                    )}
                    <div
                      className={`relative z-10 flex size-7 items-center justify-center rounded-full text-xs font-bold ${
                        step.done
                          ? 'bg-[#00b85c] text-white ring-4 ring-emerald-100'
                          : 'border-2 border-slate-300 bg-white text-slate-500'
                      }`}
                    >
                      {step.done ? <CheckCircle2 size={15} /> : idx + 1}
                    </div>
                    {isLastActive ? (
                      <span className="mt-2 rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-semibold text-emerald-700">
                        {step.label}
                      </span>
                    ) : (
                      <span className="mt-2 text-xs font-semibold text-slate-700">{step.label}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {isInvoiceOutdated && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <AlertTriangle size={16} className="shrink-0 text-amber-600" />
                <span>
                  <strong>Invoice Outdated:</strong> Save pending changes and regenerate the invoice before sending or activating.
                </span>
              </div>
              <Button
                size="sm"
                variant="primary"
                leftIcon={<FileText size={13} />}
                disabled={hasUnsavedChanges}
                isLoading={generateInvoice.isPending}
                onClick={handleGenerateInvoice}
              >
                Generate Updated Invoice
              </Button>
            </div>
          )}
        </section>

        {/* Section 2: 3-Column Summary Cards */}
        <div className="grid gap-6 xl:grid-cols-3">
          {/* Company Info */}
          <section className="glass-card rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                  <Building size={18} />
                </span>
                <h2 className="text-base font-semibold text-slate-900">Company Info</h2>
              </div>
              <StatusBadge status={tenant.status} />
            </div>
            <dl className="mt-5 space-y-4 text-sm">
              <div>
                <dt className="text-xs font-medium text-slate-500">Company Name</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">{tenant.name}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Company ID</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">{tenant.id}</dd>
              </div>
            </dl>
          </section>

          {/* Subscription */}
          <section className="glass-card rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                  <Layers3 size={18} />
                </span>
                <h2 className="text-base font-semibold text-slate-900">Subscription</h2>
              </div>
              <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-[#6d28d9]">
                {tenant.subscription?.plan ?? 'business'} Plan
              </span>
            </div>
            <dl className="mt-5 space-y-4 text-sm">
              <div>
                <dt className="text-xs font-medium text-slate-500">Plan</dt>
                <dd className="mt-0.5 font-semibold capitalize text-slate-900">
                  {tenant.subscription?.plan ?? 'business'} Plan
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Expires</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {tenant.subscription?.expiry
                    ? new Date(`${tenant.subscription.expiry}T00:00:00`).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : 'Pending Activation'}
                </dd>
              </div>
            </dl>
          </section>

          {/* Admin Contact */}
          <section className="glass-card rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                  <User size={18} />
                </span>
                <h2 className="text-base font-semibold text-slate-900">Admin Contact</h2>
              </div>
            </div>
            <dl className="mt-5 space-y-4 text-sm">
              <div>
                <dt className="text-xs font-medium text-slate-500">Name</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">{tenant.admin.name}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Email</dt>
                <dd className="mt-0.5 truncate font-semibold text-slate-900">{tenant.admin.email}</dd>
              </div>
            </dl>
          </section>
        </div>

        {/* Section 3: Configuration Tabs */}
        <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'modules', label: `Modules (${pendingModules.length})` },
                { id: 'limits', label: 'Limits & Lifecycle' },
                { id: 'billing', label: 'Billing & Invoicing' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setConfigTab(tab.id)}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                  configTab === tab.id
                    ? 'bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white/80 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 pr-1">
            {!isAccessActive && (
              <>
                {(!isInvoiceGenerated || isInvoiceOutdated) && (
                  <Button
                    size="sm"
                    variant="primary"
                    leftIcon={<FileText size={14} />}
                    disabled={hasUnsavedChanges}
                    isLoading={generateInvoice.isPending}
                    onClick={handleGenerateInvoice}
                  >
                    {isInvoiceOutdated ? 'Generate Updated Invoice' : 'Generate Invoice'}
                  </Button>
                )}
                {isInvoiceGenerated && !isInvoiceOutdated && (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Send size={14} />}
                    isLoading={sendInvoiceEmail.isPending}
                    disabled={hasUnsavedChanges}
                    onClick={handleSendInvoiceEmail}
                  >
                    {isInvoiceSent ? 'Resend Invoice' : 'Send Invoice'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant={isPaymentConfirmed ? 'secondary' : 'primary'}
                  leftIcon={<CreditCard size={14} />}
                  onClick={() => setRecordPaymentModal(true)}
                >
                  {isPaymentConfirmed ? 'Payment Recorded' : 'Record Payment'}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!isPaymentConfirmed || isInvoiceOutdated || hasUnsavedChanges}
                  leftIcon={<ShieldCheck size={14} />}
                  onClick={() => setActivateConfirmModal(true)}
                >
                  Activate Access
                </Button>
              </>
            )}
            {isInvoiceGenerated && !isInvoiceOutdated && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Printer size={14} />}
                  onClick={() => tenantInvoicePdfService.previewAndPrint(tenant)}
                >
                  Print PDF
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<ExternalLink size={14} />}
                  onClick={() => setPreviewInvoiceModal(true)}
                >
                  Preview Invoice
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Main Configuration Form */}
      <form onSubmit={saveConfiguration} className="mt-6 space-y-6">
        {/* Card 1: Allowed Modules */}
        <div className={configTab === 'modules' ? 'block' : 'hidden'}>
        <Card className="glass-card rounded-2xl">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold">Allowed ERP modules</h2>
              <p className="text-sm text-slate-500">
                Super Admin strictly controls available modules. Disabled modules and their permissions are hidden from the Tenant Admin.
              </p>
            </div>
            <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-800">
              {pendingModules.length} of {TENANT_MODULE_CATALOG.length} enabled
            </span>
          </div>

          <div className="mt-6 space-y-6">
            {Object.entries(grouped).map(([group, modules]) => (
              <section key={group} className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">{group}</h3>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {modules.map((module) => {
                    const checked = pendingModules.includes(module.id);
                    return (
                      <label
                        key={module.id}
                        className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition ${
                          checked ? 'border-blue-300 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={module.id === 'settings'}
                          onChange={() => toggleModule(module.id)}
                          className="mt-0.5"
                        />
                        <span>
                          <span className="block text-sm font-semibold text-slate-900">{module.label}</span>
                          <span className="mt-1 block text-xs text-slate-500">{module.description}</span>
                          {module.dependencies?.length ? (
                            <span className="mt-1 block text-[11px] font-medium text-blue-700">
                              Requires: {module.dependencies.join(', ')}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </Card>
        </div>

        {/* Card 2: Tenant Limits */}
        <div className={configTab === 'limits' ? 'space-y-6' : 'hidden'}>
        <Card className="glass-card rounded-2xl">
          <h2 className="font-semibold">Tenant limits</h2>
          <p className="mt-1 text-sm text-slate-500">
            Limits bounded by Super Admin. Tenant Admin can only provision users and branches up to these thresholds.
          </p>
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <Usage
              label="Users &amp; Team Members"
              used={tenant.usage.currentUsers}
              limit={tenant.limits.maxUsers}
              remaining={Math.max(0, tenant.limits.maxUsers - tenant.usage.currentUsers)}
            />
            <Usage label="Branches" used={tenant.usage.currentBranches} limit={tenant.limits.maxBranches} />
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <FormField label="Maximum users" error={form.formState.errors.maxUsers?.message}>
              <TextInput
                type="number"
                min={tenant.usage.currentUsers}
                {...form.register('maxUsers', { valueAsNumber: true })}
              />
            </FormField>
            <FormField label="Maximum branches" error={form.formState.errors.maxBranches?.message}>
              <TextInput
                type="number"
                min={tenant.usage.currentBranches}
                {...form.register('maxBranches', { valueAsNumber: true })}
              />
            </FormField>
            <FormField label="Maximum warehouses (optional)" error={form.formState.errors.maxWarehouses?.message}>
              <TextInput
                type="number"
                min={1}
                {...form.register('maxWarehouses', {
                  setValueAs: (value) => (value === '' ? undefined : Number(value)),
                })}
              />
            </FormField>
            <FormField label="Storage GB (optional)" error={form.formState.errors.maxStorageGb?.message}>
              <TextInput
                type="number"
                min={1}
                {...form.register('maxStorageGb', {
                  setValueAs: (value) => (value === '' ? undefined : Number(value)),
                })}
              />
            </FormField>
            <div className="sm:col-span-2 xl:col-span-4 mt-1">
              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 cursor-pointer hover:bg-slate-100/70 transition-colors">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  {...form.register('includeAdminInUserLimit')}
                />
                <div>
                  <div className="text-sm font-semibold text-slate-800">
                    Include Tenant Admin in user limit
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    When enabled, the primary Tenant Admin account counts towards the maximum user limit. When disabled, only company users created under Users &amp; Team Members count towards the limit.
                  </p>
                </div>
              </label>
            </div>
          </div>
        </Card>

        {/* Card 3: Subscription Plan & Lifecycle Status */}
        <Card className="glass-card rounded-2xl">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              <Settings2 size={18} className="text-blue-600" />
              Subscription &amp; Lifecycle Settings
            </h2>
            <span className="text-xs text-slate-500">Super Admin controlled tier</span>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <FormField label="Subscription plan" error={form.formState.errors.subscriptionPlan?.message}>
              <Select {...form.register('subscriptionPlan')} options={SUBSCRIPTION_PLANS} />
            </FormField>
            <FormField
              label="Tenant lifecycle status"
              error={form.formState.errors.tenantStatus?.message}
              hint={tenant.status === 'pending' ? 'Pending tenants can only be activated via the "Activate & Send Access" button after payment.' : undefined}
            >
              <Select
                {...form.register('tenantStatus')}
                disabled={tenant.status === 'pending'}
                options={tenant.status === 'pending' ? [{ value: 'pending', label: 'Pending Activation' }] : TENANT_STATUS_OPTIONS}
              />
            </FormField>
            <FormField label="Subscription start date" error={form.formState.errors.subscriptionStart?.message}>
              <TextInput type="date" min={todayStr} {...form.register('subscriptionStart')} />
            </FormField>
            <FormField label="Subscription expiry date" error={form.formState.errors.subscriptionExpiry?.message}>
              <TextInput type="date" min={watchedValues.subscriptionStart || todayStr} {...form.register('subscriptionExpiry')} />
            </FormField>
          </div>
        </Card>
        </div>

        {/* Card 4: Revenue, Invoicing & Terms */}
        <div className={configTab === 'billing' ? 'block' : 'hidden'}>
        <Card className="glass-card rounded-2xl">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Subscription pricing, discounts &amp; payment terms</h2>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leftIcon={<FileText size={14} />}
              onClick={handleGenerateInvoice}
              isLoading={generateInvoice.isPending}
            >
              Update &amp; Re-generate Invoice
            </Button>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Define pricing terms for invoice generation and customer billing.
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <FormField label="Base subscription price" error={form.formState.errors.revenueAmount?.message}>
              <TextInput type="number" min={0} step="0.01" {...form.register('revenueAmount', { valueAsNumber: true })} />
            </FormField>
            <FormField label="Currency" error={form.formState.errors.revenueCurrency?.message}>
              <Select
                {...form.register('revenueCurrency')}
                options={[
                  { value: 'USD', label: 'USD ($)' },
                  { value: 'LKR', label: 'LKR (Rs)' },
                ]}
              />
            </FormField>
            <FormField label="Billing cycle" error={form.formState.errors.billingCycle?.message}>
              <Select
                {...form.register('billingCycle')}
                options={[
                  { value: 'monthly', label: 'Monthly' },
                  { value: 'yearly', label: 'Yearly' },
                ]}
              />
            </FormField>
            <FormField label="Renewal date" error={form.formState.errors.renewalDate?.message}>
              <TextInput type="date" min={todayStr} {...form.register('renewalDate')} />
            </FormField>

            <FormField label="Discount amount" error={form.formState.errors.discountAmount?.message}>
              <TextInput type="number" min={0} step="0.01" {...form.register('discountAmount', { valueAsNumber: true })} />
            </FormField>
            <FormField label="Additional setup charges" error={form.formState.errors.additionalCharges?.message}>
              <TextInput type="number" min={0} step="0.01" {...form.register('additionalCharges', { valueAsNumber: true })} />
            </FormField>
            <FormField label="Tax rate (%)" error={form.formState.errors.taxRatePercent?.message}>
              <TextInput type="number" min={0} max={100} step="0.1" {...form.register('taxRatePercent', { valueAsNumber: true })} />
            </FormField>
            <FormField label="Subscription terms" error={form.formState.errors.terms?.message}>
              <TextInput placeholder="e.g. 1 Year Enterprise Contract" {...form.register('terms')} />
            </FormField>

            <div className="sm:col-span-2 xl:col-span-4">
              <FormField label="Bank payment instructions (Included on PDF Invoice)" error={form.formState.errors.paymentInstructions?.message}>
                <textarea
                  rows={2}
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  placeholder="Bank: Quick Bank PLC&#10;Account Name: Quick Solutions Ltd&#10;Account Number: 0192837465"
                  {...form.register('paymentInstructions')}
                />
              </FormField>
            </div>
          </div>
          <div className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm">
            <span className="text-slate-500">Platform base currency conversion ({baseCurrency}): </span>
            <strong>{formatCurrency(convertedRevenue, baseCurrency)}</strong>
          </div>
        </Card>
        </div>

        {/* Submit */}
        {hasUnsavedChanges && (
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={handleDiscardChanges}>
              Discard Changes
            </Button>
            <Button type="submit" leftIcon={<Save size={16} />} isLoading={configure.isPending}>
              Save Configuration
            </Button>
          </div>
        )}
      </form>

      {/* Confirmation Dialogs & Modals */}
      <ConfirmDialog
        isOpen={statusConfirm}
        title={tenant.status === 'active' ? 'Suspend Company Access' : 'Activate Company Access'}
        message={
          tenant.status === 'active'
            ? `Suspend "${tenant.name}"? All tenant users will immediately lose access to ERP modules.`
            : `Set "${tenant.name}" to Active? This will grant access according to the current subscription.`
        }
        variant={tenant.status === 'active' ? 'danger' : 'primary'}
        onConfirm={async () => {
          try {
            await status.mutateAsync();
            appToast.success(`Tenant marked ${tenant.status === 'active' ? 'suspended' : 'active'}.`);
            setStatusConfirm(false);
          } catch (error) {
            appToast.error(error instanceof Error ? error.message : 'Unable to change status.');
          }
        }}
        onCancel={() => setStatusConfirm(false)}
      />

      <Modal isOpen={resetConfirm} title="Reset Tenant Admin Access" onClose={() => setResetConfirm(false)}>
        <form className="space-y-4" onSubmit={async (event) => {
          event.preventDefault();
          try {
            const credentials = await resetAdmin.mutateAsync(resetEmail);
            setResetConfirm(false);
            setIssuedCredentials(credentials);
            appToast.success(credentials.emailedTo
              ? `Password setup email sent to ${credentials.emailedTo}.`
              : 'Admin access reset. Give the administrator the sign-in details shown.');
          } catch (error) {
            appToast.error(error instanceof Error ? error.message : 'Unable to reset admin access.');
          }
        }}>
          <p className="text-sm text-slate-600">Enter the email address that should receive administrator access. Resetting access signs out the current administrator and replaces their password. All company records, transactions, settings, and history remain in place.</p>
          <FormField label="New administrator email">
            <TextInput type="email" required value={resetEmail} onChange={(event) => setResetEmail(event.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResetConfirm(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={resetAdmin.isPending}>{resetAdmin.isPending ? 'Resetting...' : 'Reset Access'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(disableConfirm)}
        title={
          disableConfirm && disableConfirm.dependents.length > 0
            ? `Disable ${getModuleLabel(disableConfirm.module)} and dependent modules?`
            : `Disable ${disableConfirm ? getModuleLabel(disableConfirm.module) : ''} module?`
        }
        message={
          disableConfirm ? (
            <div className="space-y-2">
              {disableConfirm.dependents.length > 0 ? (
                <>
                  <p>
                    Disabling <strong>{getModuleLabel(disableConfirm.module)}</strong> will also automatically disable the following module{disableConfirm.dependents.length > 1 ? 's' : ''} that depend on it:
                  </p>
                  <ul className="list-disc pl-5 font-semibold text-slate-800 space-y-0.5">
                    {disableConfirm.dependents.map((dep) => (
                      <li key={dep}>{getModuleLabel(dep)}</li>
                    ))}
                  </ul>
                  <p className="text-xs text-slate-500 pt-1">
                    Users belonging to this tenant will immediately lose access to these modules and their associated permissions.
                  </p>
                </>
              ) : (
                <p>
                  Users belonging to this tenant will immediately lose access to <strong>{getModuleLabel(disableConfirm.module)}</strong> and its associated permissions.
                </p>
              )}
            </div>
          ) : ''
        }
        variant="danger"
        confirmLabel={disableConfirm && disableConfirm.dependents.length > 0 ? 'Disable All' : 'Disable'}
        onConfirm={() => {
          if (!disableConfirm) return;
          const { module, dependents } = disableConfirm;
          const toRemove = new Set([module, ...dependents]);
          const next = pendingModules.filter((m) => !toRemove.has(m));
          setPendingModules(next);
          form.setValue('enabledModules', next, { shouldDirty: true });
          setDisableConfirm(null);

          const moduleLabel = getModuleLabel(module);
          if (dependents.length > 0) {
            const depLabels = dependents.map((d) => getModuleLabel(d)).join(', ');
            appToast.warning(`Disabled "${moduleLabel}" and dependent module(s): ${depLabels}.`);
          } else {
            appToast.info(`Disabled "${moduleLabel}".`);
          }
        }}
        onCancel={() => setDisableConfirm(null)}
      />

      {/* Suspend Prompt Before Deletion */}
      <ConfirmDialog
        isOpen={suspendPromptModal}
        title="Company Must Be Suspended"
        message={`"${tenant.name}" is currently ${tenant.status.toUpperCase()}. A company must be suspended before it can be deleted. Would you like to suspend this company now?`}
        confirmLabel="Suspend Company"
        cancelLabel="Cancel"
        variant="warning"
        isLoading={status.isPending}
        onConfirm={async () => {
          try {
            await status.mutateAsync();
            appToast.success(`"${tenant.name}" has been suspended. You can now delete the company.`);
            setSuspendPromptModal(false);
            setDeleteConfirm(true);
          } catch (error) {
            appToast.error(getErrorMessage(error, 'Unable to suspend company.'));
          }
        }}
        onCancel={() => setSuspendPromptModal(false)}
      />

      {/* Confirm Permanent Deletion */}
      <ConfirmDialog
        isOpen={deleteConfirm}
        title={`Delete "${tenant.name}"?`}
        message="Are you sure you want to permanently delete this company? All tenant data, configurations, and user accounts will be permanently removed. This action cannot be undone."
        confirmLabel="Delete Company"
        cancelLabel="Cancel"
        variant="danger"
        isLoading={deleteMutation.isPending}
        onConfirm={async () => {
          try {
            await deleteMutation.mutateAsync();
            appToast.success(`Company "${tenant.name}" was permanently deleted.`);
            setDeleteConfirm(false);
            navigate('/super-admin/tenants');
          } catch (error) {
            appToast.error(getErrorMessage(error, 'Unable to delete company.'));
          }
        }}
        onCancel={() => setDeleteConfirm(false)}
      />

      {/* Edit Company Modal */}
      <Modal isOpen={editingCompany} title="Edit company details" onClose={() => setEditingCompany(false)}>
        <form
          className="space-y-4"
          onSubmit={editForm.handleSubmit(async (values) => {
            const trimmedName = values.name.trim().toLowerCase();
            const existingName = (query.data?.tenants ?? []).some(
              (t) => t.id !== tenantId && t.name.trim().toLowerCase() === trimmedName,
            );
            if (existingName) {
              editForm.setError('name', {
                type: 'validate',
                message: 'A company with this name already exists.',
              });
              appToast.error('A company with this name already exists.');
              return;
            }

            const trimmedSubdomain = values.subdomain.trim().toLowerCase();
            const existingSubdomain = (query.data?.tenants ?? []).some(
              (t) => t.id !== tenantId && t.subdomain.trim().toLowerCase() === trimmedSubdomain,
            );
            if (existingSubdomain) {
              editForm.setError('subdomain', {
                type: 'validate',
                message: 'Subdomain is already in use.',
              });
              appToast.error('Subdomain is already in use.');
              return;
            }

            try {
              await updateCompany.mutateAsync(values);
              appToast.success('Company details updated.');
              setEditingCompany(false);
            } catch (error) {
              const message = getErrorMessage(error, 'Unable to update company.');
              if (
                message.toLowerCase().includes('company') ||
                message.toLowerCase().includes('name already exists') ||
                message.toLowerCase().includes('name is already in use')
              ) {
                editForm.setError('name', { type: 'validate', message });
              } else if (message.toLowerCase().includes('subdomain')) {
                editForm.setError('subdomain', { type: 'validate', message });
              }
              appToast.error(message);
            }
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {(['name', 'subdomain', 'ownerEmail', 'contactName', 'country', 'adminName', 'adminEmail'] as const).map(
              (field) => (
                <FormField
                  key={field}
                  label={field
                    .replace(/([A-Z])/g, ' $1')
                    .replace(/^./, (string) => string.toUpperCase())}
                  error={editForm.formState.errors[field]?.message}
                >
                  <TextInput {...editForm.register(field)} />
                </FormField>
              ),
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditingCompany(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={updateCompany.isPending}>
              Save Company
            </Button>
          </div>
        </form>
      </Modal>

      {/* Invoice Preview Modal */}
      <Modal
        isOpen={previewInvoiceModal}
        title={`Invoice: ${tenant.onboarding?.invoice?.invoiceNumber || 'Subscription Invoice'}`}
        onClose={() => setPreviewInvoiceModal(false)}
      >
        {tenant.onboarding?.invoice ? (
          <div className="space-y-4 text-sm">
            {tenant.onboarding.invoice.isOutdated && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 flex items-center gap-2">
                <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                <span>
                  <strong>Invoice Outdated:</strong> Tenant configuration has changed since this invoice was generated. Please close and click <strong>Generate Updated Invoice</strong> before sending.
                </span>
              </div>
            )}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="min-w-0">
                  <strong className="text-base font-bold text-slate-900">{tenant.name}</strong>
                  <p className="truncate text-xs text-slate-500">{tenant.subdomain}.vyro.cloud</p>
                </div>
                <StatusBadge status={tenant.onboarding.invoice.status} />
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-slate-500">Invoice Number:</span>{' '}
                  <strong className="text-slate-900 font-mono">{tenant.onboarding.invoice.invoiceNumber}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Issue Date:</span>{' '}
                  <span className="text-slate-900">{tenant.onboarding.invoice.issueDate}</span>
                </div>
                <div>
                  <span className="text-slate-500">Due Date:</span>{' '}
                  <span className="text-slate-900">{tenant.onboarding.invoice.dueDate}</span>
                </div>
                <div>
                  <span className="text-slate-500">Billing Term:</span>{' '}
                  <span className="capitalize text-slate-900">{tenant.onboarding.invoice.billingCycle}</span>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4 space-y-2">
              <div className="flex justify-between text-xs text-slate-600">
                <span>Base Subscription ({tenant.onboarding.invoice.planName}):</span>
                <span>{tenant.onboarding.invoice.currency} {tenant.onboarding.invoice.basePrice.toFixed(2)}</span>
              </div>
              {tenant.onboarding.invoice.discountAmount > 0 && (
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>Promotional Discount:</span>
                  <span>-{tenant.onboarding.invoice.currency} {tenant.onboarding.invoice.discountAmount.toFixed(2)}</span>
                </div>
              )}
              {tenant.onboarding.invoice.additionalCharges > 0 && (
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Additional Setup Charges:</span>
                  <span>+{tenant.onboarding.invoice.currency} {tenant.onboarding.invoice.additionalCharges.toFixed(2)}</span>
                </div>
              )}
              {tenant.onboarding.invoice.taxAmount > 0 && (
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Taxes ({tenant.onboarding.invoice.taxRatePercent}%):</span>
                  <span>+{tenant.onboarding.invoice.currency} {tenant.onboarding.invoice.taxAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-base text-blue-900">
                <span>Total Payable:</span>
                <span>{tenant.onboarding.invoice.currency} {tenant.onboarding.invoice.totalAmount.toFixed(2)}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <div className="font-semibold text-slate-900 mb-1">Payment Instructions</div>
              <p className="whitespace-pre-line text-slate-600">{tenant.onboarding.invoice.paymentInstructions}</p>
            </div>

            <div className="flex justify-between items-center pt-2">
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Download size={14} />}
                  onClick={() => tenantInvoicePdfService.downloadInvoiceFile(tenant)}
                >
                  Download File
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Printer size={14} />}
                  onClick={() => tenantInvoicePdfService.previewAndPrint(tenant)}
                >
                  Print PDF
                </Button>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<Send size={14} />}
                  isLoading={sendInvoiceEmail.isPending}
                  disabled={Boolean(tenant.onboarding.invoice.isOutdated)}
                  onClick={async () => {
                    await handleSendInvoiceEmail();
                    setPreviewInvoiceModal(false);
                  }}
                  title={tenant.onboarding.invoice.isOutdated ? 'Cannot send an outdated invoice' : undefined}
                >
                  Send to {tenant.admin.email}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setPreviewInvoiceModal(false)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Invoice not yet generated.</p>
        )}
      </Modal>

      {/* Record Payment Modal */}
      <Modal isOpen={issuedCredentials !== null} title="Company administrator sign-in" onClose={() => setIssuedCredentials(null)}>
        {issuedCredentials && (
          <div className="space-y-4">
            {issuedCredentials.emailedTo && (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                A password setup link was emailed to <strong>{issuedCredentials.emailedTo}</strong> (valid 72 hours).
                The details below are a backup if the email does not arrive.
              </p>
            )}
            <p className="text-sm text-slate-600">
              Give these sign-in details to the company administrator. The password is shown
              <strong> only once</strong>; ask the administrator to change it after the first sign-in (Security page).
            </p>
            <dl className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Sign-in page</dt><dd className="font-mono">{TENANT_ADMIN_SIGN_IN_URL}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Email</dt><dd className="font-mono">{issuedCredentials.email}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">Temporary password</dt><dd className="font-mono select-all">{issuedCredentials.temporaryPassword}</dd></div>
            </dl>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => {
                void navigator.clipboard.writeText(`Sign-in: ${TENANT_ADMIN_SIGN_IN_URL}\nEmail: ${issuedCredentials.email}\nTemporary password: ${issuedCredentials.temporaryPassword}`);
                appToast.success('Sign-in details copied.');
              }}>Copy details</Button>
              <Button variant="primary" onClick={() => setIssuedCredentials(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={recordPaymentModal} title="Record &amp; Confirm Payment" onClose={() => setRecordPaymentModal(false)}>
        <form className="space-y-4" onSubmit={handleConfirmPayment}>
          <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-xs text-blue-800">
            <strong>Invoice Balance Due:</strong>{' '}
            {tenant.onboarding?.invoice?.currency || tenant.revenue.currency}{' '}
            {(tenant.onboarding?.invoice?.totalAmount ?? tenant.revenue.amount).toFixed(2)}
          </div>

          <FormField label="Amount Paid" error={paymentForm.formState.errors.paidAmount?.message}>
            <TextInput
              type="number"
              step="0.01"
              min={0.01}
              {...paymentForm.register('paidAmount', { valueAsNumber: true })}
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Payment Method" error={paymentForm.formState.errors.paymentMethod?.message}>
              <Select
                {...paymentForm.register('paymentMethod')}
                options={[
                  { value: 'Bank Transfer', label: 'Bank Transfer / Wire' },
                  { value: 'Credit Card', label: 'Credit Card' },
                  { value: 'Cheque', label: 'Company Cheque' },
                  { value: 'Cash', label: 'Cash Payment' },
                  { value: 'Online Gateway', label: 'Online Payment Gateway' },
                ]}
              />
            </FormField>

            <FormField label="Payment Date" error={paymentForm.formState.errors.paymentDate?.message}>
              <TextInput type="date" {...paymentForm.register('paymentDate')} />
            </FormField>
          </div>

          <FormField label="Transaction Reference / Receipt #" error={paymentForm.formState.errors.transactionReference?.message}>
            <TextInput placeholder="e.g. TXN-98471203 or Bank Wire Ref" {...paymentForm.register('transactionReference')} />
          </FormField>

          <FormField label="Audit Notes (Optional)" error={paymentForm.formState.errors.notes?.message}>
            <TextInput placeholder="e.g. Verified by finance team with bank slip" {...paymentForm.register('notes')} />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRecordPaymentModal(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={recordPayment.isPending}>
              Confirm Payment
            </Button>
          </div>
        </form>
      </Modal>

      {/* Activate Access Confirmation Dialog */}
      <ConfirmDialog
        isOpen={activateConfirmModal}
        title="Activate Tenant Access &amp; Send Setup Link"
        message={`Activate "${tenant.name}"? This will set company status to ACTIVE, unlock allowed ERP modules, set subscription start/expiry dates, and issue a secure single-use invitation to ${tenant.admin.email}.`}
        variant="primary"
        onConfirm={handleActivateAccess}
        onCancel={() => setActivateConfirmModal(false)}
      />
    </PageContainer>
  );
}

function Usage({ label, used, limit, remaining }: { label: string; used: number; limit: number; remaining?: number }) {
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <strong>
          {used} / {limit} {remaining !== undefined ? `(${remaining} remaining)` : ''}
        </strong>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-blue-600" style={{ width: usageBar(used, limit) }} />
      </div>
    </div>
  );
}
