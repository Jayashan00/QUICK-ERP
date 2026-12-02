import { formatDate } from '@/shared/utils/formatters';
import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { TenantLink as Link } from '@/core/routing';
import { BarChart3, TrendingDown, TrendingUp } from 'lucide-react';
import { useBranch } from '@/core/branch/branch-context';
import { useTenant } from '@/core/tenant/tenant-context';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { usePosCurrency } from '@/features/pos/posCurrency';
import { isBackendEnabled } from '@/core/persistence/backendSession';
import { persistenceBridge } from '@/core/persistence/persistenceBridge';
import { appToast } from '@/shared/utils/toast';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { SummaryCard } from '@/shared/components/cards/SummaryCard';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { Skeleton } from '@/shared/components/feedback/Skeleton';
import { DashboardChartCard } from './DashboardChartCard';
import { DashboardFilterBar } from './DashboardFilterBar';
import { dashboardLinkClass } from './DashboardOperationalWidgets';
import { useModuleDashboard } from '../hooks/useModuleDashboard';
import { periodRange } from '../utils/period';
import type { DashboardPeriod } from '../types/dashboard';
import type { DashboardModule, ModuleDashboardOverview } from '../types/moduleDashboard';

const metricIconColors = [
  'bg-[#6d28d9]',
  'bg-[#2563eb]',
  'bg-[#00b85c]',
  'bg-[#f97316]',
  'bg-[#7c3aed]',
  'bg-[#0891b2]',
];

const moduleDashboardTitles: Record<DashboardModule, string> = {
  crm: 'CRM Overview', sales: 'Sales Dashboard', purchases: 'Purchasing Dashboard', inventory: 'Inventory & Stock',
  finance: 'Finance & Accounting', hr: 'HR & Payroll', projects: 'Project Overview', pos: 'POS Analytics',
  documents: 'Document Overview', support: 'Support Overview', reports: 'Business Snapshot',
};
export function ModuleDashboardPanel({ module, after, showWorkflow = true }: { module: DashboardModule; after?: (overview: ModuleDashboardOverview) => ReactNode; showWorkflow?: boolean }) {
  const { currentBranch } = useBranch(); const { currentTenant } = useTenant();
  const [period, setPeriod] = useState<DashboardPeriod>('month');
  const [custom, setCustom] = useState(() => periodRange('month'));
  const range = period === 'custom' ? custom : periodRange(period, new Date(), currentTenant?.id);
  const query = useModuleDashboard(module, range);
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const tenantCurrency = useTenantCurrency();
  const posCurrency = usePosCurrency(currentTenant?.id ?? '', currentBranch?.id ?? '');
  const { formatMoney, currencyCode } = module === 'pos' ? posCurrency : tenantCurrency;
  const data = query.data;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (isBackendEnabled()) {
        await persistenceBridge.sync().catch(() => undefined);
      }
      await queryClient.invalidateQueries();
      await query.refetch();
      appToast.success('Dashboard refreshed.');
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to refresh dashboard.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const formatMetricValue = (metric: NonNullable<typeof data>['metrics'][number]) => {
    if (metric.format === 'percent') return `${metric.value.toFixed(1)}%`;
    if (metric.format !== 'currency') return metric.value.toLocaleString();
    if (module === 'pos' || !metric.currencyAmounts) return formatMoney(metric.value);
    let total = 0;
    for (const item of metric.currencyAmounts) {
      const converted = tenantCurrency.convertToBaseAmount(item.amount, item.currency);
      if (converted === null) return tenantCurrency.isLoading ? 'Converting…' : 'Rate unavailable';
      total += converted;
    }
    return tenantCurrency.formatWholeMoneyInCurrency(total, tenantCurrency.currencyCode);
  };
  return <div className="min-w-0 space-y-6">
    <DashboardFilterBar id={`${module}-dashboard-period`} period={period} onPeriodChange={setPeriod} range={range} onRangeChange={setCustom} refreshing={query.isFetching || isRefreshing} onRefresh={handleRefresh} scopeLabel={`${currentTenant?.name ?? 'Company'} / ${currentBranch?.name ?? 'Active branch'}`} />
    {query.isLoading ? <div role="status" aria-label={`Loading ${moduleDashboardTitles[module]}`} className="space-y-6"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map(index => <Skeleton key={index} height={144} />)}</div><div className="grid gap-6 lg:grid-cols-2"><Skeleton height={340} /><Skeleton height={340} /></div></div> : query.isError ? <ErrorState message={query.error instanceof Error ? query.error.message : 'Unable to load module analytics.'} onRetry={() => void query.refetch()} /> : !data || !data.metrics.length && !data.charts.length && !data.lists.length ? <EmptyState title="No overview available" message="Select a permitted branch. Overview sections appear according to your module permissions." /> : <div className="space-y-6" aria-busy={query.isFetching}>
      <div className={`grid gap-4 sm:grid-cols-2 ${data.metrics.length <= 4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {data.metrics.slice(0, 6).map((metric, index) => {
          const iconBg = metricIconColors[index % metricIconColors.length];
          const card = (
            <div className="glass-card flex h-full items-start gap-4 rounded-2xl p-5 transition-all hover:shadow-md">
              <div className={`flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-sm ${iconBg}`}>
                <BarChart3 size={22} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  {metric.label}
                </span>
                <p className="mt-1 truncate text-xl font-bold text-slate-900" title={formatMetricValue(metric)}>
                  {formatMetricValue(metric)}
                </p>
                {metric.change ? (
                  <div className={`mt-1.5 flex items-center gap-1 text-xs font-medium ${metric.change.trend === 'down' ? 'text-red-600' : metric.change.trend === 'neutral' ? 'text-slate-500' : 'text-[#00a854]'}`}>
                    {metric.change.trend === 'down' ? <TrendingDown size={13} aria-hidden="true" /> : <TrendingUp size={13} aria-hidden="true" />}
                    <span className="truncate">{metric.change.value}{metric.change.label ? ` ${metric.change.label}` : ''}</span>
                  </div>
                ) : metric.description ? (
                  <p className="mt-1.5 truncate text-xs text-slate-500">{metric.description}</p>
                ) : null}
              </div>
            </div>
          );
          return metric.to ? (
            <Link key={metric.label} to={metric.to} className="min-w-0 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6d28d9]">
              {card}
            </Link>
          ) : (
            <div key={metric.label} className="min-w-0">{card}</div>
          );
        })}
      </div>
      <div className="grid min-w-0 gap-6 lg:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">{data.charts.map(chart => <DashboardChartCard key={chart.id} title={chart.title} subtitle={chart.subtitle} data={chart.data} kind={chart.kind} currency={chart.currency ? currencyCode : undefined} valueFormatter={chart.currency ? formatMoney : undefined} primaryLabel={chart.primaryLabel} secondaryLabel={chart.secondaryLabel} className={chart.wide ? 'lg:col-span-2' : undefined} emptyMessage={chart.emptyMessage} action={chart.to && <Link className={dashboardLinkClass} to={chart.to}>{chart.actionLabel ?? 'View All'}</Link>} />)}</div>
      <div className="grid min-w-0 gap-6 lg:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">{data.lists.map(list => <SummaryCard key={list.title} title={list.title} subtitle={list.subtitle} className={list.wide ? 'lg:col-span-2' : undefined} action={list.to && <Link className={dashboardLinkClass} to={list.to}>View All</Link>}>
        {list.records.length ? <ul className="divide-y divide-slate-100">{list.records.map(row => <li key={row.id} className="py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1">{row.to ? <Link className={`${dashboardLinkClass} break-words`} to={row.to}>{row.title}</Link> : <p className="text-sm font-semibold text-slate-900">{row.title}</p>}{row.description && <p className="mt-1 break-words text-xs leading-5 text-slate-500">{row.description}</p>}{row.date && <time dateTime={row.date} className="mt-1 block text-xs text-slate-500">{formatDate(row.date.length === 10 ? `${row.date}T00:00:00` : row.date)}</time>}</div><div className="shrink-0 text-right">{row.amount !== undefined && <p className="mb-1 text-sm font-semibold text-slate-900">{row.currency && module !== 'pos' ? tenantCurrency.formatWholeMoneyInCurrency(row.amount, row.currency) : formatMoney(row.amount)}</p>}{row.status && <StatusBadge status={row.status} />}</div></div></li>)}</ul> : <EmptyState title="No records" message={list.emptyMessage} />}
      </SummaryCard>)}</div>
      {after?.(data)}
      {showWorkflow && data.workflow.length > 0 && <SummaryCard title={`${moduleDashboardTitles[module]} Workflow`} subtitle={data.workflowDescription ?? 'Continue to your permitted workspaces'}><nav aria-label={`${module} workflow`} className="flex flex-wrap gap-2">{data.workflow.map(item => <Link key={item.to} to={item.to} className="inline-flex min-h-10 items-center rounded-xl border border-slate-200/80 bg-white/80 px-3.5 text-sm font-semibold text-slate-700 shadow-2xs transition-colors hover:border-purple-200 hover:bg-purple-50/70 hover:text-[#6d28d9] focus-visible:outline-[#6d28d9]">{item.label}</Link>)}</nav></SummaryCard>}
    </div>}
  </div>;
}
export function ModuleDashboardPage({ module, showWorkflow = true }: { module: DashboardModule; showWorkflow?: boolean }) {
  return <PageContainer><PageHeader title={moduleDashboardTitles[module]} description="Business activity for your active branch. Charts use the selected period; balances and pending work show current state." /><ModuleDashboardPanel module={module} showWorkflow={showWorkflow} /></PageContainer>;
}
