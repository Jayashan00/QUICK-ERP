import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Info, Layers, LifeBuoy, Paperclip, Trash2 } from 'lucide-react';
import { useBranch } from '@/core/branch/branch-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { documentService } from '@/features/documents/documentService';
import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { FileUpload } from '@/shared/components/forms/FileUpload';
import { FormField } from '@/shared/components/forms/FormField';
import { Select } from '@/shared/components/forms/Select';
import { Textarea } from '@/shared/components/forms/Textarea';
import { TextInput } from '@/shared/components/forms/TextInput';
import { appToast } from '@/shared/utils/toast';
import { supportCategoryLabels } from './supportLabels';
import { useSupportActions } from '../hooks/useSupportTickets';
import { supportTicketSchema } from '../schemas/supportSchemas';
import { supportCategories, supportModules, supportPriorities } from '../types/support';

type FormValues = z.infer<typeof supportTicketSchema>;

const FORM_ID = 'create-support-ticket-form';
const formatLabel = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase());

interface CreateSupportTicketModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CreateSupportTicketModal({ isOpen, onClose }: CreateSupportTicketModalProps) {
  const navigate = useNavigate();
  const { branches, branchId } = useBranch();
  const { hasPermission } = usePermissions();
  const actions = useSupportActions();
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(supportTicketSchema),
    defaultValues: {
      subject: '',
      description: '',
      category: 'other',
      priority: 'medium',
      branchId: branchId ?? '',
      relatedModule: 'general',
      relatedRecordId: '',
      relatedRecordReference: '',
    },
  });

  const canCreate = hasPermission('support.create');
  const busy = isSubmitting || actions.isCreating;

  const addFile = (file: File) => {
    try {
      documentService.validateFile(file);
      if (files.length >= 5) throw new Error('A ticket can include up to 5 attachments.');
      setFiles((current) => [...current, file]);
      setFileError('');
    } catch (error) {
      setFileError(error instanceof Error ? error.message : 'Invalid attachment.');
    }
  };

  const handleClose = () => {
    if (busy) return;
    reset();
    setFiles([]);
    setFileError('');
    onClose();
  };

  const submit = handleSubmit(async (values) => {
    try {
      const ticket = await actions.create({
        input: {
          ...values,
          branchId: values.branchId || undefined,
          relatedModule: values.relatedModule || undefined,
          relatedRecordId: values.relatedRecordId || undefined,
          relatedRecordReference: values.relatedRecordReference || undefined,
        },
        attachments: files,
      });
      appToast.success(`${ticket.ticketNumber} created.`);
      reset();
      setFiles([]);
      setFileError('');
      onClose();
      navigate(`/support/tickets/${ticket.id}`);
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to create support ticket.');
    }
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Create Support Ticket"
      maxWidth="820px"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={handleClose} disabled={busy}>
            Cancel
          </Button>
          {canCreate && (
            <Button
              type="submit"
              form={FORM_ID}
              variant="primary"
              className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
              isLoading={busy}
            >
              Create Ticket
            </Button>
          )}
        </div>
      }
    >
      {!canCreate ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          Permission <code>support.create</code> is required to create a support ticket.
        </div>
      ) : (
        <form id={FORM_ID} className="space-y-5" noValidate onSubmit={submit}>
          <div className="flex items-start gap-2.5 rounded-xl border border-purple-200/80 bg-[#faf5ff] px-3.5 py-2.5 text-sm text-[#5b21b6]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#6d28d9]" />
            <p>Send a tenant support request to Quick ERP. Do not use this form for internal employee-to-HR requests.</p>
          </div>

          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <LifeBuoy size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Ticket Details</h3>
                <p className="text-xs text-slate-500">Summarize the issue, category, and urgency</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField className="sm:col-span-2" label="Subject" htmlFor="support-subject" required error={errors.subject?.message}>
                <TextInput id="support-subject" placeholder="Brief summary of the issue..." {...register('subject')} />
              </FormField>
              <FormField label="Category" htmlFor="support-category" required error={errors.category?.message}>
                <Select
                  id="support-category"
                  {...register('category')}
                  options={supportCategories.map((value) => ({ value, label: supportCategoryLabels[value] }))}
                />
              </FormField>
              <FormField label="Priority" htmlFor="support-priority" required error={errors.priority?.message}>
                <Select
                  id="support-priority"
                  {...register('priority')}
                  options={supportPriorities.map((value) => ({ value, label: formatLabel(value) }))}
                />
              </FormField>
              <FormField className="sm:col-span-2" label="Description" htmlFor="support-description" required error={errors.description?.message}>
                <Textarea
                  id="support-description"
                  rows={5}
                  placeholder="Describe the steps to reproduce, expected behavior, and any error messages..."
                  {...register('description')}
                />
              </FormField>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
                <Layers size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Scope &amp; Reference</h3>
                <p className="text-xs text-slate-500">Optional branch, module, and record identifiers</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Branch"
                htmlFor="support-branch"
                hint="Choose Company-wide if the issue is not branch-specific."
              >
                <Select
                  id="support-branch"
                  {...register('branchId')}
                  options={[{ value: '', label: 'Company-wide' }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]}
                />
              </FormField>
              <FormField label="Related module" htmlFor="support-module" error={errors.relatedModule?.message}>
                <Select
                  id="support-module"
                  {...register('relatedModule')}
                  options={supportModules.map((value) => ({ value, label: formatLabel(value) }))}
                />
              </FormField>
              <FormField label="Related record ID" htmlFor="support-record-id" error={errors.relatedRecordId?.message}>
                <TextInput id="support-record-id" placeholder="Optional record ID" {...register('relatedRecordId')} />
              </FormField>
              <FormField label="Related reference" htmlFor="support-record-reference" error={errors.relatedRecordReference?.message}>
                <TextInput id="support-record-reference" placeholder="Invoice, SKU, document number..." {...register('relatedRecordReference')} />
              </FormField>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
                <Paperclip size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Attachments</h3>
                <p className="text-xs text-slate-500">Up to 5 screenshots or supporting files (max 10 MB each)</p>
              </div>
            </div>
            {hasPermission('documents.upload') && hasPermission('documents.view') ? (
              <>
                <FileUpload
                  className="mt-2"
                  label="Add screenshot or document"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv"
                  maxSizeMb={10}
                  onFileSelect={addFile}
                  onError={setFileError}
                  error={fileError}
                />
                {files.length > 0 && (
                  <ul className="mt-3 space-y-2">
                    {files.map((file, index) => (
                      <li
                        key={`${file.name}-${index}`}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm"
                      >
                        <span className="truncate font-medium text-slate-700">{file.name}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50"
                          onClick={() => setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="mt-1 text-sm text-slate-500">Document upload permission is required to add attachments.</p>
            )}
          </section>
        </form>
      )}
    </Modal>
  );
}
