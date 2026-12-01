import type { DashboardPeriod, DashboardTrend } from '../types/dashboard';
import { fiscalYearRange } from '@/features/settings/finance/accountingPeriodEnforcement';
import { calendarDateKey, getDisplayPreferences } from '@/shared/utils/formatters';
export const dashboardPeriods: { value: DashboardPeriod; label: string }[] = [
  { value: 'today', label: 'Today' }, { value: 'week', label: 'This Week' }, { value: 'month', label: 'This Month' },
  { value: 'quarter', label: 'This Quarter' }, { value: 'year', label: 'This Year' }, { value: 'custom', label: 'Custom Range' },
];
export const dateKey = calendarDateKey;
export function periodRange(period: DashboardPeriod, now = new Date(), tenantId?: string) {
  if (period === 'year' && tenantId) {
    const fiscal = fiscalYearRange(tenantId, now);
    return { dateFrom: fiscal.startDate, dateTo: dateKey(now) < fiscal.endDate ? dateKey(now) : fiscal.endDate };
  }
  const today = dateKey(now);
  const start = new Date(`${today}T00:00:00Z`);
  if (period === 'week') start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + (getDisplayPreferences().weekStartsOn === 'monday' ? 6 : 0)) % 7);
  if (period === 'month') start.setUTCDate(1);
  if (period === 'quarter') { start.setUTCDate(1); start.setUTCMonth(Math.floor(start.getUTCMonth() / 3) * 3); }
  if (period === 'year') { start.setUTCDate(1); start.setUTCMonth(0); }
  return { dateFrom: start.toISOString().slice(0, 10), dateTo: today };
}
export function previousRange(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((end - start) / 86400000) + 1;
  return { dateFrom: new Date(start - days * 86400000).toISOString().slice(0, 10), dateTo: new Date(start - 86400000).toISOString().slice(0, 10) };
}
export function trend(current: number, previous: number): DashboardTrend {
  return { value: previous === 0 ? current === 0 ? 'No change' : 'New activity' : `${((current - previous) / previous * 100).toFixed(1)}%`, trend: current > previous ? 'up' : current < previous ? 'down' : 'neutral', label: 'vs previous equal-length period' };
}
