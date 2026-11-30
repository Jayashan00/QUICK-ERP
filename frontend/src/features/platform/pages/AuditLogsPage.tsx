import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Filter, Search, ShieldCheck } from 'lucide-react';
import type { PlatformAuditEvent } from '@/features/platform/types/platform';
import { usePlatformFoundation } from '@/features/platform/hooks/usePlatformFoundation';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { Skeleton } from '@/shared/components/feedback/Skeleton';
import { appToast } from '@/shared/utils/toast';
import { platformAuditExportService } from '../services/platformAuditExportService';

const controlClass =
  'h-10 min-w-36 rounded-xl border border-slate-200/90 bg-white/85 px-3 text-sm text-slate-700 focus:border-purple-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20';

export function AuditLogsPage() {
  const query = usePlatformFoundation();
  const rawEvents = useMemo(() => query.data?.auditEvents ?? [], [query.data?.auditEvents]);

  const [search, setSearch] = useState('');
  const [selectedAction, setSelectedAction] = useState('all');
  const [selectedEntity, setSelectedEntity] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<PlatformAuditEvent | null>(null);
  const [sortField, setSortField] = useState<keyof PlatformAuditEvent>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [exporting, setExporting] = useState<'csv' | 'excel' | null>(null);

  // Distinct action and entity options for filtering
  const actionOptions = useMemo(() => {
    return Array.from(new Set(rawEvents.map((e) => e.action))).sort();
  }, [rawEvents]);

  const entityOptions = useMemo(() => {
    return Array.from(new Set(rawEvents.map((e) => e.entityType))).sort();
  }, [rawEvents]);

  // Filtered & sorted records
  const filteredEvents = useMemo(() => {
    return rawEvents.filter((event) => {
      if (selectedAction !== 'all' && event.action !== selectedAction) return false;
      if (selectedEntity !== 'all' && event.entityType !== selectedEntity) return false;

      if (dateFrom) {
        const fromTime = new Date(`${dateFrom}T00:00:00Z`).getTime();
        if (new Date(event.createdAt).getTime() < fromTime) return false;
      }

      if (dateTo) {
        const toTime = new Date(`${dateTo}T23:59:59Z`).getTime();
        if (new Date(event.createdAt).getTime() > toTime) return false;
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        const matches =
          event.action.toLowerCase().includes(q) ||
          event.actorName.toLowerCase().includes(q) ||
          (event.actorEmail && event.actorEmail.toLowerCase().includes(q)) ||
          event.entityType.toLowerCase().includes(q) ||
          event.reference.toLowerCase().includes(q) ||
          event.description.toLowerCase().includes(q);
        if (!matches) return false;
      }

      return true;
    });
  }, [rawEvents, selectedAction, selectedEntity, dateFrom, dateTo, search]);

  const sortedEvents = useMemo(() => {
    const list = [...filteredEvents];
    list.sort((a, b) => {
      const aVal = a[sortField] ?? '';
      const bVal = b[sortField] ?? '';
      if (sortField === 'createdAt') {
        const diff = new Date(aVal as string).getTime() - new Date(bVal as string).getTime();
        return sortOrder === 'asc' ? diff : -diff;
      }
      const strA = String(aVal).toLowerCase();
      const strB = String(bVal).toLowerCase();
      return sortOrder === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA);
    });
    return list;
  }, [filteredEvents, sortField, sortOrder]);

  // Paginated slice
  const paginatedEvents = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedEvents.slice(start, start + pageSize);
  }, [sortedEvents, page, pageSize]);

  const handleExport = (format: 'csv' | 'excel') => {
    try {
      setExporting(format);
      const count = platformAuditExportService.export(sortedEvents, format);
      appToast.success(`Exported ${count} platform audit records as ${format.toUpperCase()}.`);
    } catch {
      appToast.error('Unable to export audit records.');
    } finally {
      setExporting(null);
    }
  };

  const handleSort = (field: string) => {
    const typedField = field as keyof PlatformAuditEvent;
    if (sortField === typedField) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(typedField);
      setSortOrder('desc');
    }
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(sortedEvents.length / pageSize));

  return (
    <PageContainer>
      <PageHeader
        title="Platform Audit Logs"
        description="Immutable platform-wide audit trail recording company provisioning, subscription changes, user access, and system events."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="rounded-xl border-slate-200/90 bg-white/85 shadow-2xs hover:bg-white"
              leftIcon={<Download size={15} />}
              onClick={() => handleExport('csv')}
              isLoading={exporting === 'csv'}
            >
              Export CSV
            </Button>
            <Button
              className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<FileSpreadsheet size={15} />}
              onClick={() => handleExport('excel')}
              isLoading={exporting === 'excel'}
            >
              Export Excel
            </Button>
          </div>
        }
      />

      {/* Auto-Deletion / Rolling Retention Notice */}
      <div className="glass-card mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-emerald-200/80 bg-emerald-50/50 p-4 text-xs text-emerald-950">
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <span className="font-semibold">3-Month Retention &amp; Automatic Pruning: </span>
            <span>
              Platform audit records are immutable and retained for 90 days. Events older than 3 months are automatically deleted by the retention service.
            </span>
          </div>
        </div>
        <span className="rounded-full border border-emerald-300/80 bg-emerald-100 px-3 py-1 font-semibold text-emerald-800">
          Auto-Delete: 90 Days
        </span>
      </div>

      {/* Unified Glassmorphic Audit Card */}
      <div className="glass-card overflow-hidden rounded-2xl">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/70 p-4 xl:flex-row xl:items-center">
          <div className="relative flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              aria-label="Search audit logs"
              placeholder="Search action, actor, entity, description..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="h-10 w-full rounded-xl border border-slate-200/90 bg-white/85 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-purple-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by action"
              className={controlClass}
              value={selectedAction}
              onChange={(e) => {
                setSelectedAction(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All actions</option>
              {actionOptions.map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by entity type"
              className={controlClass}
              value={selectedEntity}
              onChange={(e) => {
                setSelectedEntity(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All entity types</option>
              {entityOptions.map((entity) => (
                <option key={entity} value={entity}>
                  {entity}
                </option>
              ))}
            </select>

            <input
              aria-label="Audit date from"
              type="date"
              className={controlClass}
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
            />

            <input
              aria-label="Audit date to"
              type="date"
              className={controlClass}
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
            />

            <button
              type="button"
              title="Reset filters"
              aria-label="Reset filters"
              onClick={() => {
                setSearch('');
                setSelectedAction('all');
                setSelectedEntity('all');
                setDateFrom('');
                setDateTo('');
                setPage(1);
              }}
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/85 text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
            >
              <Filter size={16} />
            </button>
          </div>
        </div>

        {/* Table */}
        {query.isLoading ? (
          <div className="p-6">
            <Skeleton height={200} />
          </div>
        ) : paginatedEvents.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">No platform audit records found</p>
            <p className="mt-1 text-xs text-slate-500">No audit events match your filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/70 bg-slate-50/60 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => handleSort('createdAt')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Date / Time
                      {sortField === 'createdAt' &&
                        (sortOrder === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </button>
                  </th>
                  <th className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => handleSort('actorName')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Actor
                      {sortField === 'actorName' &&
                        (sortOrder === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </button>
                  </th>
                  <th className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => handleSort('action')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Action
                      {sortField === 'action' &&
                        (sortOrder === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </button>
                  </th>
                  <th className="px-4 py-3.5">Entity / Target</th>
                  <th className="px-5 py-3.5">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60">
                {paginatedEvents.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedEvent(r)}
                    className="cursor-pointer transition-colors hover:bg-purple-50/40"
                  >
                    <td className="whitespace-nowrap px-5 py-4 text-xs font-medium text-slate-600">
                      {new Date(r.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-xs font-bold text-[#6d28d9]">
                          {r.actorName.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900">{r.actorName}</div>
                          <div className="truncate text-xs text-slate-500">
                            {r.actorEmail ?? 'admin@quickerp.cloud'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className="inline-flex rounded-lg bg-purple-50 px-2.5 py-1 text-xs font-semibold text-[#6d28d9]">
                        {r.action}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="font-semibold text-slate-900">{r.reference}</div>
                      <span className="mt-0.5 inline-block rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                        {r.entityType}
                      </span>
                    </td>
                    <td className="max-w-xs px-5 py-4 text-xs text-slate-600">
                      <p className="line-clamp-2">{r.description}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 bg-slate-50/40 px-5 py-3 text-xs text-slate-600">
          <div>
            Showing <strong className="text-slate-900">{paginatedEvents.length}</strong> of{' '}
            <strong className="text-slate-900">{sortedEvents.length}</strong> records
          </div>
          <div className="flex items-center gap-3">
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
            >
              {[10, 25, 50].map((size) => (
                <option key={size} value={size}>
                  {size} / page
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 hover:bg-slate-50"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="px-2 font-medium text-slate-800">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40 hover:bg-slate-50"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Audit Detail Modal */}
      <Modal
        isOpen={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent ? `${selectedEvent.action} · ${selectedEvent.reference}` : 'Audit Detail'}
        maxWidth="750px"
        footer={
          <Button variant="secondary" onClick={() => setSelectedEvent(null)}>
            Close
          </Button>
        }
      >
        {selectedEvent && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selectedEvent.entityType.toLowerCase()} tone="info" label={selectedEvent.entityType} />
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                {selectedEvent.action}
              </span>
            </div>

            <dl className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Actor</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {selectedEvent.actorName} ({selectedEvent.actorEmail ?? 'admin@quickerp.cloud'})
                </dd>
              </div>

              <div>
                <dt className="text-slate-500">Timestamp</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {new Date(selectedEvent.createdAt).toLocaleString()}
                </dd>
              </div>

              <div>
                <dt className="text-slate-500">Target Entity</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {selectedEvent.entityType} · {selectedEvent.reference}
                </dd>
              </div>

              <div>
                <dt className="text-slate-500">Entity ID</dt>
                <dd className="mt-1 font-mono font-medium text-slate-800">
                  {selectedEvent.entityId}
                </dd>
              </div>
            </dl>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Description</h3>
              <p className="mt-2 rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed text-slate-800">
                {selectedEvent.description}
              </p>
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <strong>Immutable Audit Record:</strong> This entry is stored in the immutable platform log with automatic 90-day rolling expiration. It cannot be edited, backdated, or manually deleted.
              </div>
            </div>
          </div>
        )}
      </Modal>
    </PageContainer>
  );
}
