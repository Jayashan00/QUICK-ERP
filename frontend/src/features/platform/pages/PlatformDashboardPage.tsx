import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Building,
  CreditCard,
  Headphones,
  Layers3,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Button } from '@/shared/components/common/Button';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { Skeleton } from '@/shared/components/feedback/Skeleton';
import { isBackendEnabled } from '@/core/persistence/backendSession';
import { persistenceBridge } from '@/core/persistence/persistenceBridge';
import { appToast } from '@/shared/utils/toast';
import { usePlatformFoundation, usePlatformSupport } from '@/features/platform/hooks/usePlatformFoundation';
import { PlatformDashboardCharts } from '@/features/platform/components/PlatformDashboardCharts';

export function PlatformDashboardPage() {
  const query = usePlatformFoundation();
  const support = usePlatformSupport();
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (isBackendEnabled()) {
        await persistenceBridge.sync().catch(() => undefined);
      }
      await queryClient.invalidateQueries();
      await Promise.all([query.refetch(), support.refetch()]);
      appToast.success('Platform dashboard refreshed.');
    } catch (err) {
      appToast.error(err instanceof Error ? err.message : 'Unable to refresh platform dashboard.');
    } finally {
      setIsRefreshing(false);
    }
  };

  if (query.error) {
    return (
      <PageContainer>
        <ErrorState message="Unable to load platform dashboard." onRetry={() => void query.refetch()} />
      </PageContainer>
    );
  }

  const tenants = query.data?.tenants ?? [];
  const auditEvents = query.data?.auditEvents ?? [];
  const tickets = support.data ?? [];

  const activeCount = tenants.filter((tenant) => tenant.status === 'active').length;
  const pendingCount = tenants.filter((tenant) => tenant.status === 'pending').length;
  const suspendedCount = tenants.filter((tenant) => tenant.status === 'suspended').length;
  const enabledAssignments = tenants.reduce((total, tenant) => total + tenant.enabledModules.length, 0);
  const openTicketsCount = tickets.filter((ticket) => !['resolved', 'closed'].includes(ticket.status)).length;
  const avgModules = tenants.length ? (enabledAssignments / tenants.length).toFixed(1) : '0';

  return (
    <PageContainer>
      <PageHeader
        title="Platform Control Center"
        description="Quick Solutions company provisioning, module access, resource limits and platform activity."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/super-admin/tenants"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/80 bg-white/75 px-3.5 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-md transition-all hover:border-blue-300 hover:bg-white hover:text-blue-700"
            >
              <Building size={14} aria-hidden="true" />
              Manage Tenants
            </Link>
            <Link
              to="/super-admin/payments"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/80 bg-white/75 px-3.5 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-md transition-all hover:border-blue-300 hover:bg-white hover:text-blue-700"
            >
              <CreditCard size={14} aria-hidden="true" />
              Payments
            </Link>
            <Button
              variant="secondary"
              onClick={() => void handleRefresh()}
              disabled={query.isFetching || support.isFetching || isRefreshing}
              isLoading={isRefreshing}
              className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white"
              leftIcon={<RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {query.isLoading ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton height={136} />
            <Skeleton height={136} />
            <Skeleton height={136} />
            <Skeleton height={136} />
          </div>
          <Skeleton height={280} />
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Link to="/super-admin/tenants" className="glass-card-interactive group flex items-start gap-4 rounded-2xl p-5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
                <Building size={22} />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Total Companies
                </span>
                <div className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
                  {tenants.length}
                </div>
                <div className="mt-2 flex items-center justify-between text-xs font-medium text-slate-600">
                  <span>{activeCount} active</span>
                  <ArrowRight size={14} className="text-[#6d28d9] transition-transform group-hover:translate-x-0.5" />
                </div>
              </div>
            </Link>

            <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
                <Activity size={22} />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Active / Pending / Suspended
                </span>
                <div className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
                  {activeCount} <span className="text-slate-400">/</span> {pendingCount}{' '}
                  <span className="text-slate-400">/</span> {suspendedCount}
                </div>
                <div className="mt-2 flex items-center gap-2 text-[11px] font-semibold">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-700">
                    {tenants.length ? Math.round((activeCount / tenants.length) * 100) : 0}% healthy
                  </span>
                  {suspendedCount > 0 && (
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-rose-700">
                      {suspendedCount} suspended
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#7c3aed] text-white shadow-sm">
                <Layers3 size={22} />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Module Assignments
                </span>
                <div className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
                  {enabledAssignments}
                </div>
                <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <Sparkles size={13} className="text-[#7c3aed]" aria-hidden="true" />
                  <span>{avgModules} avg / company</span>
                </div>
              </div>
            </div>

            <Link to="/super-admin/support" className="glass-card-interactive group flex items-start gap-4 rounded-2xl p-5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
                <Headphones size={22} />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Open Support Tickets
                </span>
                <div className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
                  {openTicketsCount}
                </div>
                <div className="mt-2 flex items-center justify-between text-xs font-medium text-slate-600">
                  <span>{tickets.length} total</span>
                  <ArrowRight size={14} className="text-[#6d28d9] transition-transform group-hover:translate-x-0.5" />
                </div>
              </div>
            </Link>
          </div>

          {/* Interactive Data Visualizations */}
          <PlatformDashboardCharts tenants={tenants} auditEvents={auditEvents} />

          {/* Company Configurations & Recent Platform Activity */}
          <div className="mt-6 grid gap-6 xl:grid-cols-2">
            <section className="glass-card rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900">Company configurations</h2>
                <Link
                  to="/super-admin/tenants"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800"
                >
                  View all <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>

              <div className="mt-4 space-y-3">
                {tenants.length === 0 ? (
                  <p className="py-6 text-center text-sm font-medium text-slate-600">No companies provisioned yet.</p>
                ) : (
                  tenants.map((tenant) => {
                    const userPct = tenant.limits.maxUsers
                      ? Math.min(100, Math.round((tenant.usage.currentUsers / tenant.limits.maxUsers) * 100))
                      : 0;
                    const branchPct = tenant.limits.maxBranches
                      ? Math.min(100, Math.round((tenant.usage.currentBranches / tenant.limits.maxBranches) * 100))
                      : 0;

                    return (
                      <Link
                        key={tenant.id}
                        to={`/super-admin/tenants/${tenant.id}`}
                        className="glass-card-interactive block rounded-xl p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="flex size-8 items-center justify-center rounded-lg bg-blue-600/12 text-xs font-bold text-blue-700">
                              {tenant.name.slice(0, 2).toUpperCase()}
                            </span>
                            <div>
                              <strong className="text-sm font-semibold text-slate-900">{tenant.name}</strong>
                              <div className="text-xs font-medium text-slate-600">
                                {tenant.enabledModules.length} modules ·{' '}
                                <span className="capitalize">{tenant.subscription?.plan ?? 'custom'}</span>
                              </div>
                            </div>
                          </div>
                          <StatusBadge status={tenant.status} />
                        </div>

                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <div>
                            <div className="mb-1 flex justify-between text-xs font-medium text-slate-700">
                              <span>Users</span>
                              <span className="font-semibold text-slate-900">
                                {tenant.usage.currentUsers}/{tenant.limits.maxUsers}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-purple-500 transition-all"
                                style={{ width: `${userPct}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 flex justify-between text-xs font-medium text-slate-700">
                              <span>Branches</span>
                              <span className="font-semibold text-slate-900">
                                {tenant.usage.currentBranches}/{tenant.limits.maxBranches}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 transition-all"
                                style={{ width: `${branchPct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </section>

            <section className="glass-card rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900">Recent platform activity</h2>
                <Link
                  to="/super-admin/audit-logs"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800"
                >
                  Audit logs <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>

              <div className="mt-4 space-y-3">
                {auditEvents.length === 0 ? (
                  <p className="py-6 text-center text-sm font-medium text-slate-600">No recent activity recorded.</p>
                ) : (
                  auditEvents.slice(0, 6).map((event) => (
                    <div
                      key={event.id}
                      className="flex items-start gap-3 rounded-xl border border-slate-200/70 bg-white/75 px-3.5 py-3 shadow-2xs transition-colors hover:bg-white"
                    >
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-blue-600 ring-4 ring-blue-500/15" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-sm font-semibold text-slate-900">{event.action}</strong>
                          <span className="text-xs font-medium text-slate-600">
                            {new Date(event.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs font-medium text-slate-700">{event.reference}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </PageContainer>
  );
}
