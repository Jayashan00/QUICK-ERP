import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { GitBranch, Info, Pencil } from 'lucide-react';
import { Button } from '@/shared/components/common/Button';
import { Card } from '@/shared/components/common/Card';
import { Select } from '@/shared/components/forms/Select';
import { TextInput } from '@/shared/components/forms/TextInput';
import { appToast } from '@/shared/utils/toast';
import {
  accountingService,
  type Account,
  type AccountingScope,
  type Actor,
  type PostingSource,
} from './accountingService';

const schema = z
  .object({
    source: z.enum(['sales', 'purchase', 'pos', 'inventory', 'inventory_cogs', 'payroll']),
    debitAccountId: z.string().min(1, 'Choose a debit account.'),
    creditAccountId: z.string().min(1, 'Choose a credit account.'),
    taxAccountId: z.string().optional(),
    note: z.string().max(240),
  })
  .refine((value) => value.debitAccountId !== value.creditAccountId, {
    path: ['creditAccountId'],
    message: 'Choose different accounts.',
  });
type FormValues = z.infer<typeof schema>;

export function PostingDefaultsPanel({
  scope,
  actor,
  accounts,
  canEdit,
  onSaved,
}: {
  scope: AccountingScope;
  actor: Actor;
  accounts: Account[];
  canEdit: boolean;
  onSaved: () => Promise<unknown>;
}) {
  const [, setRevision] = useState(0);
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      source: 'sales',
      debitAccountId: '',
      creditAccountId: '',
      taxAccountId: '',
      note: '',
    },
  });
  const source = watch('source');
  const rows = accountingService.postingDefaults(scope.tenantId);

  const accountOptions = (type?: Account['type']) => [
    { value: '', label: 'Choose account' },
    ...accounts
      .filter(
        (row) =>
          row.active &&
          (!type || row.type === type) &&
          !(source === 'sales' && type === 'asset' && row.cashKind),
      )
      .map((row) => ({ value: row.id, label: `${row.code} · ${row.name}` })),
  ];

  const save = handleSubmit(async (value) => {
    try {
      accountingService.savePostingDefault(scope, actor, {
        ...value,
        taxAccountId: value.source === 'sales' ? value.taxAccountId || undefined : undefined,
      });
      setRevision((count) => count + 1);
      reset();
      await onSaved();
      appToast.success(
        value.source === 'sales'
          ? 'Sales invoice accounts configured.'
          : 'Posting default prepared.',
      );
    } catch (error) {
      appToast.error(
        error instanceof Error ? error.message : 'Unable to save posting default.',
      );
    }
  });

  const accountName = (id?: string) => accounts.find((item) => item.id === id)?.name ?? '—';

  return (
    <div className="space-y-6">
      {/* Info Banner */}
      <div className="glass-card flex items-start gap-3 rounded-2xl border-purple-200/80 bg-purple-50/70 p-4 text-sm text-[#5b21b6]">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
          <Info size={16} aria-hidden="true" />
        </span>
        <p className="pt-0.5">
          Choose accounts from this company’s chart. Sales invoice posting uses the selected
          receivable and revenue accounts, plus output tax when the invoice has tax. Other source
          mappings guide journal preparation.
        </p>
      </div>

      {/* Mapping Form */}
      {canEdit && (
        <Card className="glass-card rounded-2xl p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <GitBranch size={16} aria-hidden="true" />
            </span>
            <h2 className="text-sm font-semibold text-slate-900">Configure Account Mapping</h2>
          </div>
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Source
              <Select
                className="mt-1.5"
                {...register('source')}
                options={(
                  ['sales', 'purchase', 'pos', 'inventory', 'inventory_cogs', 'payroll'] as PostingSource[]
                ).map((value) => ({
                  value,
                  label:
                    value === 'inventory'
                      ? 'INVENTORY IN'
                      : value === 'inventory_cogs'
                        ? 'STOCK SALE / COGS'
                        : value.toUpperCase(),
                }))}
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {source === 'sales' ? 'Accounts receivable (asset)' : 'Debit account'}
              <Select
                className="mt-1.5"
                {...register('debitAccountId')}
                options={accountOptions(source === 'sales' ? 'asset' : undefined)}
              />
              {errors.debitAccountId && (
                <span className="mt-1 block text-xs font-normal text-red-700">
                  {errors.debitAccountId.message}
                </span>
              )}
            </label>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {source === 'sales' ? 'Sales revenue (revenue)' : 'Credit account'}
              <Select
                className="mt-1.5"
                {...register('creditAccountId')}
                options={accountOptions(source === 'sales' ? 'revenue' : undefined)}
              />
              {errors.creditAccountId && (
                <span className="mt-1 block text-xs font-normal text-red-700">
                  {errors.creditAccountId.message}
                </span>
              )}
            </label>
            {source === 'sales' && (
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Output tax (liability, required for taxed invoices)
                <Select
                  className="mt-1.5"
                  {...register('taxAccountId')}
                  options={[
                    { value: '', label: 'No output tax account' },
                    ...accountOptions('liability').slice(1),
                  ]}
                />
                {errors.taxAccountId && (
                  <span className="mt-1 block text-xs font-normal text-red-700">
                    {errors.taxAccountId.message}
                  </span>
                )}
              </label>
            )}
            <label
              className={`text-xs font-semibold uppercase tracking-wider text-slate-500 ${
                source !== 'sales' ? '' : 'sm:col-span-2'
              }`}
            >
              Notes
              <TextInput
                className="mt-1.5"
                placeholder="Optional mapping note..."
                {...register('note')}
              />
              {errors.note && (
                <span className="mt-1 block text-xs font-normal text-red-700">
                  {errors.note.message}
                </span>
              )}
            </label>
            <div className="flex justify-end sm:col-span-2">
              <Button
                type="submit"
                variant="primary"
                className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
                isLoading={isSubmitting}
              >
                Save mapping
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Mappings Table */}
      <div className="glass-card overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Debit account</th>
                <th scope="col">Credit account</th>
                <th scope="col">Output tax</th>
                <th scope="col">Notes</th>
                <th scope="col">State</th>
                <th scope="col" className="text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.source}>
                  <td>
                    <span className="inline-flex rounded-lg bg-purple-50 px-2.5 py-0.5 font-mono text-xs font-semibold uppercase text-[#6d28d9]">
                      {row.source}
                    </span>
                  </td>
                  <td className="font-medium text-slate-900">{accountName(row.debitAccountId)}</td>
                  <td className="font-medium text-slate-900">{accountName(row.creditAccountId)}</td>
                  <td className="text-slate-700">
                    {row.source === 'sales' ? accountName(row.taxAccountId) : '—'}
                  </td>
                  <td className="text-slate-600">{row.note || '—'}</td>
                  <td>
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        row.source === 'sales'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {row.source === 'sales' ? 'Used for invoice posting' : 'Draft mapping'}
                    </span>
                  </td>
                  <td className="text-right">
                    {canEdit && (
                      <button
                        type="button"
                        title="Edit mapping"
                        aria-label={`Edit ${row.source} mapping`}
                        className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-purple-200 hover:bg-purple-50 hover:text-[#6d28d9]"
                        onClick={() =>
                          reset({
                            source: row.source,
                            debitAccountId: row.debitAccountId,
                            creditAccountId: row.creditAccountId,
                            taxAccountId: row.taxAccountId ?? '',
                            note: row.note,
                          })
                        }
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <p className="p-8 text-center text-sm text-slate-500">
              No posting defaults have been prepared.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
