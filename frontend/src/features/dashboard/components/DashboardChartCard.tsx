import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, BarChart3, PieChart as PieChartIcon } from 'lucide-react';
import { EmptyState } from '@/shared/components/feedback/EmptyState';
import type { DashboardChartData } from '../types/dashboard';

const CHART_COLORS = ['#00b85c', '#5b21b6', '#7c3aed', '#f97316', '#0284c7'];

function MeasuredChart({ children }: { children: (width: number, height: number) => ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let frameId: number | undefined;

    const measure = () => {
      const { width, height } = container.getBoundingClientRect();
      const nextWidth = Math.floor(width);
      const nextHeight = Math.floor(height);
      setSize((previous) => previous.width === nextWidth && previous.height === nextHeight
        ? previous
        : { width: nextWidth, height: nextHeight });
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (frameId !== undefined) cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(measure);
    });
    observer.observe(container);
    return () => {
      if (frameId !== undefined) cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={containerRef} className="h-full w-full min-w-0">
      {size.width > 0 && size.height > 0 && children(size.width, size.height)}
    </div>
  );
}

interface Props {
  title: string;
  subtitle: string;
  data: DashboardChartData[];
  kind?: 'area' | 'bar' | 'donut';
  currency?: string;
  action?: ReactNode;
  className?: string;
  emptyMessage?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  valueFormatter?: (value: number) => string;
}

export function DashboardChartCard({
  title,
  subtitle,
  data,
  kind = 'bar',
  currency,
  action,
  className,
  emptyMessage = 'No records available for this scope.',
  primaryLabel = currency ? 'Amount' : 'Records',
  secondaryLabel,
  valueFormatter,
}: Props) {
  const format = (value: number) =>
    valueFormatter
      ? valueFormatter(value)
      : currency
        ? new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency,
            maximumFractionDigits: 0,
          }).format(value)
        : value.toLocaleString();

  const axis = (value: number) =>
    new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

  const totalValue = data.reduce((sum, row) => sum + row.value, 0);

  const tooltip = (
    <Tooltip
      formatter={(value, name) => [
        format(Number(value)),
        name === 'secondary' ? secondaryLabel : kind === 'donut' ? String(name) : primaryLabel,
      ]}
      contentStyle={{
        backgroundColor: 'rgba(255, 255, 255, 0.94)',
        backdropFilter: 'blur(12px)',
        borderRadius: 12,
        border: '1px solid rgba(226, 232, 240, 0.9)',
        boxShadow: '0 12px 28px -8px rgba(15, 23, 42, 0.16)',
        fontSize: 12,
        color: '#0f172a',
      }}
    />
  );

  const headerIcon =
    kind === 'area' ? (
      <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
        <Activity size={16} aria-hidden="true" />
      </span>
    ) : kind === 'donut' ? (
      <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
        <PieChartIcon size={16} aria-hidden="true" />
      </span>
    ) : (
      <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
        <BarChart3 size={16} aria-hidden="true" />
      </span>
    );

  return (
    <section className={`glass-card flex h-full flex-col rounded-2xl p-5 sm:p-6 ${className ?? ''}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            {headerIcon}
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          </div>
          {subtitle && <p className="mt-1 text-xs text-slate-600">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3">
          {secondaryLabel && (
            <div className="hidden items-center gap-3 text-xs font-medium text-slate-700 sm:flex">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-[#5b21b6]" /> {primaryLabel}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-[#c4b5fd]" /> {secondaryLabel}
              </span>
            </div>
          )}
          {action && <div className="shrink-0">{action}</div>}
        </div>
      </div>

      {!data.some((row) => row.value !== 0 || (row.secondary ?? 0) !== 0) ? (
        <EmptyState title="No activity" message={emptyMessage} />
      ) : kind === 'donut' ? (
        <div
          className="grid flex-1 items-center gap-4 sm:grid-cols-5"
          role="img"
          aria-label={`${title}. ${data.map((row) => `${row.label}: ${format(row.value)}`).join('; ')}`}
        >
          <div className="relative h-56 min-w-0 sm:col-span-3">
            <MeasuredChart>
              {(width, height) => (
                <PieChart width={width} height={height} accessibilityLayer>
                {tooltip}
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="label"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={4}
                  strokeWidth={0}
                  isAnimationActive={false}
                >
                  {data.map((row, index) => (
                    <Cell key={row.label} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
                </PieChart>
              )}
            </MeasuredChart>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-bold text-slate-900">{axis(totalValue)}</span>
              <span className="text-[11px] font-semibold text-slate-600">Total</span>
            </div>
          </div>

          <dl className="space-y-2 sm:col-span-2">
            {data.map((row, index) => (
              <div
                key={row.label}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-white/80 px-3 py-2 text-xs shadow-2xs"
              >
                <dt className="flex min-w-0 items-center gap-2 font-semibold capitalize text-slate-800">
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }}
                  />
                  <span className="truncate">{row.label}</span>
                </dt>
                <dd className="shrink-0 font-bold text-slate-900">{format(row.value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <div
          className="h-60 min-h-60 min-w-0 flex-1"
          role="img"
          aria-label={`${title}. ${data
            .map(
              (row) =>
                `${row.label}: ${primaryLabel} ${format(row.value)}${
                  secondaryLabel ? `, ${secondaryLabel} ${format(row.secondary ?? 0)}` : ''
                }`,
            )
            .join('; ')}`}
        >
          <MeasuredChart>
            {(width, height) => kind === 'area' ? (
              <AreaChart width={width} height={height} data={data} margin={{ top: 8, right: 14, left: -8, bottom: 8 }} accessibilityLayer>
                <defs>
                  <linearGradient id="tenantAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#7045c2" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#7045c2" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.3)" />
                <XAxis
                  dataKey="label"
                  height={32}
                  dy={6}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={36}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                  tickFormatter={(value) =>
                    /^\d{4}-/.test(String(value))
                      ? new Intl.DateTimeFormat(undefined, {
                          month: 'short',
                          ...(String(value).length > 7
                            ? { day: 'numeric' as const }
                            : { year: '2-digit' as const }),
                          timeZone: 'UTC',
                        }).format(new Date(`${value}${String(value).length === 7 ? '-01' : ''}T00:00:00Z`))
                      : String(value)
                  }
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                  tickFormatter={axis}
                  width={52}
                />
                {tooltip}
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#7045c2"
                  fill="url(#tenantAreaFill)"
                  strokeWidth={2.5}
                  activeDot={{ r: 5, fill: '#7045c2', stroke: '#ffffff', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
                {secondaryLabel && (
                  <Area
                    type="monotone"
                    dataKey="secondary"
                    stroke="#c4b5fd"
                    fill="#f8fafc"
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                )}
              </AreaChart>
            ) : (
              <BarChart
                width={width}
                height={height}
                data={data}
                layout="vertical"
                margin={{ top: 0, right: 16, left: 4, bottom: 4 }}
                accessibilityLayer
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(148, 163, 184, 0.25)" />
                <XAxis
                  type="number"
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={axis}
                  tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={width < 380 ? 84 : 115}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: width < 380 ? 11 : 12, fill: '#1e293b', fontWeight: 500 }}
                />
                {tooltip}
                {secondaryLabel ? (
                  <>
                    <Bar
                      dataKey="value"
                      fill="#5b21b6"
                      radius={[0, 6, 6, 0]}
                      maxBarSize={22}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="secondary"
                      fill="#c4b5fd"
                      radius={[0, 6, 6, 0]}
                      maxBarSize={22}
                      isAnimationActive={false}
                    />
                  </>
                ) : (
                  <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={24} isAnimationActive={false}>
                    {data.map((row, idx) => (
                      <Cell key={row.label} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                )}
              </BarChart>
            )}
          </MeasuredChart>
        </div>
      )}
    </section>
  );
}
