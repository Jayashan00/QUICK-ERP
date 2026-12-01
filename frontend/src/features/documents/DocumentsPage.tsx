import { formatDate } from '@/shared/utils/formatters';
import { ModuleDashboardPanel } from '@/features/dashboard/components/ModuleDashboard';
import { useSearchParams } from 'react-router-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTenant } from '@/core/tenant/tenant-context';
import { useBranch } from '@/core/branch/branch-context';
import { useAuth } from '@/core/auth/auth-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { TENANT_PERMISSIONS as P } from '@/core/permissions';
import { customerService } from '@/features/customers/services/customerService';
import { supplierService } from '@/features/suppliers/services/supplierService';
import { hrService } from '@/features/hr/hrService';
import { projectService } from '@/features/projects/projectService';
import { salesStore } from '@/features/sales/services/salesStore';
import { purchasingStore } from '@/features/purchases/services/purchasingStore';
import { productStore } from '@/features/products/services/productStore';
import { accountingService } from '@/features/accounting/accountingService';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Button } from '@/shared/components/common/Button';
import { Card } from '@/shared/components/common/Card';
import { Modal } from '@/shared/components/common/Modal';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { Select } from '@/shared/components/forms/Select';
import { appToast } from '@/shared/utils/toast';
import { documentService as svc, type CompanyDocument, type DocumentModule, type DocumentScope, type UploadInput } from './documentService';

type LinkOption = { type: DocumentModule; id: string; reference: string; label: string; branchId: string };

const modules: DocumentModule[] = ['Company', 'Customer', 'Supplier', 'Employee', 'Project', 'Sales', 'Purchase', 'Inventory', 'Accounting', 'Support'];
const schema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(160),
  category: z.string().min(1, 'Choose a category.'),
  description: z.string(),
  expiryDate: z.string(),
  reminderDate: z.string(),
  entityType: z.enum(modules as [DocumentModule, ...DocumentModule[]]),
  entityId: z.string().min(1, 'Choose a linked record.'),
  sensitive: z.boolean(),
}).superRefine((value, ctx) => {
  if (value.expiryDate && !z.iso.date().safeParse(value.expiryDate).success) ctx.addIssue({ code: 'custom', path: ['expiryDate'], message: 'Enter a valid expiry date.' });
  if (value.reminderDate && (!z.iso.date().safeParse(value.reminderDate).success || !value.expiryDate || value.reminderDate > value.expiryDate)) ctx.addIssue({ code: 'custom', path: ['reminderDate'], message: 'Reminder must be on or before expiry.' });
});
type FormValues = z.infer<typeof schema>;

function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
    <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
      <thead className="bg-slate-50"><tr>{headers.map((header) => <th key={header} scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">{header}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column} className="px-4 py-3 align-top">{cell}</td>)}</tr>)}</tbody>
    </table>
    {!rows.length && <p className="p-8 text-center text-sm text-slate-500">No documents match these filters.</p>}
  </div>;
}

function UploadForm({ initial, categories, links, canSensitive, onSave, onCancel }: { initial?: CompanyDocument; categories: { id: string; name: string; active: boolean }[]; links: LinkOption[]; canSensitive: boolean; onSave: (values: FormValues, file: File | null, progress: (value: number) => void) => Promise<void>; onCancel: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [progress, setProgress] = useState(0);
  const { register, watch, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: initial?.title ?? '',
      category: initial?.category ?? '',
      description: initial?.description ?? '',
      expiryDate: initial?.expiryDate ?? '',
      reminderDate: initial?.reminderDate ?? '',
      entityType: initial?.entityType ?? 'Company',
      entityId: initial?.entityId ?? 'company',
      sensitive: initial?.sensitive ?? false,
    },
  });
  const type = watch('entityType');
  const options = links.filter((row) => row.type === type);
  const submit = async (values: FormValues) => {
    if (!initial && !file) { setFileError('Select a file.'); return; }
    if (values.sensitive && !canSensitive) { setFileError('Sensitive document permission is required.'); return; }
    await onSave(values, file, setProgress);
  };

  return <form className="space-y-4" onSubmit={handleSubmit(submit)}>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block text-sm">Title<input {...register('title')} className="mt-1 w-full rounded-lg border p-2" />{errors.title && <span className="text-xs text-red-700">{errors.title.message}</span>}</label>
      <label className="block text-sm">Category<select {...register('category')} className="mt-1 w-full rounded-lg border p-2"><option value="">Choose category</option>{categories.filter((row) => row.active || row.id === initial?.category).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select>{errors.category && <span className="text-xs text-red-700">{errors.category.message}</span>}</label>
      <label className="block text-sm">Module<select {...register('entityType')} disabled={Boolean(initial)} className="mt-1 w-full rounded-lg border p-2">{modules.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label className="block text-sm">Linked record<select {...register('entityId')} disabled={Boolean(initial)} className="mt-1 w-full rounded-lg border p-2"><option value="">Choose record</option>{options.map((row) => <option key={`${row.type}-${row.id}`} value={row.id}>{row.label}</option>)}</select>{errors.entityId && <span className="text-xs text-red-700">{errors.entityId.message}</span>}</label>
      <label className="block text-sm">Expiry date<input type="date" {...register('expiryDate')} className="mt-1 w-full rounded-lg border p-2" />{errors.expiryDate && <span className="text-xs text-red-700">{errors.expiryDate.message}</span>}</label>
      <label className="block text-sm">Reminder date<input type="date" {...register('reminderDate')} className="mt-1 w-full rounded-lg border p-2" />{errors.reminderDate && <span className="text-xs text-red-700">{errors.reminderDate.message}</span>}</label>
    </div>
    <label className="block text-sm">Description<textarea {...register('description')} className="mt-1 min-h-20 w-full rounded-lg border p-2" /></label>
    {canSensitive && <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...register('sensitive')} />Sensitive document</label>}
    {!initial && <label className="block rounded-lg border-2 border-dashed border-slate-300 p-5 text-sm">Select or drop a file (PDF, Word, Excel, image, text or CSV; max 10 MB)<input type="file" className="mt-2 block w-full" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.txt,.csv" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setFileError(''); }} onDrop={(event) => { event.preventDefault(); setFile(event.dataTransfer.files[0] ?? null); setFileError(''); }} onDragOver={(event) => event.preventDefault()} />{file && <span className="mt-2 block">{file.name} ({Math.round(file.size / 1024)} KB)</span>}</label>}
    {fileError && <p role="alert" className="text-sm text-red-700">{fileError}</p>}
    {progress > 0 && <div role="status"><p className="text-xs">Upload {progress}%</p><progress className="w-full" value={progress} max={100} /></div>}
    <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : initial ? 'Save metadata' : 'Upload'}</Button></div>
  </form>;
}

function VersionForm({ onSave, onCancel }: { onSave: (file: File, notes: string, progress: (value: number) => void) => Promise<void>; onCancel: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); if (!file || !notes.trim()) { setError('Choose a file and enter version notes.'); return; } setBusy(true); try { await onSave(file, notes, setProgress); } finally { setBusy(false); } }}>
    <label className="block text-sm">New file<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.txt,.csv" className="mt-1 block w-full" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
    <label className="block text-sm">Version notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {progress > 0 && <progress className="w-full" value={progress} max={100} />}
    <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit" disabled={busy}>Upload version</Button></div>
  </form>;
}

export function DocumentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const recordId = searchParams.get('record');
  const { tenantId } = useTenant();
  const { branchId, branches } = useBranch();
  const { user } = useAuth();
  const { permissions, hasPermission } = usePermissions();
  const client = useQueryClient();
  const [branchFilter, setBranchFilter] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [module, setModule] = useState('');
  const [expiry, setExpiry] = useState('');
  const [mimeType, setMimeType] = useState('');
  const [uploadedBy, setUploadedBy] = useState('');
  const [linkedRecord, setLinkedRecord] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<'recent' | 'updated' | 'title' | 'expiry'>('recent');
  const [page, setPage] = useState(1);
  const [archived, setArchived] = useState(false);
  const [modal, setModal] = useState<'upload' | 'edit' | 'version' | null>(null);
  const [selected, setSelected] = useState<string | null>(recordId);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => { if (recordId) setSelected(recordId); }, [recordId]);

  const scope: DocumentScope = { tenantId: tenantId ?? '', branchId: branchId ?? '', permittedBranchIds: branches.map((row) => row.id) };
  const actor = { id: user?.id ?? 'unknown', name: user?.name ?? 'Unknown user' };
  const linksQuery = useQuery({
    queryKey: ['document-links', tenantId, branches.map((row) => row.id).join(',')],
    enabled: Boolean(tenantId && branches.length),
    queryFn: async (): Promise<LinkOption[]> => {
      const [customerPages, supplierPage] = await Promise.all([Promise.all(branches.map((branch) => customerService.getCustomers({ tenantId: tenantId!, branchId: branch.id }, { pageSize: 1000 }))), supplierService.getSuppliers(tenantId!, { pageSize: 1000 })]);
      const visible = (tenant: string, branch: string) => tenant === tenantId && branches.some((row) => row.id === branch);
      return [
        { type: 'Company', id: 'company', reference: tenantId!, label: 'Company documents', branchId: branchId ?? branches[0].id },
        ...customerPages.flatMap((page) => page.data.map((row): LinkOption => ({ type: 'Customer', id: row.id, reference: row.code, label: `${row.code} · ${row.name}`, branchId: row.branchId }))),
        ...supplierPage.data.map((row): LinkOption => ({ type: 'Supplier', id: row.id, reference: row.code, label: `${row.code} · ${row.name}`, branchId: branchId ?? branches[0].id })),
        ...hrService.employees(scope).map((row): LinkOption => ({ type: 'Employee', id: row.id, reference: row.employeeCode, label: `${row.employeeCode} · ${row.firstName} ${row.lastName}`, branchId: row.branchId })),
        ...projectService.projects(scope).map((row): LinkOption => ({ type: 'Project', id: row.id, reference: row.code, label: `${row.code} · ${row.name}`, branchId: row.branchId })),
        ...salesStore.invoices().filter((row) => visible(row.tenantId, row.branchId)).map((row): LinkOption => ({ type: 'Sales', id: row.id, reference: row.referenceNumber, label: row.referenceNumber, branchId: row.branchId })),
        ...purchasingStore.invoices().filter((row) => visible(row.tenantId, row.branchId)).map((row): LinkOption => ({ type: 'Purchase', id: row.id, reference: row.referenceNumber, label: row.referenceNumber, branchId: row.branchId })),
        ...productStore.all().filter((row) => row.tenantId === tenantId).map((row): LinkOption => ({ type: 'Inventory', id: row.id, reference: row.sku, label: `${row.sku} · ${row.name}`, branchId: branchId ?? branches[0].id })),
        ...accountingService.journals(scope).map((row): LinkOption => ({ type: 'Accounting', id: row.id, reference: row.reference, label: row.reference, branchId: row.branchId })),
      ];
    },
  });
  const query = useQuery({
    queryKey: ['documents', tenantId, branchId, branches.map((row) => row.id).join(','), permissions.join(','), branchFilter, search, category, module, expiry, mimeType, uploadedBy, linkedRecord, from, to, sort, page, archived],
    enabled: Boolean(tenantId && branchId),
    queryFn: async () => {
      await new Promise((resolve) => setTimeout(resolve, 90));
      return svc.list(scope, permissions, { search, branchId: branchFilter, category, module, expiry: expiry as 'active' | 'expiring' | 'expired' || undefined, mimeType, uploadedBy, entityId: linkedRecord, from, to, sort, page, pageSize: 10, archived });
    },
  });

  const refresh = () => client.invalidateQueries({ queryKey: ['documents'] });
  const categories = svc.categories(scope);
  const rows = query.data?.data ?? [];
  const detail = selected ? rows.find((row) => row.id === selected) ?? (tenantId && branchId ? (() => { try { return svc.get(scope, permissions, selected); } catch { return null; } })() : null) : null;

  const run = async (fn: () => unknown | Promise<unknown>, success: string) => {
    try { await fn(); await refresh(); setModal(null); setConfirm(null); appToast.success(success); }
    catch (error) { appToast.error(error instanceof Error ? error.message : 'Document action failed.'); }
  };
  const upload = async (values: FormValues, file: File | null, progress: (value: number) => void) => {
    if (!file) return;
    const link = linksQuery.data?.find((row) => row.type === values.entityType && row.id === values.entityId);
    if (!link) { appToast.error('Choose an existing linked record.'); return; }
    const input: UploadInput = { title: values.title, category: values.category, description: values.description, expiryDate: values.expiryDate, reminderDate: values.reminderDate, entityType: values.entityType, entityId: link.id, entityReference: link.reference, branchId: link.branchId, sensitive: values.sensitive };
    await run(() => svc.upload(scope, permissions, actor, file, input, progress), 'Document uploaded.');
  };
  const update = async (values: FormValues) => { if (!detail) return; await run(() => svc.update(scope, permissions, actor, detail.id, values), 'Document metadata updated.'); };
  const download = (id: string, version?: number) => {
    try { const file = svc.download(scope, permissions, actor, id, version); const anchor = document.createElement('a'); anchor.href = file.url; anchor.download = file.name; anchor.click(); void refresh(); }
    catch (error) { appToast.error(error instanceof Error ? error.message : 'Download unavailable.'); }
  };
  const preview = (id: string) => {
    try { svc.view(scope, permissions, actor, id); setSelected(id); const next = new URLSearchParams(searchParams); next.set('record', id); setSearchParams(next, { replace: true }); void refresh(); }
    catch (error) { appToast.error(error instanceof Error ? error.message : 'Preview unavailable.'); }
  };
  const closeDetail = () => {
    setSelected(null);
    const next = new URLSearchParams(searchParams);
    next.delete('record');
    setSearchParams(next, { replace: true });
  };

  const latestPdfUrl = detail?.versions.length
    ? detail.versions[detail.versions.length - 1].url ?? detail.url ?? detail.previewUrl
    : detail?.url ?? detail?.previewUrl;
  const latestPdf = detail?.mimeType === 'application/pdf' && latestPdfUrl;

  return <PageContainer>
    <PageHeader title="Document management" description="Company document library, linked records, versions, expiry and access history." />
    {query.isLoading || linksQuery.isLoading ? <Card role="status">Loading documents…</Card> :
      query.isError || linksQuery.isError ? <ErrorState title="Unable to load documents" message="Try again." onRetry={() => { void query.refetch(); void linksQuery.refetch(); }} /> :
        <div className="space-y-5">
          <ModuleDashboardPanel module="documents" />
          {hasPermission(P.DOCUMENTS.UPLOAD) && <div className="flex justify-end"><Button onClick={() => setModal('upload')}>Upload document</Button></div>}
          <Card><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs">Branch<Select value={branchFilter} onChange={(event) => { setBranchFilter(event.target.value); setPage(1); }} options={[{ value: '', label: 'All permitted branches' }, ...branches.map((row) => ({ value: row.id, label: row.name }))]} /></label>
            <label className="text-xs">Search<input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} className="mt-1 w-full rounded border p-2" placeholder="Title, file or linked record" /></label>
            <label className="text-xs">Category<Select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }} options={[{ value: '', label: 'All categories' }, ...categories.map((row) => ({ value: row.id, label: row.name }))]} /></label>
            <label className="text-xs">Module<Select value={module} onChange={(event) => { setModule(event.target.value); setPage(1); }} options={[{ value: '', label: 'All modules' }, ...modules.map((value) => ({ value, label: value }))]} /></label>
            <label className="text-xs">Expiry<Select value={expiry} onChange={(event) => { setExpiry(event.target.value); setPage(1); }} options={[{ value: '', label: 'Any expiry' }, { value: 'active', label: 'Active' }, { value: 'expiring', label: 'Expiring soon' }, { value: 'expired', label: 'Expired' }]} /></label>
            <label className="text-xs">Linked record<Select value={linkedRecord} onChange={(event) => { setLinkedRecord(event.target.value); setPage(1); }} options={[{ value: '', label: 'All records' }, ...(linksQuery.data ?? []).map((row) => ({ value: row.id, label: row.label }))]} /></label>
            <label className="text-xs">Uploaded by<input value={uploadedBy} onChange={(event) => { setUploadedBy(event.target.value); setPage(1); }} className="mt-1 w-full rounded border p-2" /></label>
            <label className="text-xs">File type<Select value={mimeType} onChange={(event) => { setMimeType(event.target.value); setPage(1); }} options={[{ value: '', label: 'All file types' }, ...[...new Set(svc.list(scope, permissions, { pageSize: 1000 }).data.map((row) => row.mimeType))].map((value) => ({ value, label: value }))]} /></label>
            <label className="text-xs">Sort<Select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} options={[{ value: 'recent', label: 'Recent uploads' }, { value: 'updated', label: 'Recently updated' }, { value: 'title', label: 'Title' }, { value: 'expiry', label: 'Expiry date' }]} /></label>
            <label className="text-xs">From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
            <label className="text-xs">To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={archived} onChange={(event) => { setArchived(event.target.checked); setPage(1); }} />Archived only</label>
          </div></Card>
          <Table
            headers={['Document', 'Category', 'Linked record', 'Uploaded', 'Expiry', 'Version', 'Actions']}
            rows={rows.map((row) => [
              <div><button className="font-medium text-blue-700" onClick={() => preview(row.id)}>{row.title}</button><p className="text-xs text-slate-500">{row.name} · {Math.ceil(row.sizeBytes / 1024)} KB{row.sensitive ? ' · Sensitive' : ''}</p></div>,
              categories.find((item) => item.id === row.category)?.name ?? row.category,
              `${row.entityType} · ${row.entityReference}`,
              <div>{formatDate(row.uploadedAt)}<p className="text-xs">{row.uploadedBy}</p></div>,
              `${row.expiryDate ?? '—'} · ${svc.expiryStatus(row)}`,
              `v${row.versions.length}`,
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" onClick={() => preview(row.id)}>View</Button>
                {hasPermission(P.DOCUMENTS.DOWNLOAD) && <Button size="sm" variant="ghost" onClick={() => download(row.id)}>Download</Button>}
                {hasPermission(P.DOCUMENTS.ARCHIVE) && !row.archived && <Button size="sm" variant="secondary" onClick={() => setConfirm(row.id)}>Archive</Button>}
              </div>,
            ])}
          />
          <div className="flex items-center justify-between text-sm">
            <span>{query.data?.total ?? 0} documents · Page {page}</span>
            <div className="flex gap-2"><Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" variant="secondary" disabled={page * 10 >= (query.data?.total ?? 0)} onClick={() => setPage(page + 1)}>Next</Button></div>
          </div>
        </div>
    }

    <Modal isOpen={Boolean(detail)} title={detail?.title ?? 'Document'} onClose={closeDetail} maxWidth="1180px">
      {detail && <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">{detail.entityType} · {detail.entityReference} · {detail.category}</p>
          <div className="flex flex-wrap gap-2">
            {hasPermission(P.DOCUMENTS.EDIT) && !detail.archived && <>
              <Button size="sm" onClick={() => setModal('edit')}>Edit metadata</Button>
              <Button size="sm" variant="secondary" onClick={() => setModal('version')}>Upload version</Button>
            </>}
            {hasPermission(P.DOCUMENTS.DOWNLOAD) && <Button size="sm" variant="secondary" onClick={() => download(detail.id)}>Download</Button>}
          </div>
        </div>
        {latestPdf ? <iframe title={detail.title} src={latestPdfUrl} className="h-[65vh] w-full rounded-lg border border-slate-200 bg-slate-100" />
          : <Card><p className="text-sm text-slate-600">PDF preview is unavailable for this file type. Use Download to open this document.</p></Card>}
      </div>}
    </Modal>

    <Modal isOpen={modal === 'upload' || modal === 'edit'} title={modal === 'edit' ? 'Edit document metadata' : 'Upload document'} onClose={() => setModal(null)} maxWidth="820px">
      {(modal === 'upload' || modal === 'edit') && <UploadForm initial={modal === 'edit' ? detail ?? undefined : undefined} categories={categories} links={linksQuery.data ?? []} canSensitive={hasPermission(P.DOCUMENTS.VIEW_SENSITIVE)} onSave={modal === 'edit' ? (values) => update(values) : upload} onCancel={() => setModal(null)} />}
    </Modal>
    <Modal isOpen={modal === 'version'} title="Upload new version" onClose={() => setModal(null)} maxWidth="600px">
      {modal === 'version' && detail && <VersionForm onCancel={() => setModal(null)} onSave={(file, notes, progress) => run(() => svc.addVersion(scope, permissions, actor, detail.id, file, notes, progress), 'New version uploaded.')} />}
    </Modal>
    <ConfirmDialog isOpen={Boolean(confirm)} title="Archive document" message="Archive this document? It will remain in audit history." onCancel={() => setConfirm(null)} onConfirm={() => { if (confirm) void run(() => svc.archive(scope, permissions, actor, confirm), 'Document archived.'); }} />
  </PageContainer>;
}
