import { formatDateTime } from '@/shared/utils/formatters';
import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Download, ExternalLink, MessageSquare, Paperclip, Send, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { useBranch } from '@/core/branch/branch-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { documentService } from '@/features/documents/documentService';
import { Button } from '@/shared/components/common/Button';
import { Card } from '@/shared/components/common/Card';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { FileUpload } from '@/shared/components/forms/FileUpload';
import { FormField } from '@/shared/components/forms/FormField';
import { Select } from '@/shared/components/forms/Select';
import { Textarea } from '@/shared/components/forms/Textarea';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { appToast } from '@/shared/utils/toast';
import { SupportPriorityBadge, SupportStatusBadge } from '../components/SupportBadges';
import { supportCategoryLabels } from '../components/supportLabels';
import { useSupportActions, useSupportScope, useSupportTicket } from '../hooks/useSupportTickets';
import { supportReplySchema } from '../schemas/supportSchemas';
import { supportTicketService } from '../services/supportTicketService';
import type { SupportStatus } from '../types/support';

type ReplyValues = z.infer<typeof supportReplySchema>;
const label = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase());
const nextStatus: Record<SupportStatus, SupportStatus | null> = { new: 'in_progress', in_progress: 'resolved', resolved: 'closed', closed: null };

export function SupportTicketDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { branches } = useBranch();
  const { hasPermission } = usePermissions();
  const scope = useSupportScope();
  const query = useSupportTicket(id);
  const actions = useSupportActions();
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState('');
  const [confirmation, setConfirmation] = useState<'close' | 'delete' | null>(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<ReplyValues>({ resolver: zodResolver(supportReplySchema), defaultValues: { message: '' } });

  if (query.isLoading) return <PageContainer><Card role="status">Loading support ticket...</Card></PageContainer>;
  if (query.isError || !query.data) return <PageContainer><ErrorState title="Support ticket unavailable" message="The ticket does not exist or is outside your permitted scope." onRetry={() => void query.refetch()} /></PageContainer>;

  const ticket = query.data;
  const canManage = Boolean(scope?.isTenantAdministrator);
  const isEscalated = Boolean(ticket.sentToSuperAdminAt);
  const canReply = canManage && isEscalated && ticket.status !== 'closed';
  const canUpload = canReply && hasPermission('documents.upload') && hasPermission('documents.view');
  const upcomingStatus = nextStatus[ticket.status];
  const branchName = ticket.branchId ? branches.find((branch) => branch.id === ticket.branchId)?.name ?? ticket.branchId : 'Company-wide';

  const runStatus = async (status: SupportStatus) => {
    try { await actions.changeStatus({ ticketId: ticket.id, status }); appToast.success(`Ticket status changed to ${label(status)}.`); setConfirmation(null); }
    catch (error) { appToast.error(error instanceof Error ? error.message : 'Unable to update status.'); }
  };
  const sendToSuperAdmin = async () => {
    try { await actions.sendToSuperAdmin(ticket.id); appToast.success('Ticket sent to super admin. Conversation is now available.'); }
    catch (error) { appToast.error(error instanceof Error ? error.message : 'Unable to send ticket to super admin.'); }
  };
  const deleteTicket = async () => {
    try { await actions.delete(ticket.id); appToast.success('Closed ticket deleted.'); navigate('/support/tickets'); }
    catch (error) { appToast.error(error instanceof Error ? error.message : 'Unable to delete ticket.'); }
  };
  const addFile = (file: File) => { try { documentService.validateFile(file); if (files.length >= 5) throw new Error('A reply can include up to 5 attachments.'); setFiles((current) => [...current, file]); setFileError(''); } catch (error) { setFileError(error instanceof Error ? error.message : 'Invalid attachment.'); } };
  const submitReply = handleSubmit(async ({ message }) => { try { await actions.reply({ ticketId: ticket.id, message, attachments: files }); reset(); setFiles([]); setFileError(''); appToast.success('Reply added.'); } catch (error) { appToast.error(error instanceof Error ? error.message : 'Unable to add reply.'); } });
  const download = (documentId: string, preview = false) => { if (!scope) return; try { const file = supportTicketService.downloadAttachment(scope, documentId); if (preview) window.open(file.url, '_blank', 'noopener,noreferrer'); else { const link = window.document.createElement('a'); link.href = file.url; link.download = file.name; link.click(); } } catch (error) { appToast.error(error instanceof Error ? error.message : 'Attachment unavailable.'); } };

  return <PageContainer>
    <PageHeader title={`${ticket.ticketNumber} · ${ticket.subject}`} description={isEscalated ? 'This ticket is shared with super admin.' : 'This ticket is being handled inside your company.'} actions={<Button variant="secondary" onClick={() => navigate('/support/tickets')}>Back to tickets</Button>} />
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5">
        <Card><div className="flex flex-wrap items-center gap-2"><SupportStatusBadge status={ticket.status} /><SupportPriorityBadge priority={ticket.priority} /><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{supportCategoryLabels[ticket.category]}</span>{isEscalated && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">Sent to super admin</span>}</div><h2 className="mt-5 text-sm font-semibold text-slate-900">Issue description</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-700">{ticket.description}</p>{(ticket.relatedModule || ticket.relatedRecordReference || ticket.relatedRecordId) && <div className="mt-5 rounded-lg bg-slate-50 p-3 text-sm"><strong>Related record:</strong> {ticket.relatedModule ? label(ticket.relatedModule) : 'Module not specified'} · {ticket.relatedRecordReference ?? ticket.relatedRecordId ?? 'No reference'}</div>}</Card>
        <Card><div className="flex items-center gap-2"><Paperclip size={18} className="text-slate-500" /><h2 className="font-semibold text-slate-900">Attachments</h2></div>{ticket.attachments.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2">{ticket.attachments.map((attachment) => <div key={attachment.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200 p-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{attachment.name}</p><p className="text-xs text-slate-500">{Math.ceil(attachment.sizeBytes / 1024)} KB</p></div><div className="flex shrink-0 gap-1">{(attachment.mimeType.startsWith('image/') || attachment.mimeType === 'application/pdf') && <Button size="sm" variant="ghost" leftIcon={<ExternalLink size={14} />} onClick={() => download(attachment.id, true)}>Preview</Button>}<Button size="sm" variant="ghost" leftIcon={<Download size={14} />} onClick={() => download(attachment.id)}>Download</Button></div></div>)}</div> : <p className="mt-3 text-sm text-slate-500">No attachments.</p>}</Card>
        {isEscalated ? <Card><div className="flex items-center gap-2"><MessageSquare size={18} className="text-slate-500" /><h2 className="font-semibold text-slate-900">Tenant admin and super admin conversation</h2></div><div className="mt-4 space-y-3">{ticket.conversation.length ? ticket.conversation.map((message) => <div key={message.id} className={`rounded-xl border p-4 ${message.authorType === 'quick_erp_support' ? 'border-blue-200 bg-blue-50/50' : 'border-slate-200 bg-white'}`}><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-semibold text-slate-900">{message.author.name}<span className="ml-2 text-xs font-normal text-slate-500">{message.authorType === 'quick_erp_support' ? 'Super admin' : 'Tenant administrator'}</span></p><time className="text-xs text-slate-500">{formatDateTime(message.createdAt)}</time></div><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{message.message}</p></div>) : <p className="text-sm text-slate-500">No replies yet.</p>}</div>{canReply && <form className="mt-5 border-t border-slate-200 pt-5" onSubmit={submitReply}><FormField label="Add reply" htmlFor="support-reply" required error={errors.message?.message}><Textarea id="support-reply" rows={4} {...register('message')} /></FormField>{canUpload && <div className="mt-3"><FileUpload label="Attach file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv" maxSizeMb={10} onFileSelect={addFile} onError={setFileError} error={fileError} /><div className="mt-2 flex flex-wrap gap-2">{files.map((file, index) => <button key={`${file.name}-${index}`} type="button" onClick={() => setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">{file.name} ×</button>)}</div></div>}<div className="mt-4 flex justify-end"><Button type="submit" isLoading={actions.isReplying}>Send Reply</Button></div></form>}</Card> : <Card><div className="flex items-start gap-3"><MessageSquare size={18} className="mt-0.5 text-slate-500" /><div><h2 className="font-semibold text-slate-900">Company-only ticket</h2><p className="mt-1 text-sm text-slate-600">The conversation opens only after the tenant administrator sends this ticket to super admin.</p></div></div></Card>}
      </div>
      <aside className="space-y-5">
        <Card><h2 className="font-semibold text-slate-900">Ticket details</h2><dl className="mt-4 space-y-3 text-sm"><div><dt className="text-slate-500">Company</dt><dd className="font-medium text-slate-900">{ticket.companyName}</dd></div><div><dt className="text-slate-500">Reporter</dt><dd className="font-medium text-slate-900">{ticket.createdBy.name}</dd></div><div><dt className="text-slate-500">Super admin</dt><dd className="font-medium text-slate-900">{isEscalated ? `Sent${ticket.sentToSuperAdminBy ? ` by ${ticket.sentToSuperAdminBy.name}` : ''}` : 'Not sent'}</dd></div><div><dt className="text-slate-500">Branch</dt><dd className="font-medium text-slate-900">{branchName}</dd></div><div><dt className="text-slate-500">Created</dt><dd>{formatDateTime(ticket.createdAt)}</dd></div><div><dt className="text-slate-500">Updated</dt><dd>{formatDateTime(ticket.updatedAt)}</dd></div></dl>{canManage && <div className="mt-5 space-y-3 border-t border-slate-200 pt-4">{!isEscalated && ticket.status !== 'closed' && <Button className="w-full" leftIcon={<Send size={16} />} isLoading={actions.isUpdating} onClick={() => void sendToSuperAdmin()}>Send Ticket to Super Admin</Button>}{upcomingStatus && <label className="block text-xs font-semibold text-slate-600">Next status<Select className="mt-1" value="" disabled={actions.isUpdating} onChange={() => upcomingStatus === 'closed' ? setConfirmation('close') : void runStatus(upcomingStatus)} options={[{ value: '', label: 'Choose transition', disabled: true }, { value: upcomingStatus, label: label(upcomingStatus) }]} /></label>}{ticket.status === 'closed' && <Button className="w-full" variant="danger" leftIcon={<Trash2 size={16} />} onClick={() => setConfirmation('delete')}>Delete Closed Ticket</Button>}</div>}</Card>
        <Card><h2 className="font-semibold text-slate-900">Status timeline</h2><ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-4">{[...ticket.timeline].sort((left, right) => right.createdAt.localeCompare(left.createdAt)).map((event) => <li key={event.id}><SupportStatusBadge status={event.status} /><p className="mt-1 text-sm font-medium text-slate-800">{event.label}</p><p className="text-xs text-slate-500">{event.actorName} · {formatDateTime(event.createdAt)}</p></li>)}</ol></Card>
      </aside>
    </div>
    <ConfirmDialog isOpen={confirmation === 'close'} title="Close support ticket" message={`Close ${ticket.ticketNumber}? Closed tickets cannot receive replies and may be deleted.`} confirmLabel="Close Ticket" variant="danger" isLoading={actions.isUpdating} onCancel={() => setConfirmation(null)} onConfirm={() => void runStatus('closed')} />
    <ConfirmDialog isOpen={confirmation === 'delete'} title="Delete closed ticket" message={`Permanently delete ${ticket.ticketNumber}? This cannot be undone.`} confirmLabel="Delete Ticket" variant="danger" isLoading={actions.isUpdating} onCancel={() => setConfirmation(null)} onConfirm={() => void deleteTicket()} />
  </PageContainer>;
}
