import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Layers3, PieChart as PieChartIcon, Users } from 'lucide-react';
import type { PlatformAuditEvent, PlatformTenant } from '@/features/platform/types/platform';

interface PlatformDashboardChartsProps {
  tenants: PlatformTenant[];
  auditEvents: PlatformAuditEvent[];
}

const STATUS_COLORS: Record<string, string> = {
  Active: '#00b85c',
  Pending: '#f59e0b',
  Suspended: '#ef4444',
  Expired: '#64748b',
};

const MODULE_COLORS = ['#7045c2', '#8b5cf6', '#6366f1', '#0ea5e9', '#10b981', '#f59e0b'];

const tooltipStyle = {
  backgroundColor: 'rgba(255, 255, 255, 0.94)',
  backdropFilter: 'blur(12px)',
  borderRadius: '12px',
  border: '1px solid rgba(226, 232, 240, 0.9)',
  boxShadow: '0 12px 28px -8px rgba(15, 23, 42, 0.16)',
  fontSize: '12px',
  color: '#0f172a',
};

function formatModuleLabel(moduleKey: string): string {
  return moduleKey
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * Interactive glassmorphic analytics charts for the Super Admin Platform Control Center.
 */
export function PlatformDashboardCharts({ tenants, auditEvents }: PlatformDashboardChartsProps) {
  const statusData = useMemo(() => {
    const counts = {
      Active: tenants.filter((t) => t.status === 'active').length,
      Pending: tenants.filter((t) => t.status === 'pending').length,
      Suspended: tenants.filter((t) => t.status === 'suspended').length,
      Expired: tenants.filter((t) => t.status === 'expired').length,
    };
    return Object.entries(counts)
      .filter(([, value]) => value > 0)
      .map(([name, value]) => ({ name, value }));
  }, [tenants]);

  const capacityData = useMemo(
    () =>
      tenants.slice(0, 6).map((tenant) => ({
        name: tenant.name.length > 16 ? `${tenant.name.slice(0, 15)}…` : tenant.name,
        fullName: tenant.name,
        usedUsers: tenant.usage.currentUsers,
        maxUsers: tenant.limits.maxUsers,
        branches: tenant.usage.currentBranches,
      })),
    [tenants],
  );

  const moduleAdoptionData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tenant of tenants) {
      for (const mod of tenant.enabledModules) {
        counts.set(mod, (counts.get(mod) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([moduleKey, count]) => ({
        name: formatModuleLabel(moduleKey),
        tenants: count,
      }))
      .sort((a, b) => b.tenants - a.tenants)
      .slice(0, 6);
  }, [tenants]);

  const activityTrendData = useMemo(() => {
    const buckets = new Map<string, number>();
    const sorted = [...auditEvents].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    for (const event of sorted) {
      const date = new Date(event.createdAt);
      const label = Number.isNaN(date.getTime())
        ? 'Recent'
        : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      buckets.set(label, (buckets.get(label) ?? 0) + 1);
    }
    return Array.from(buckets.entries()).map(([date, events]) => ({ date, events }));
  }, [auditEvents]);

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-12">
      {/* User Capacity & Usage by Company */}
      <section className="glass-card rounded-2xl p-5 sm:p-6 lg:col-span-7">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-blue-500/12 text-blue-700">
              <Users size={16} aria-hidden="true" />
            </span>
            <h2 className="text-base font-semibold text-slate-900">Tenant Seat Utilization</h2>
          </div>
          <div className="hidden items-center gap-3 text-xs font-medium text-slate-700 sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-[#5b21b6]" /> Active Users
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-[#c4b5fd]" /> Seat Limit
            </span>
          </div>
        </div>

        {capacityData.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-sm font-medium text-slate-600">
            No data available.
          </div>
        ) : (
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={capacityData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.3)" />
                <XAxis
                  dataKey="name"
                  height={34}
                  dy={6}
                  interval={0}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  cursor={{ fill: 'rgba(112, 69, 194, 0.06)' }}
                  formatter={(value, name) => [
                    value,
                    name === 'usedUsers' ? 'Active Users' : 'Seat Limit',
                  ]}
                />
                <Bar dataKey="usedUsers" fill="#5b21b6" radius={[6, 6, 0, 0]} maxBarSize={36} />
                <Bar dataKey="maxUsers" fill="#c4b5fd" radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Tenant Status Donut */}
      <section className="glass-card rounded-2xl p-5 sm:p-6 lg:col-span-5">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-700">
            <PieChartIcon size={16} aria-hidden="true" />
          </span>
          <h2 className="text-base font-semibold text-slate-900">Tenant Status Breakdown</h2>
        </div>

        {statusData.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-sm font-medium text-slate-600">
            No data available.
          </div>
        ) : (
          <div className="grid items-center gap-4 sm:grid-cols-5">
            <div className="relative h-56 min-w-0 sm:col-span-3">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Pie
                    data={statusData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={78}
                    paddingAngle={4}
                    strokeWidth={0}
                  >
                    {statusData.map((entry) => (
                      <Cell key={entry.name} fill={STATUS_COLORS[entry.name] ?? '#7045c2'} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold text-slate-900">{tenants.length}</span>
                <span className="text-xs font-semibold text-slate-700">Companies</span>
              </div>
            </div>

            <dl className="space-y-2.5 sm:col-span-2">
              {statusData.map((entry) => (
                <div
                  key={entry.name}
                  className="flex items-center justify-between rounded-xl border border-slate-200/70 bg-white/80 px-3 py-2 text-xs shadow-2xs"
                >
                  <dt className="flex items-center gap-2 font-semibold text-slate-800">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: STATUS_COLORS[entry.name] ?? '#7045c2' }}
                    />
                    {entry.name}
                  </dt>
                  <dd className="font-bold text-slate-900">{entry.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>

      {/* Module Adoption Across Tenants */}
      <section className="glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-xl bg-purple-500/12 text-purple-700">
            <Layers3 size={16} aria-hidden="true" />
          </span>
          <h2 className="text-base font-semibold text-slate-900">Top Enabled Modules</h2>
        </div>

        {moduleAdoptionData.length === 0 ? (
          <div className="flex h-56 items-center justify-center text-sm font-medium text-slate-600">
            No data available.
          </div>
        ) : (
          <div className="h-56 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={moduleAdoptionData}
                layout="vertical"
                margin={{ top: 0, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(148, 163, 184, 0.25)" />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={104}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#1e293b', fontWeight: 500 }}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  cursor={{ fill: 'rgba(112, 69, 194, 0.06)' }}
                  formatter={(value) => [`${value} companies`, 'Enabled in']}
                />
                <Bar dataKey="tenants" radius={[0, 6, 6, 0]} maxBarSize={22}>
                  {moduleAdoptionData.map((entry, idx) => (
                    <Cell key={entry.name} fill={MODULE_COLORS[idx % MODULE_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Platform Activity Timeline */}
      <section className="glass-card rounded-2xl p-5 sm:p-6 lg:col-span-6">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-xl bg-sky-500/12 text-sky-700">
            <Activity size={16} aria-hidden="true" />
          </span>
          <h2 className="text-base font-semibold text-slate-900">Platform Activity Trend</h2>
        </div>

        {activityTrendData.length === 0 ? (
          <div className="flex h-56 items-center justify-center text-sm font-medium text-slate-600">
            No data available.
          </div>
        ) : (
          <div className="h-56 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={activityTrendData} margin={{ top: 8, right: 14, left: -12, bottom: 8 }}>
                <defs>
                  <linearGradient id="platformActivityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#7045c2" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#7045c2" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.3)" />
                <XAxis
                  dataKey="date"
                  height={32}
                  dy={6}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) => [`${value} events`, 'Activity']}
                />
                <Area
                  type="monotone"
                  dataKey="events"
                  stroke="#7045c2"
                  strokeWidth={2.5}
                  fill="url(#platformActivityFill)"
                  activeDot={{ r: 5, fill: '#7045c2', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
