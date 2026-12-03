import { formatDateTime } from '@/shared/utils/formatters';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { TenantLink as Link } from '@/core/routing';
import { RefreshCw, CircleDollarSign, ShoppingCart, Users, Boxes, ClipboardCheck, Target, BriefcaseBusiness, TrendingUp, TrendingDown } from 'lucide-react';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { SummaryCard } from '@/shared/components/cards/SummaryCard';
import { Button } from '@/shared/components/common/Button';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import { DateRangePicker } from '@/shared/components/forms/DateRangePicker';
import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { Skeleton } from '@/shared/components/feedback/Skeleton';
import { useAuth } from '@/core/auth/auth-context';
import { useBranch } from '@/core/branch/branch-context';
import { useTenant } from '@/core/tenant/tenant-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { isBackendEnabled } from '@/core/persistence/backendSession';
import { persistenceBridge } from '@/core/persistence/persistenceBridge';
import { appToast } from '@/shared/utils/toast';
import { useDashboard } from '../hooks/useDashboard';
import { DashboardChartCard } from '../components/DashboardChartCard';
import { DashboardApprovals, DashboardAttention, DashboardTransactions, dashboardLinkClass } from '../components/DashboardOperationalWidgets';
import { dashboardPeriods, periodRange } from '../utils/period';
import type { DashboardPeriod } from '../types/dashboard';

const icons = { revenue: CircleDollarSign, pos: ShoppingCart, orders: ShoppingCart, customers: Users, receivables: CircleDollarSign, stock: Boxes, approvals: ClipboardCheck, employees: Users, projects: BriefcaseBusiness, leads: Users, opportunities: Target };
const metricColors: Record<string, string> = {
  revenue: 'bg-[#6d28d9]',
  pos: 'bg-[#00b85c]',
  orders: 'bg-[#7c3aed]',
  customers: 'bg-[#0284c7]',
  receivables: 'bg-[#f97316]',
  stock: 'bg-[#e11d48]',
  approvals: 'bg-[#6d28d9]',
};
export function DashboardPage() {
  const { user } = useAuth(); const { currentBranch } = useBranch(); const { currentTenant } = useTenant(); const { hasPermission, hasAllPermissions } = usePermissions();
  const [period, setPeriod] = useState<DashboardPeriod>('month');
  const [custom, setCustom] = useState(() => periodRange('month'));
  const query = useDashboard(period, custom);
  const { data, isLoading, error, refetch, isFetching } = query;
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { formatMoney, currencyCode } = useTenantCurrency();
  const range = period === 'custom' ? custom : periodRange(period, new Date(), currentTenant?.id);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (isBackendEnabled()) {
        await persistenceBridge.sync().catch(() => undefined);
      }
      await queryClient.invalidateQueries();
      await refetch();
      appToast.success('Dashboard refreshed.');
    } catch (err) {
      appToast.error(err instanceof Error ? err.message : 'Unable to refresh dashboard.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const link = (to: string, label: string, permission: string) => hasPermission(permission) ? <Link to={to} className={dashboardLinkClass}>{label}</Link> : undefined;
  const canApprove = [['sales.view', 'quotation.approve'], ['purchase.view', 'purchase.approve'], ['finance.expenses.view', 'finance.expenses.approve'], ['finance.journals.view', 'finance.journals.approve'], ['hr.leave.view', 'hr.leave.approve'], ['hr.attendance.view', 'hr.attendance.approve'], ['hr.payroll.view', 'hr.payroll.approve'], ['projects.timesheets.view', 'projects.timesheets.approve'], ['projects.expenses.view', 'projects.expenses.approve'], ['inventory.view', 'inventory.adjustments.view', 'stock.approve'], ['pos.view', 'pos.shift.approve']].some(hasAllPermissions);
  return <PageContainer>
    <PageHeader title={`Welcome back, ${user?.name ?? 'User'}`} description={`${currentTenant?.name ?? 'Company'} overview for ${currentBranch?.name ?? 'your active branch'} · ${range.dateFrom} to ${range.dateTo}`} actions={<>
      <label htmlFor="dashboard-period" className="sr-only">Dashboard period</label>
      <select id="dashboard-period" value={period} onChange={event => setPeriod(event.target.value as DashboardPeriod)} className="h-9 rounded-xl border border-white/80 bg-white/80 px-3 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-md focus-visible:outline-purple-600">{dashboardPeriods.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      {hasPermission('sales.view') && (
        <Link to="/sales/invoices" className="hidden h-9 items-center gap-1.5 rounded-xl border border-white/80 bg-white/75 px-3.5 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-md transition-all hover:border-purple-300 hover:bg-white hover:text-[#6d28d9] sm:inline-flex">
          <CircleDollarSign size={14} aria-hidden="true" />
          Invoices
        </Link>
      )}
      {hasPermission('pos.view') && (
        <Link to="/pos/terminal" className="hidden h-9 items-center gap-1.5 rounded-xl border border-white/80 bg-white/75 px-3.5 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-md transition-all hover:border-purple-300 hover:bg-white hover:text-[#6d28d9] sm:inline-flex">
          <ShoppingCart size={14} aria-hidden="true" />
          POS
        </Link>
      )}
      <Button variant="secondary" onClick={() => void handleRefresh()} disabled={isFetching || isRefreshing} isLoading={isRefreshing} className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white" leftIcon={<RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />}>Refresh</Button>
    </>} />
    {period === 'custom' && (
      <div className="glass-card mb-6 flex w-full rounded-2xl p-3 sm:inline-flex sm:w-auto">
        <DateRangePicker startDate={custom.dateFrom} endDate={custom.dateTo} onStartDateChange={dateFrom => setCustom(value => ({ ...value, dateFrom }))} onEndDateChange={dateTo => setCustom(value => ({ ...value, dateTo }))} />
      </div>
    )}
    {isLoading ? <div role="status" aria-label="Loading dashboard" className="space-y-6"><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} height={128} />)}</div><div className="grid gap-6 lg:grid-cols-2"><Skeleton height={340} /><Skeleton height={340} /><Skeleton height={280} /><Skeleton height={280} /></div></div> : error ? <ErrorState message={error instanceof Error ? error.message : 'Unable to load the dashboard.'} onRetry={() => void refetch()} /> : !data ? <EmptyState title="No dashboard data" message="Select an available tenant branch to view your dashboard." /> : <div className="space-y-6" aria-busy={isFetching}>
      {data.errors.length > 0 && <ErrorState message={`Some sections could not load: ${data.errors.join(', ')}.`} onRetry={() => void refetch()} />}
      {data.metrics.length > 0 ? (
        <div className={`grid gap-4 sm:grid-cols-2 ${data.metrics.length <= 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
          {data.metrics.map(metric => {
            const Icon = icons[metric.key as keyof typeof icons] ?? ClipboardCheck;
            const iconBg = metricColors[metric.key] ?? 'bg-[#6d28d9]';
            const displayValue = metric.currency ? formatMoney(metric.value) : metric.value.toLocaleString();
            return (
              <div key={metric.key} className="glass-card flex items-start gap-4 rounded-2xl p-5">
                <div className={`flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-sm ${iconBg}`}>
                  <Icon size={22} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    {metric.label}
                  </span>
                  <div className="mt-1 truncate text-2xl font-bold tracking-tight text-slate-900">
                    {displayValue}
                  </div>
                  {metric.change ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      {metric.change.trend === 'up' && <TrendingUp size={13} className="text-emerald-600" />}
                      {metric.change.trend === 'down' && <TrendingDown size={13} className="text-rose-600" />}
                      <span
                        className={
                          metric.change.trend === 'up'
                            ? 'font-semibold text-emerald-700'
                            : metric.change.trend === 'down'
                              ? 'font-semibold text-rose-700'
                              : 'font-semibold text-slate-600'
                        }
                      >
                        {metric.change.value}
                      </span>
                      {metric.change.label && <span className="text-slate-500">{metric.change.label}</span>}
                    </div>
                  ) : metric.description ? (
                    <div className="mt-2 truncate text-xs font-medium text-slate-600">{metric.description}</div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : !data.errors.length && !canApprove && !data.finance && !data.attendance && !data.pipeline && !data.projects && !data.pos && !data.activity && <EmptyState title="No dashboard widgets available" message="Your permissions do not provide access to operational dashboard data." />}
      {(data.revenue || data.branches) && (
        <div className="grid min-w-0 gap-6 lg:grid-cols-12 [&>*]:min-w-0">
          {data.revenue && <DashboardChartCard title="Revenue Trend" subtitle="Invoiced sales · selected period" data={data.revenue} kind="area" currency={currencyCode} valueFormatter={formatMoney} className={data.branches ? 'lg:col-span-7' : 'lg:col-span-12'} emptyMessage="No sales recorded for this period." />}
          {data.branches && <DashboardChartCard title="Revenue by Branch" subtitle="Company comparison · permitted branches only" data={data.branches} currency={currencyCode} valueFormatter={formatMoney} className={data.revenue ? 'lg:col-span-5' : 'lg:col-span-12'} emptyMessage="No sales recorded across permitted branches for this period." />}
        </div>
      )}
      <div className="grid min-w-0 gap-6 lg:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
        {data.pipeline && <DashboardChartCard title="CRM & Sales Pipeline" subtitle="New leads / quotations in period; open opportunities now" data={data.pipeline} action={link('/crm/opportunities', 'View Opportunities', 'crm.opportunities.view')} />}
        {data.followUps && <DashboardAttention title="Follow-ups Due" items={data.followUps} />}
        {data.stock && <DashboardChartCard title="Inventory Health" subtitle="Current product / location stock balances" kind="donut" data={data.stock} action={link('/inventory/stocks', 'View Inventory', 'inventory.stock.view')} />}
        {data.finance && <DashboardChartCard title="Finance Overview" subtitle="Current outstanding balances from Accounting" data={data.finance} currency={currencyCode} valueFormatter={formatMoney} action={link('/finance/dashboard', 'View Accounting', 'finance.reports.view')} />}
        {canApprove && <DashboardApprovals items={data.approvals} count={data.approvalCount} />}
        {data.lowStock && <SummaryCard title="Low Stock Alerts" subtitle="Up to 5 product / location balances" action={link('/inventory/reorder', 'View Low Stock', 'inventory.stock.view')}>
          {data.lowStock.length ? <ul className="divide-y divide-slate-100">{data.lowStock.map(row => <li key={row.id} className="py-3"><Link to={row.to} className={dashboardLinkClass}>{row.product}</Link><p className="mt-1 text-xs text-slate-500">{row.sku} · {row.location}</p><p className="mt-2 text-sm text-slate-700">Available <strong>{row.available}</strong> · Low stock level <strong>{row.minimum}</strong></p></li>)}</ul> : <EmptyState title="Stock is healthy" message="No low stock items." />}
        </SummaryCard>}
        {data.sales && <div className="min-w-0 lg:col-span-2"><DashboardTransactions title="Recent Sales" items={data.sales} to="/sales/invoices" formatMoney={formatMoney} /></div>}
        {data.metrics.length > 0 && <DashboardAttention items={data.alerts} />}
        {data.purchases && <div className="min-w-0 lg:col-span-2"><DashboardTransactions title="Recent Purchases" items={data.purchases} to="/purchases/orders" formatMoney={formatMoney} /></div>}
        {data.attendance && <DashboardChartCard title="Attendance Overview" subtitle="Attendance records in selected period" kind="donut" data={data.attendance} action={link('/hr/attendance', 'View Attendance', 'hr.attendance.view')} />}
        {data.projects && <SummaryCard title="Project Overview" subtitle="Current active and planned work" action={link('/projects/list', 'View Projects', 'projects.projects.view')}>
          {data.projects.length ? <ul className="space-y-4">{data.projects.map(row => <li key={row.id}><div className="flex flex-wrap justify-between gap-2"><Link className={dashboardLinkClass} to={row.to}>{row.name}</Link><StatusBadge status={row.status} /></div>{row.progress !== undefined && <div className="mt-2"><div className="mb-1 text-xs text-slate-500">{row.progress}% of tasks completed</div><progress value={row.progress} max={100} aria-label={`${row.name} task completion`} className="h-2 w-full accent-blue-600" /></div>}</li>)}</ul> : <EmptyState title="No active projects" message="No planned or active projects in this branch." />}
        </SummaryCard>}
        {data.pos && <SummaryCard title="POS & Store" subtitle="Selected period and current shifts" action={link('/pos/terminal', 'Open POS', 'pos.view')}><dl className="space-y-3">{data.pos.map(row => <div className="flex justify-between gap-3 text-sm" key={row.label}><dt className="text-slate-500">{row.label}</dt><dd className="font-semibold text-slate-900">{['Average sale', 'cash tender', 'card tender'].includes(row.label) ? formatMoney(row.value) : row.value.toLocaleString()}</dd></div>)}</dl></SummaryCard>}
      </div>
      {data.activity && <SummaryCard title="Recent Activity" subtitle="Shared audit events for this branch and period" action={link('/audit', 'View Audit Logs', 'audit.view')}>
        {data.activity.length ? <ol className="divide-y divide-slate-100">{data.activity.map(row => <li key={row.id} className="flex flex-col justify-between gap-2 py-3 sm:flex-row"><div><p className="text-sm font-semibold text-slate-900">{row.action}</p><p className="mt-1 text-xs capitalize text-slate-500">{row.user} · {row.module}</p></div><time dateTime={row.time} className="shrink-0 text-xs text-slate-500">{formatDateTime(row.time)}</time></li>)}</ol> : <EmptyState title="No recent activity" message="No visible audit events for this branch and period." />}
      </SummaryCard>}
    </div>}
  </PageContainer>;
}
