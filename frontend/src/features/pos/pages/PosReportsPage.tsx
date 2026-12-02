import { formatDateTime } from '@/shared/utils/formatters';
import { ModuleDashboardPanel } from '@/features/dashboard/components/ModuleDashboard';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { SummaryCard } from '@/shared/components/cards/SummaryCard';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { DataTable } from '@/shared/components/tables/DataTable';
import { useTenant } from '@/core/tenant/tenant-context';
import { useBranch } from '@/core/branch/branch-context';
import { usePosCurrency } from '../posCurrency';
import type { ModuleDashboardOverview } from '@/features/dashboard/types/moduleDashboard';

function PosDetailedReports({ overview }: { overview: ModuleDashboardOverview }) {
  const { tenantId } = useTenant();
  const { branchId } = useBranch();
  const { formatMoney } = usePosCurrency(tenantId ?? '', branchId ?? '');
  const details = overview.posDetails;
  if (!details) return null;

  return (
    <div className="space-y-6">
      <SummaryCard
        title="Cashier Performance Details"
        subtitle="All cashiers with receipts in selected period"
      >
        <DataTable
          data={details.cashiers}
          keyField="id"
          emptyTitle="No cashier activity"
          emptyMessage="No cashier receipts in this period."
          columns={[
            {
              key: 'name',
              header: 'Cashier',
              render: (row) => (
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#7c3aed] text-xs font-bold text-white shadow-2xs">
                    {row.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="font-semibold text-slate-900">{row.name}</span>
                </div>
              ),
            },
            {
              key: 'transactions',
              header: 'Sales',
              align: 'right',
              render: (row) => <span className="font-medium text-slate-700">{row.transactions}</span>,
            },
            {
              key: 'gross',
              header: 'Gross',
              align: 'right',
              render: (row) => <span className="font-semibold text-slate-900">{formatMoney(row.gross)}</span>,
            },
            {
              key: 'average',
              header: 'Average Transaction',
              align: 'right',
              render: (row) => <span className="text-slate-700">{formatMoney(row.average)}</span>,
            },
            {
              key: 'refunds',
              header: 'Refunds',
              align: 'right',
              render: (row) => (
                <span className={row.refunds > 0 ? 'font-semibold text-red-600' : 'text-slate-500'}>
                  {formatMoney(row.refunds)}
                </span>
              ),
            },
          ]}
        />
      </SummaryCard>

      <SummaryCard
        title="Shift Z-Reports"
        subtitle="All shifts opened in selected period; each shift retains its complete lifetime totals"
      >
        {details.shifts.length ? (
          <div className="space-y-4">
            {details.shifts.map((shift) => (
              <article
                key={shift.id}
                className="rounded-2xl border border-slate-200/80 bg-white/70 p-5 text-sm shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#7c3aed] text-xs font-bold text-white shadow-2xs">
                      {shift.cashier.charAt(0).toUpperCase()}
                    </span>
                    <div>
                      <strong className="font-semibold text-slate-900">{shift.cashier}</strong>
                      <p className="text-xs text-slate-500">{formatDateTime(shift.openedAt)}</p>
                    </div>
                  </div>
                  <StatusBadge status={shift.status} />
                </div>

                <dl className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {[
                    ['Sales', shift.transactions.toLocaleString()],
                    ['Gross', formatMoney(shift.gross)],
                    ['Refunds', formatMoney(shift.refunds)],
                    ['Opening cash', formatMoney(shift.openingCash)],
                    ['Cash in / out', `${formatMoney(shift.cashIn)} / ${formatMoney(shift.cashOut)}`],
                    ['Expected cash', formatMoney(shift.expected)],
                    ['Counted cash', shift.counted === undefined ? 'Pending' : formatMoney(shift.counted)],
                    [
                      'Variance',
                      shift.counted === undefined ? 'Pending' : formatMoney(shift.counted - shift.expected),
                    ],
                    ['Approved by', shift.approvedBy ?? 'Pending'],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {label}
                      </dt>
                      <dd className="mt-1 font-semibold text-slate-900">{value}</dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200/70 pt-3">
                  {shift.tenders.map((tender) => (
                    <span
                      key={tender.method}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-purple-50 px-2.5 py-1 text-xs font-semibold capitalize text-[#6d28d9]"
                    >
                      <span>{tender.method}:</span>
                      <span>{formatMoney(tender.amount)}</span>
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title="No shifts" message="No shifts opened in this period." />
        )}
        <p className="mt-4 text-xs text-slate-500">
          Accounting handoffs pending: {details.pendingSales} sales, {details.pendingReturns} returns.
        </p>
      </SummaryCard>
    </div>
  );
}

export function PosReportsPage() {
  return (
    <PageContainer>
      <PageHeader
        title="POS Analytics"
        description="Sales, tenders, cashier performance and Z-reports for the active branch."
      />
      <ModuleDashboardPanel
        module="pos"
        showWorkflow={false}
        after={(overview) => <PosDetailedReports overview={overview} />}
      />
    </PageContainer>
  );
}
