import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, RefreshCw, Search } from 'lucide-react';
import { usePlatformPayments } from '@/features/platform/hooks/usePlatformFoundation';
import type { PlatformPaymentRecord } from '@/features/platform/types/platform';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Select } from '@/shared/components/forms/Select';
import { Modal } from '@/shared/components/common/Modal';
import { Button } from '@/shared/components/common/Button';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { Skeleton } from '@/shared/components/feedback/Skeleton';

const BADGE_COLORS = ['bg-[#7c3aed]', 'bg-[#0284c7]', 'bg-[#059669]', 'bg-[#d97706]'];

export function PlatformPaymentsPage() {
  const query = usePlatformPayments();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedPayment, setSelectedPayment] = useState<PlatformPaymentRecord | null>(null);

  const rows = useMemo(
    () =>
      (query.data ?? []).filter(
        (payment) =>
          (statusFilter === 'all' || payment.status === statusFilter) &&
          `${payment.tenantName} ${payment.invoiceNumber ?? ''} ${payment.transactionReference} ${payment.notes}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
      ),
    [query.data, search, statusFilter],
  );

  return (
    <PageContainer>
      <PageHeader
        title="Payments"
        description="Click a company row to inspect full transaction and audit details."
      />

      {query.isError ? (
        <ErrorState
          message="Could not load payment records."
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <div className="glass-card overflow-hidden rounded-2xl">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 border-b border-slate-200/70 p-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                aria-label="Search payments"
                placeholder="Search company, invoice or reference..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200/90 bg-white/85 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-purple-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
              />
            </div>

            <div className="flex items-center gap-2.5">
              <div className="w-44">
                <Select
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  options={[
                    { value: 'all', label: 'All statuses' },
                    { value: 'paid', label: 'Paid' },
                    { value: 'partially_paid', label: 'Partially Paid' },
                    { value: 'unpaid', label: 'Unpaid' },
                  ]}
                />
              </div>
              <button
                type="button"
                title="Refresh payments"
                aria-label="Refresh payments"
                onClick={() => void query.refetch()}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/85 text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
              >
                <RefreshCw size={16} className={query.isFetching ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {/* Clean Summary Table */}
          {query.isLoading ? (
            <div className="p-6">
              <Skeleton height={180} />
            </div>
          ) : rows.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-semibold text-slate-900">No payment records</p>
              <p className="mt-1 text-xs text-slate-500">Confirmed company payments will appear here.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200/70 bg-slate-50/60 text-xs font-semibold text-slate-600">
                    <th className="px-5 py-3.5">Company</th>
                    <th className="px-4 py-3.5">Invoice</th>
                    <th className="px-4 py-3.5">Amount</th>
                    <th className="px-4 py-3.5">Payment Date</th>
                    <th className="px-5 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60">
                  {rows.map((payment, idx) => {
                    const badgeColor = BADGE_COLORS[idx % BADGE_COLORS.length];
                    const dateText = payment.paymentDate
                      ? new Date(`${payment.paymentDate.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : '—';

                    return (
                      <tr
                        key={payment.id}
                        onClick={() => setSelectedPayment(payment)}
                        className="cursor-pointer transition-colors hover:bg-purple-50/40"
                      >
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <span
                              className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-2xs ${badgeColor}`}
                            >
                              {payment.tenantName.charAt(0).toUpperCase()}
                            </span>
                            <span className="font-semibold text-slate-900">{payment.tenantName}</span>
                          </div>
                        </td>
                        <td className="px-4 py-4 font-mono text-xs font-semibold text-slate-700">
                          {payment.invoiceNumber || '—'}
                        </td>
                        <td className="px-4 py-4 font-semibold text-slate-900">
                          {payment.currency}{' '}
                          {payment.amount.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="px-4 py-4 text-slate-700">{dateText}</td>
                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              payment.status === 'paid'
                                ? 'bg-emerald-100 text-emerald-700'
                                : payment.status === 'partially_paid'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            <span
                              className={`size-1.5 rounded-full ${
                                payment.status === 'paid'
                                  ? 'bg-[#00b85c]'
                                  : payment.status === 'partially_paid'
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                              }`}
                            />
                            <span className="capitalize">{payment.status.replace('_', ' ')}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Payment Details Modal */}
      <Modal
        isOpen={Boolean(selectedPayment)}
        title={selectedPayment ? `Payment Details · ${selectedPayment.tenantName}` : 'Payment Details'}
        onClose={() => setSelectedPayment(null)}
      >
        {selectedPayment && (
          <div className="space-y-5">
            <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/80 p-4">
              <div>
                <div className="text-xs font-medium text-slate-500">Amount Paid</div>
                <div className="mt-0.5 text-2xl font-bold text-slate-900">
                  {selectedPayment.currency}{' '}
                  {selectedPayment.amount.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  selectedPayment.status === 'paid'
                    ? 'bg-emerald-100 text-emerald-700'
                    : selectedPayment.status === 'partially_paid'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-700'
                }`}
              >
                <span className="capitalize">{selectedPayment.status.replace('_', ' ')}</span>
              </span>
            </div>

            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-slate-500">Invoice Number</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                  {selectedPayment.invoiceNumber || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Payment Date</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {selectedPayment.paymentDate.slice(0, 10)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Payment Method</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">{selectedPayment.paymentMethod}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Transaction Reference</dt>
                <dd className="mt-0.5 break-all font-semibold text-slate-900">
                  {selectedPayment.transactionReference || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Confirmed By</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {selectedPayment.confirmedBy || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Recorded At</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {new Date(selectedPayment.recordedAt).toLocaleString()}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Audit Notes</dt>
                <dd className="mt-1 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs text-slate-700">
                  {selectedPayment.notes || 'No audit notes recorded.'}
                </dd>
              </div>
            </dl>

            <div className="flex items-center justify-between border-t border-slate-200 pt-4">
              <Link
                to={`/super-admin/tenants/${encodeURIComponent(selectedPayment.tenantId)}`}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6d28d9] hover:text-[#5b21b6]"
              >
                Open Company Profile
                <ArrowUpRight size={14} />
              </Link>
              <Button variant="secondary" size="sm" onClick={() => setSelectedPayment(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </PageContainer>
  );
}
