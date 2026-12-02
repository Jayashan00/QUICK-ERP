import { RefreshCw } from 'lucide-react';
import { Button } from '@/shared/components/common/Button';
import { DateRangePicker } from '@/shared/components/forms/DateRangePicker';
import { dashboardPeriods } from '../utils/period';
import type { DashboardPeriod } from '../types/dashboard';

interface Props { id: string; period: DashboardPeriod; onPeriodChange: (period: DashboardPeriod) => void; range: { dateFrom: string; dateTo: string }; onRangeChange: (range: { dateFrom: string; dateTo: string }) => void; onRefresh: () => void | Promise<void>; refreshing: boolean; scopeLabel: string }
export function DashboardFilterBar({ id, period, onPeriodChange, range, onRangeChange, onRefresh, refreshing, scopeLabel }: Props) {
  return <div className="glass-card mb-6 flex flex-col justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:flex-wrap sm:items-center">
    <div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{scopeLabel}</p><p className="mt-0.5 text-xs text-slate-500">{range.dateFrom} to {range.dateTo}</p></div>
    <div className="flex flex-wrap items-center gap-2"><label className="sr-only" htmlFor={id}>Dashboard period</label><select id={id} value={period} onChange={event => onPeriodChange(event.target.value as DashboardPeriod)} className="h-9 max-w-full rounded-xl border border-slate-200/80 bg-white/80 px-3 text-sm font-medium text-slate-700 shadow-2xs focus-visible:outline-[#6d28d9]">{dashboardPeriods.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      <Button variant="secondary" className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white" disabled={refreshing} isLoading={refreshing} onClick={() => void onRefresh()} leftIcon={<RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />}>Refresh</Button>
    </div>
    {period === 'custom' && <DateRangePicker startDate={range.dateFrom} endDate={range.dateTo} onStartDateChange={dateFrom => onRangeChange({ ...range, dateFrom })} onEndDateChange={dateTo => onRangeChange({ ...range, dateTo })} />}
  </div>;
}
