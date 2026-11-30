import { useMemo, useState } from 'react';
import { RefreshCw, Search, Trash2 } from 'lucide-react';
import { usePlatformSupport } from '@/features/platform/hooks/usePlatformFoundation';
import type { SupportStatus, SupportTicket } from '@/features/support/types/support';
import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { FormField } from '@/shared/components/forms/FormField';
import { Select } from '@/shared/components/forms/Select';
import { Textarea } from '@/shared/components/forms/Textarea';
import { TextInput } from '@/shared/components/forms/TextInput';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Skeleton } from '@/shared/components/feedback/Skeleton';
import { appToast } from '@/shared/utils/toast';

const BADGE_COLORS = ['bg-[#7c3aed]', 'bg-[#0284c7]', 'bg-[#059669]', 'bg-[#d97706]'];

const statuses: SupportStatus[] = ['new', 'in_progress', 'resolved', 'closed'];
const nextStatus: Record<SupportStatus, SupportStatus | null> = { new: 'in_progress', in_progress: 'resolved', resolved: 'closed', closed: null };
const label = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase());

export function SupportPage() {
  const query = usePlatformSupport();
  const [search, setSearch] = useState('');
  const [companyId, setCompanyId] = useState('all');
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [pendingStatus, setPendingStatus] = useState<SupportStatus | null>(null);
  const [assignee, setAssignee] = useState('Quick ERP Support');
  const [reply, setReply] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const companies = useMemo(() => {
    const entries = new Map<string, string>();
    for (const ticket of query.data ?? []) entries.set(ticket.tenantId, ticket.companyName);
    return [...entries].map(([id, name]) => ({ id, name })).sort((left, right) => left.name.localeCompare(right.name));
  }, [query.data]);

  const rows = useMemo(
    () =>
      (query.data ?? []).filter(
        (ticket) =>
          (companyId === 'all' || ticket.tenantId === companyId) &&
          (status === 'all' || ticket.status === status) &&
          (priority === 'all' || ticket.priority === priority) &&
          `${ticket.ticketNumber} ${ticket.companyName} ${ticket.subject}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
      ),
    [companyId, priority, query.data, search, status],
  );

  const openTicket = (ticket: SupportTicket) => {
    setSelected(ticket);
    setPendingStatus(ticket.status);
    setAssignee(ticket.assignedSupportUser?.name ?? 'Quick ERP Support');
    setReply('');
  };

  const save = async () => {
    if (!selected) return;
    try {
      const updated = await query.update({
        ticketId: selected.id,
        status: pendingStatus ?? selected.status,
        assignee,
        reply,
      });
      setSelected(updated);
      setPendingStatus(updated.status);
      setReply('');
      appToast.success('Support ticket updated.');
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to update support ticket.');
    }
  };

  const remove = async () => {
    if (!selected) return;
    try {
      await query.delete(selected.id);
      setSelected(null);
      setConfirmDelete(false);
      appToast.success('Closed ticket deleted.');
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to delete support ticket.');
    }
  };

  const upcoming = selected ? nextStatus[selected.status] : null;

  return (
    <PageContainer>
      <PageHeader
        title="Platform Support Management"
        description="Only tickets explicitly sent by a company tenant administrator appear here."
      />

      <div className="glass-card overflow-hidden rounded-2xl">
        {/* Search & Filter Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/70 p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              aria-label="Search tickets"
              placeholder="Search ticket, company or subject..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200/90 bg-white/85 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-purple-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
            <div className="sm:w-44">
              <Select
                aria-label="Filter by company"
                value={companyId}
                onChange={(event) => setCompanyId(event.target.value)}
                options={[
                  { value: 'all', label: 'All companies' },
                  ...companies.map((company) => ({ value: company.id, label: company.name })),
                ]}
              />
            </div>
            <div className="sm:w-36">
              <Select
                aria-label="Filter by status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                options={['all', ...statuses].map((value) => ({
                  value,
                  label: value === 'all' ? 'All statuses' : label(value),
                }))}
              />
            </div>
            <div className="sm:w-36">
              <Select
                aria-label="Filter by priority"
                value={priority}
                onChange={(event) => setPriority(event.target.value)}
                options={['all', 'low', 'medium', 'high', 'urgent'].map((value) => ({
                  value,
                  label: value === 'all' ? 'All priorities' : label(value),
                }))}
              />
            </div>
            <button
              type="button"
              title="Refresh support tickets"
              aria-label="Refresh support tickets"
              onClick={() => void query.refetch()}
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/85 text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
            >
              <RefreshCw size={16} className={query.isFetching ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Table */}
        {query.isLoading ? (
          <div className="p-6">
            <Skeleton height={160} />
          </div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900">No escalated support tickets</p>
            <p className="mt-1 text-xs text-slate-500">
              Tickets appear after a tenant administrator sends them to super admin.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/70 bg-slate-50/60 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">Ticket</th>
                  <th className="px-4 py-3.5">Company</th>
                  <th className="px-4 py-3.5">Subject</th>
                  <th className="px-4 py-3.5">Priority</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60">
                {rows.map((ticket, idx) => {
                  const badgeColor = BADGE_COLORS[idx % BADGE_COLORS.length];
                  return (
                    <tr
                      key={ticket.id}
                      onClick={() => openTicket(ticket)}
                      className="cursor-pointer transition-colors hover:bg-purple-50/40"
                    >
                      <td className="px-5 py-4 font-mono text-xs font-semibold text-[#6d28d9]">
                        {ticket.ticketNumber}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex size-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white shadow-2xs ${badgeColor}`}
                          >
                            {ticket.companyName.charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900">{ticket.companyName}</div>
                            <div className="truncate text-xs text-slate-500">{ticket.tenantId}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 font-medium text-slate-800">{ticket.subject}</td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-lg px-2.5 py-0.5 text-xs font-semibold capitalize ${
                            ticket.priority === 'urgent' || ticket.priority === 'high'
                              ? 'bg-rose-100 text-rose-700'
                              : ticket.priority === 'medium'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-sky-100 text-sky-700'
                          }`}
                        >
                          {ticket.priority}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            ticket.status === 'resolved'
                              ? 'bg-emerald-100 text-emerald-700'
                              : ticket.status === 'in_progress'
                                ? 'bg-sky-100 text-sky-700'
                                : ticket.status === 'closed'
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-purple-100 text-[#6d28d9]'
                          }`}
                        >
                          <span
                            className={`size-1.5 rounded-full ${
                              ticket.status === 'resolved'
                                ? 'bg-[#00b85c]'
                                : ticket.status === 'in_progress'
                                  ? 'bg-sky-500'
                                  : ticket.status === 'closed'
                                    ? 'bg-slate-400'
                                    : 'bg-[#6d28d9]'
                            }`}
                          />
                          {label(ticket.status)}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-xs font-medium text-slate-600">
                        {new Date(ticket.updatedAt).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    <Modal
      isOpen={Boolean(selected)}
      title={selected ? `${selected.ticketNumber} · ${selected.companyName}` : 'Support ticket'}
      maxWidth="840px"
      onClose={() => setSelected(null)}
      footer={
        selected ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div>
              {selected.status === 'closed' && (
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<Trash2 size={15} />}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete Closed Ticket
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setSelected(null)}>
                Close
              </Button>
              <Button
                size="sm"
                className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white hover:from-[#7c3aed] hover:to-[#5b21b6]"
                isLoading={query.isUpdating}
                onClick={() => void save()}
              >
                Save Ticket Update
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      {selected && (
        <div className="space-y-5">
          {/* Ticket Header Summary */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-slate-900">{selected.subject}</h2>
                <p className="mt-1 text-sm text-slate-600">{selected.description}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span
                  className={`inline-flex rounded-lg px-2.5 py-0.5 text-xs font-semibold capitalize ${
                    selected.priority === 'urgent' || selected.priority === 'high'
                      ? 'bg-rose-100 text-rose-700'
                      : selected.priority === 'medium'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-sky-100 text-sky-700'
                  }`}
                >
                  {selected.priority}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    selected.status === 'resolved'
                      ? 'bg-emerald-100 text-emerald-700'
                      : selected.status === 'in_progress'
                        ? 'bg-sky-100 text-sky-700'
                        : selected.status === 'closed'
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-purple-100 text-[#6d28d9]'
                  }`}
                >
                  {label(selected.status)}
                </span>
              </div>
            </div>
            <p className="mt-2.5 text-xs font-medium text-slate-500">
              Created by <span className="text-slate-700">{selected.createdBy.name}</span> ·{' '}
              {new Date(selected.createdAt).toLocaleString()}
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-12">
            {/* Conversation Thread */}
            <div className="md:col-span-7">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Conversation ({selected.conversation.length})
              </div>
              <div className="max-h-64 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                {selected.conversation.length ? (
                  selected.conversation.map((message) => {
                    const isSupport = message.author.name.toLowerCase().includes('support');
                    return (
                      <div
                        key={message.id}
                        className={`rounded-xl border p-3 ${
                          isSupport
                            ? 'border-purple-200/80 bg-purple-50/70'
                            : 'border-slate-200/80 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`flex size-6 items-center justify-center rounded-full text-[11px] font-bold text-white ${
                                isSupport ? 'bg-[#6d28d9]' : 'bg-slate-600'
                              }`}
                            >
                              {message.author.name.charAt(0).toUpperCase()}
                            </span>
                            <strong className="text-xs font-semibold text-slate-900">
                              {message.author.name}
                            </strong>
                          </div>
                          <time className="text-[11px] text-slate-500">
                            {new Date(message.createdAt).toLocaleString()}
                          </time>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap pl-8 text-xs leading-relaxed text-slate-700">
                          {message.message}
                        </p>
                      </div>
                    );
                  })
                ) : (
                  <p className="py-8 text-center text-xs text-slate-500">No conversation messages yet.</p>
                )}
              </div>
            </div>

            {/* Ticket Controls */}
            <div className="space-y-3.5 md:col-span-5">
              <FormField label="Assign support staff">
                <TextInput value={assignee} onChange={(event) => setAssignee(event.target.value)} />
              </FormField>
              {upcoming && (
                <FormField label="Ticket status">
                  <Select
                    aria-label="Next ticket status"
                    value={pendingStatus ?? selected.status}
                    onChange={(event) => setPendingStatus(event.target.value as SupportStatus)}
                    options={[
                      { value: selected.status, label: label(selected.status) },
                      { value: upcoming, label: label(upcoming) },
                    ]}
                  />
                </FormField>
              )}
              {selected.status !== 'closed' && (
                <FormField label="Reply to tenant administrator">
                  <Textarea
                    rows={4}
                    placeholder="Write a response..."
                    value={reply}
                    onChange={(event) => setReply(event.target.value)}
                  />
                </FormField>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
    <ConfirmDialog isOpen={confirmDelete} title="Delete closed ticket" message={`Permanently delete ${selected?.ticketNumber ?? 'this ticket'}? This cannot be undone.`} confirmLabel="Delete Ticket" variant="danger" isLoading={query.isUpdating} onCancel={() => setConfirmDelete(false)} onConfirm={() => void remove()} />
  </PageContainer>
  );
}
