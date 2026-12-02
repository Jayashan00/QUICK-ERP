import { formatDateTime } from '@/shared/utils/formatters';
import { useMemo, useState } from 'react';
import { Archive, Bell, BellRing, Check, CheckCheck, ExternalLink, Mail, MailOpen, Megaphone, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { usePermissions } from '@/core/permissions/permission-context';
import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { TableToolbar } from '@/shared/components/tables/TableToolbar';
import { Pagination } from '@/shared/components/tables/Pagination';
import { appToast } from '@/shared/utils/toast';
import { NotificationTypeBadge, PriorityBadge, useNotificationActions, useNotifications } from '@/features/notifications';
import type { NotificationFilters, NotificationModule, NotificationPriority, NotificationRecord, NotificationType } from '@/features/notifications';

const inputClass = 'h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-purple-100';
const modules: NotificationModule[] = ['sales', 'purchasing', 'inventory', 'finance', 'hr', 'projects', 'documents', 'support', 'sync', 'system'];
const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function NotificationCenterPage() {
  const navigate = useNavigate();
  const { hasPermission } = usePermissions();
  const canManage = hasPermission('notifications.manage');
  const [selected, setSelected] = useState<NotificationRecord | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [readState, setReadState] = useState<NotificationFilters['readState']>('all');
  const [type, setType] = useState<NotificationType | 'all'>('all');
  const [priority, setPriority] = useState<NotificationPriority | 'all'>('all');
  const [module, setModule] = useState<NotificationModule | 'all'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const filters = useMemo(
    () => ({ search, readState, type, priority, module, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, page, pageSize: 10 }),
    [search, readState, type, priority, module, dateFrom, dateTo, page],
  );
  const query = useNotifications(filters);
  const actions = useNotificationActions();
  const updateFilter = (action: () => void) => { action(); setPage(1); };
  const run = async (work: Promise<unknown>, message: string) => {
    try {
      await work;
      appToast.success(message);
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to update notification.');
    }
  };
  const openRelated = async (record: NotificationRecord) => {
    if (!record.isRead) await run(actions.markRead({ id: record.id }), 'Notification marked as read.');
    setSelected(null);
    if (record.actionUrl) navigate(record.actionUrl);
  };

  if (query.isError) return <ErrorState title="Notifications unavailable" message="We could not load notifications. Try again." onRetry={() => void query.refetch()} />;

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        title="Notification Center"
        description="Approvals, operational alerts, reminders, and workflow results for your permitted branches."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="rounded-xl border-slate-200 bg-white font-semibold text-slate-700 shadow-xs hover:border-[#c4b5fd] hover:text-[#6d28d9]"
              leftIcon={<Archive size={16} />}
              onClick={() => navigate('/notifications/archived')}
            >
              Archived
            </Button>
            <Button
              variant="secondary"
              className="rounded-xl border-slate-200 bg-white font-semibold text-slate-700 shadow-xs hover:border-[#c4b5fd] hover:text-[#6d28d9]"
              leftIcon={<Megaphone size={16} />}
              onClick={() => navigate('/notifications/notices')}
            >
              Notices
            </Button>
            <Button
              className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<CheckCheck size={16} />}
              disabled={!query.data?.unreadCount || actions.isPending}
              onClick={() => void run(actions.markAllRead(), 'All notifications marked as read.')}
            >
              Mark all read
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <Bell className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Visible Notifications</p>
            <p className="mt-0.5 text-2xl font-bold text-slate-900">{query.data?.total ?? 0}</p>
          </div>
        </div>
        <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
            <BellRing className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Unread</p>
            <p className="mt-0.5 text-2xl font-bold text-slate-900">{query.data?.unreadCount ?? 0}</p>
          </div>
        </div>
        <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Current Scope</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">Tenant and permitted branches</p>
            <p className="text-xs text-slate-500">User-targeted and accessible branch alerts only</p>
          </div>
        </div>
      </div>

      <div className="glass-card overflow-hidden rounded-2xl">
        <TableToolbar
          searchValue={search}
          onSearchChange={(value) => updateFilter(() => setSearch(value))}
          searchPlaceholder="Search title, message, reference..."
          filters={
            <>
              <select aria-label="Read state" className={inputClass} value={readState} onChange={(event) => updateFilter(() => setReadState(event.target.value as NotificationFilters['readState']))}>
                <option value="all">All notifications</option>
                <option value="unread">Unread</option>
                <option value="read">Read</option>
              </select>
              <select aria-label="Notification type" className={inputClass} value={type} onChange={(event) => updateFilter(() => setType(event.target.value as NotificationType | 'all'))}>
                <option value="all">All types</option>
                {['approval', 'alert', 'reminder', 'success', 'info'].map((value) => (
                  <option key={value} value={value}>{cap(value)}</option>
                ))}
              </select>
              <select aria-label="Priority" className={inputClass} value={priority} onChange={(event) => updateFilter(() => setPriority(event.target.value as NotificationPriority | 'all'))}>
                <option value="all">All priorities</option>
                {['urgent', 'high', 'normal', 'low'].map((value) => (
                  <option key={value} value={value}>{cap(value)}</option>
                ))}
              </select>
              <select aria-label="Module" className={inputClass} value={module} onChange={(event) => updateFilter(() => setModule(event.target.value as NotificationModule | 'all'))}>
                <option value="all">All modules</option>
                {modules.map((value) => (
                  <option key={value} value={value}>{cap(value)}</option>
                ))}
              </select>
              <input aria-label="From date" type="date" className={inputClass} value={dateFrom} onChange={(event) => updateFilter(() => setDateFrom(event.target.value))} />
              <input aria-label="To date" type="date" className={inputClass} value={dateTo} onChange={(event) => updateFilter(() => setDateTo(event.target.value))} />
            </>
          }
        />

        <div className="divide-y divide-slate-100">
          {query.isLoading ? (
            Array.from({ length: 5 }, (_, index) => <div key={index} className="h-24 animate-pulse bg-slate-50/70" />)
          ) : query.data?.data.length ? (
            query.data.data.map((record) => (
              <article
                key={record.id}
                className={`flex flex-col gap-3 px-6 py-4 transition-colors sm:flex-row sm:items-start ${
                  record.isRead ? 'bg-white/60 hover:bg-slate-50/80' : 'bg-[#faf5ff]/65 hover:bg-[#f3e8ff]/40'
                }`}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]"
                  onClick={() => setSelected(record)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {!record.isRead && <span className="size-2.5 shrink-0 rounded-full bg-[#6d28d9]" aria-label="Unread" />}
                    <h2 className="font-semibold text-slate-900">{record.title}</h2>
                    <NotificationTypeBadge type={record.type} />
                    <PriorityBadge priority={record.priority} />
                  </div>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600">{record.message}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 font-medium capitalize text-slate-600">
                      {record.module}
                    </span>
                    {record.reference && (
                      <span className="inline-flex rounded-lg bg-[#f3e8ff] px-2 py-0.5 font-mono font-semibold text-[#6d28d9]">
                        {record.reference}
                      </span>
                    )}
                    <span>{formatDateTime(record.createdAt)}</span>
                  </div>
                </button>
                <div className="flex gap-1.5 sm:shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-8 rounded-xl border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#c4b5fd] hover:text-[#6d28d9]"
                    leftIcon={record.isRead ? <Mail size={14} /> : <Check size={14} />}
                    onClick={() => void run(actions.markRead({ id: record.id, isRead: !record.isRead }), record.isRead ? 'Marked as unread.' : 'Marked as read.')}
                  >
                    {record.isRead ? 'Unread' : 'Read'}
                  </Button>
                  {canManage && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 rounded-xl px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                      leftIcon={<Archive size={14} />}
                      onClick={() => void run(actions.archive(record.id), 'Notification archived.')}
                    >
                      Archive
                    </Button>
                  )}
                </div>
              </article>
            ))
          ) : (
            <div className="p-12 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f3e8ff] text-[#6d28d9]">
                <MailOpen size={22} />
              </span>
              <h2 className="mt-3 font-semibold text-slate-900">No matching notifications</h2>
              <p className="mt-1 text-sm text-slate-500">Change the filters or check another permitted branch.</p>
            </div>
          )}
        </div>
        {query.data && query.data.total > 10 && <Pagination page={page} pageSize={10} total={query.data.total} onPageChange={setPage} />}
      </div>

      <Modal
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title ?? 'Notification'}
        footer={
          selected && (
            <>
              <Button variant="secondary" onClick={() => setSelected(null)}>Close</Button>
              {selected.actionUrl && (
                <Button
                  className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
                  leftIcon={<ExternalLink size={16} />}
                  onClick={() => void openRelated(selected)}
                >
                  {selected.actionLabel ?? 'Open related record'}
                </Button>
              )}
            </>
          )
        }
      >
        <div className="space-y-4">
          {selected && (
            <>
              <div className="flex flex-wrap gap-2">
                <NotificationTypeBadge type={selected.type} />
                <PriorityBadge priority={selected.priority} />
              </div>
              <p className="leading-7 text-slate-700">{selected.message}</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm">
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Module</dt>
                <dd className="font-medium capitalize text-slate-900">{selected.module}</dd>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Reference</dt>
                <dd className="font-mono font-medium text-[#6d28d9]">{selected.reference ?? '—'}</dd>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Created</dt>
                <dd className="font-medium text-slate-900">{formatDateTime(selected.createdAt)}</dd>
              </dl>
            </>
          )}
        </div>
      </Modal>
    </PageContainer>
  );
}
