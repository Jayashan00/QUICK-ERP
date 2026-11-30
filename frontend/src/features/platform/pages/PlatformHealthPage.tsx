import { useEffect, useState, useCallback, useMemo } from 'react';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Button } from '@/shared/components/common/Button';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  RefreshCw,
  Server,
  Database,
  Cpu,
  Globe,
  HardDrive,
  Clock,
  Activity,
  CheckCircle2,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import {
  checkLivePlatformHealth,
  formatUptime,
  type PlatformHealthSnapshot,
  type LiveHealthServiceStatus,
} from '@/features/platform/services/platformHealthService';

function getServiceBadge(category: LiveHealthServiceStatus['category']) {
  switch (category) {
    case 'frontend':
      return { icon: <Globe className="h-5 w-5" />, classes: 'bg-blue-100 text-blue-700' };
    case 'backend':
      return { icon: <Server className="h-5 w-5" />, classes: 'bg-purple-100 text-[#6d28d9]' };
    case 'database':
      return { icon: <Database className="h-5 w-5" />, classes: 'bg-indigo-100 text-indigo-700' };
    case 'memory':
      return { icon: <Cpu className="h-5 w-5" />, classes: 'bg-emerald-100 text-emerald-700' };
    case 'storage':
      return { icon: <HardDrive className="h-5 w-5" />, classes: 'bg-amber-100 text-amber-700' };
    default:
      return { icon: <Activity className="h-5 w-5" />, classes: 'bg-slate-100 text-slate-700' };
  }
}

const CHART_COLORS = ['#6d28d9', '#7c3aed', '#0284c7', '#00b85c', '#f97316'];

export function PlatformHealthPage() {
  const [snapshot, setSnapshot] = useState<PlatformHealthSnapshot | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const runCheck = useCallback(async () => {
    setIsChecking(true);
    try {
      const result = await checkLivePlatformHealth();
      setSnapshot(result);
    } catch {
      // Fallback
    } finally {
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    void runCheck();
    const interval = setInterval(() => {
      void runCheck();
    }, 30000);
    return () => clearInterval(interval);
  }, [runCheck]);

  const services = snapshot?.services ?? [];
  const overallStatus = snapshot?.overallStatus ?? 'operational';
  const operationalCount = services.filter((s) => s.status === 'operational').length;

  const avgLatency = useMemo(() => {
    const measured = services.filter((s) => s.latencyMs > 0);
    if (!measured.length) return 0;
    return Math.round(measured.reduce((sum, s) => sum + s.latencyMs, 0) / measured.length);
  }, [services]);

  const latencyData = useMemo(
    () =>
      services
        .filter((s) => s.latencyMs > 0)
        .map((s) => ({
          name: s.service.length > 22 ? `${s.service.slice(0, 20)}…` : s.service,
          latencyMs: s.latencyMs,
        })),
    [services],
  );

  return (
    <PageContainer>
      <PageHeader
        title="Platform Health"
        description="Live operational telemetry for Frontend, Spring Boot API, PostgreSQL, and storage."
        actions={
          <Button
            className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
            leftIcon={<RefreshCw className={`h-4 w-4 ${isChecking ? 'animate-spin' : ''}`} />}
            onClick={() => void runCheck()}
            isLoading={isChecking}
          >
            Run Health Check
          </Button>
        }
      />

      {/* Dashboard-style KPI Row */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div
            className={`flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-sm ${
              overallStatus === 'operational'
                ? 'bg-[#00b85c]'
                : overallStatus === 'degraded'
                  ? 'bg-amber-500'
                  : 'bg-rose-600'
            }`}
          >
            {overallStatus === 'operational' ? (
              <CheckCircle2 size={22} />
            ) : overallStatus === 'degraded' ? (
              <AlertTriangle size={22} />
            ) : (
              <XCircle size={22} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              System Status
            </span>
            <div className="mt-1 text-2xl font-bold capitalize tracking-tight text-slate-900">
              {overallStatus}
            </div>
            <div className="mt-2 text-xs font-medium text-slate-600">
              {operationalCount} / {services.length} services healthy
            </div>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <Clock size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Backend Uptime
            </span>
            <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              {snapshot?.uptimeSeconds !== undefined ? formatUptime(snapshot.uptimeSeconds) : '—'}
            </div>
            <div className="mt-2 text-xs font-medium text-slate-600">Auto-refreshes every 30s</div>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#7c3aed] text-white shadow-sm">
            <Activity size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Avg Response Latency
            </span>
            <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              {avgLatency > 0 ? `${avgLatency} ms` : '—'}
            </div>
            <div className="mt-2 text-xs font-medium text-slate-600">Measured API &amp; runtime checks</div>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
            <Server size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Monitored Services
            </span>
            <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              {services.length}
            </div>
            <div className="mt-2 text-xs font-medium text-slate-600">Active telemetry probes</div>
          </div>
        </div>
      </div>

      {/* Latency Visualization */}
      {latencyData.length > 0 && (
        <section className="glass-card mb-6 rounded-2xl p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Activity size={16} aria-hidden="true" />
            </span>
            <h2 className="text-base font-semibold text-slate-900">Endpoint Response Latency (ms)</h2>
          </div>
          <div className="h-44 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={latencyData} layout="vertical" margin={{ top: 0, right: 20, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(148, 163, 184, 0.25)" />
                <XAxis
                  type="number"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                  unit=" ms"
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={150}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#1e293b', fontWeight: 500 }}
                />
                <Tooltip
                  formatter={(value) => [`${value} ms`, 'Latency']}
                  contentStyle={{
                    backgroundColor: 'rgba(255, 255, 255, 0.94)',
                    borderRadius: '12px',
                    border: '1px solid rgba(226, 232, 240, 0.9)',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="latencyMs" radius={[0, 6, 6, 0]} maxBarSize={22}>
                  {latencyData.map((entry, idx) => (
                    <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Services Grid */}
      <div className="grid gap-6 md:grid-cols-2">
        {services.map((service) => {
          const badge = getServiceBadge(service.category);
          return (
            <section key={service.id} className="glass-card flex flex-col justify-between rounded-2xl p-6">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className={`flex size-10 items-center justify-center rounded-xl ${badge.classes}`}>
                      {badge.icon}
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{service.service}</h3>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {service.category}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      service.status === 'operational'
                        ? 'bg-emerald-100 text-emerald-700'
                        : service.status === 'degraded'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${
                        service.status === 'operational'
                          ? 'bg-[#00b85c]'
                          : service.status === 'degraded'
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                      }`}
                    />
                    <span className="capitalize">{service.status}</span>
                  </span>
                </div>

                <p className="mt-4 text-xs leading-relaxed text-slate-600">{service.note}</p>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-200/70 pt-3.5 text-xs text-slate-600">
                <span className="font-medium">
                  {service.latencyMs > 0 ? `Latency: ${service.latencyMs} ms` : 'Latency: —'}
                </span>
                <span>Checked {new Date(service.checkedAt).toLocaleTimeString()}</span>
              </div>
            </section>
          );
        })}
      </div>
    </PageContainer>
  );
}
