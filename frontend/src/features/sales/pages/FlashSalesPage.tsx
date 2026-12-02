import { formatDateTime } from '@/shared/utils/formatters';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Activity,
  CheckCircle2,
  Clock,
  FileEdit,
  Plus,
  Tag,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/core/auth/auth-context';
import { useBranch } from '@/core/branch/branch-context';
import { useTenant } from '@/core/tenant/tenant-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { TENANT_PERMISSIONS as P } from '@/core/permissions';
import { productStore } from '@/features/products/services/productStore';
import { posService } from '@/features/pos/posService';
import { storefrontService } from '@/features/storefront/storefrontService';
import { salesStore } from '../services/salesStore';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { controlBase } from '@/shared/components/forms/controlStyles';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { cn } from '@/shared/utils/cn';
import { appToast } from '@/shared/utils/toast';
import {
  flashSaleChannels,
  flashSaleSchema,
  flashSaleService,
  type FlashSale,
  type FlashSaleInput,
} from '../services/flashSaleService';

const field = `${controlBase} mt-1 w-full`;
const primaryBtnClass =
  'bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]';

const localTime = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

const channelLabels = {
  pos: 'POS',
  storefront: 'Online storefront',
  sales_documents: 'Quotations and sales orders',
} as const;

const displayedState = (sale: FlashSale) => {
  if (sale.status !== 'approved') return sale.status.replace('_', ' ');
  const now = Date.now();
  if (now < Date.parse(sale.startsAt)) return 'scheduled';
  if (now >= Date.parse(sale.endsAt)) return 'expired';
  return 'live';
};

export function FlashSalesPage() {
  const { user } = useAuth();
  const { tenantId } = useTenant();
  const { branchId, branches } = useBranch();
  const { hasPermission, permissions } = usePermissions();
  const currency = useTenantCurrency();
  const [revision, refresh] = useState(0);
  const [editing, setEditing] = useState<FlashSale | null>(null);
  const [viewing, setViewing] = useState<FlashSale | null>(null);
  const [returning, setReturning] = useState<FlashSale | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [disabling, setDisabling] = useState<FlashSale | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [branchFilter, setBranchFilter] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => refresh((value) => value + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const scope = { tenantId: tenantId ?? '', branchId: branchId ?? '' };
  const permitted = branches.map((branch) => branch.id);
  const records = flashSaleService.list({ ...scope, branchId: branchFilter }, permitted);
  const products = productStore
    .all()
    .filter(
      (product) =>
        product.tenantId === tenantId &&
        product.status === 'active' &&
        product.isSellable &&
        product.type === 'goods',
    );
  const actor = {
    id: user?.id ?? 'unknown',
    name: user?.name ?? 'Unknown user',
    administrator: permissions.includes('*'),
  };

  const canCreate = hasPermission(P.SALES_WORKFLOW.FLASH_SALES_CREATE);
  const canEdit = hasPermission(P.SALES_WORKFLOW.FLASH_SALES_EDIT);
  const canSubmit = hasPermission(P.SALES_WORKFLOW.FLASH_SALES_SUBMIT);
  const canApprove = hasPermission(P.SALES_WORKFLOW.FLASH_SALES_APPROVE);
  const canDisable = hasPermission(P.SALES_WORKFLOW.FLASH_SALES_DISABLE);

  const defaults: FlashSaleInput = {
    name: '',
    productId: '',
    branchId: branchId ?? '',
    salePrice: 0,
    startsAt: localTime(new Date()),
    endsAt: localTime(new Date(Date.now() + 86400000)),
    channels: [...flashSaleChannels],
    minimumQuantity: 1,
    maximumQuantity: undefined,
    promotionQuantityLimit: undefined,
    allowAdditionalDiscounts: false,
  };

  const form = useForm<FlashSaleInput>({
    resolver: zodResolver(flashSaleSchema),
    defaultValues: defaults,
  });
  const selectedProduct = products.find((product) => product.id === form.watch('productId'));
  const optionalNumber = {
    setValueAs: (value: string) => (value === '' ? undefined : Number(value)),
  };

  const open = (sale?: FlashSale) => {
    setEditing(sale ?? null);
    form.reset(
      sale
        ? {
            name: sale.name,
            productId: sale.productId,
            branchId: sale.branchId,
            salePrice: sale.salePrice,
            startsAt: localTime(new Date(sale.startsAt)),
            endsAt: localTime(new Date(sale.endsAt)),
            channels: sale.channels,
            minimumQuantity: sale.minimumQuantity,
            maximumQuantity: sale.maximumQuantity,
            promotionQuantityLimit: sale.promotionQuantityLimit,
            allowAdditionalDiscounts: sale.allowAdditionalDiscounts,
          }
        : defaults,
    );
    setShowForm(true);
  };

  const run = (action: () => unknown, success: string) => {
    try {
      action();
      refresh((value) => value + 1);
      appToast.success(success);
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to update the flash sale.');
    }
  };

  const performance = (sale: FlashSale) => {
    const product = products.find((row) => row.id === sale.productId);
    const posLines = branches
      .flatMap((branch) => posService.sales({ tenantId: scope.tenantId, branchId: branch.id }))
      .flatMap((order) =>
        order.lines
          .filter((line) => line.promotionId === sale.id)
          .map((line) => ({
            quantity: Math.max(0, line.quantity - line.returned),
            revenue: Math.max(0, line.quantity - line.returned) * line.unitPrice,
          })),
      );
    const documentLines = salesStore
      .orders()
      .filter((order) => order.tenantId === scope.tenantId && order.status !== 'cancelled')
      .flatMap((order) =>
        order.items
          .filter((line) => line.promotionId === sale.id)
          .map((line) => ({
            quantity: line.quantity,
            revenue: line.quantity * line.unitPrice,
          })),
      );
    const webLines = branches
      .flatMap((branch) => {
        try {
          return storefrontService.listForStaff({ tenantId: scope.tenantId, branchId: branch.id });
        } catch {
          return [];
        }
      })
      .filter((order) => order.status !== 'cancelled')
      .flatMap((order) =>
        order.items
          .filter((line) => line.promotionId === sale.id)
          .map((line) => ({
            quantity: line.quantity,
            revenue: line.quantity * line.unitPrice,
          })),
      );
    const lines = [...posLines, ...documentLines, ...webLines];
    const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
    const revenue = lines.reduce((sum, line) => sum + line.revenue, 0);
    return {
      quantity,
      revenue,
      margin: revenue - quantity * (product?.costPrice ?? 0),
      discount: quantity * Math.max(0, (product?.sellingPrice ?? sale.salePrice) - sale.salePrice),
    };
  };

  const save = form.handleSubmit((values) =>
    run(() => {
      flashSaleService.save(scope, permitted, values, editing?.id, actor);
      setShowForm(false);
    }, 'Flash sale draft saved.'),
  );
  void revision;

  const liveCount = records.filter((s) => displayedState(s) === 'live').length;
  const scheduledOrPendingCount = records.filter((s) =>
    ['scheduled', 'pending approval'].includes(displayedState(s)),
  ).length;
  const draftOrReturnedCount = records.filter((s) =>
    ['draft', 'returned'].includes(s.status),
  ).length;

  return (
    <PageContainer>
      <PageHeader
        title="Flash Sales"
        description="Prepare, approve and schedule temporary product prices for permitted branches and channels."
        actions={
          canCreate ? (
            <Button
              variant="primary"
              className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<Plus size={16} />}
              onClick={() => open()}
            >
              New Flash Sale
            </Button>
          ) : undefined
        }
      />

      {/* Info Banner */}
      <div className="glass-card mb-6 flex items-start gap-3 rounded-2xl border-purple-200/80 bg-purple-50/70 p-4 text-sm text-[#5b21b6]">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
          <Zap size={16} aria-hidden="true" />
        </span>
        <p className="pt-1 leading-relaxed">
          Flash sales apply only to physical products. Services and composite items are excluded.
          Approved prices activate automatically using their schedule.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <Zap size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Total Flash Sales
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{records.length}</p>
            <p className="mt-1 text-xs text-slate-500">In selected branch scope</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
            <CheckCircle2 size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Live Now
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{liveCount}</p>
            <p className="mt-1 text-xs text-slate-500">Currently active promos</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
            <Clock size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Scheduled / Pending
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{scheduledOrPendingCount}</p>
            <p className="mt-1 text-xs text-slate-500">Upcoming or awaiting approval</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-slate-600 text-white shadow-sm">
            <FileEdit size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Draft / Returned
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{draftOrReturnedCount}</p>
            <p className="mt-1 text-xs text-slate-500">Ready to submit</p>
          </div>
        </div>
      </div>

      {/* Table Card */}
      <div className="glass-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Branch:
            </span>
            <select
              aria-label="Filter flash sales by branch"
              className={cn(controlBase, 'h-9 w-auto min-w-[200px] py-0 text-sm')}
              value={branchFilter}
              onChange={(event) => setBranchFilter(event.target.value)}
            >
              <option value="">All permitted branches</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
          <span className="text-xs font-medium text-slate-500">
            {records.length} {records.length === 1 ? 'promotion' : 'promotions'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Sale</th>
                <th>Product</th>
                <th>Normal</th>
                <th>Sale Price</th>
                <th>Schedule</th>
                <th>State</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((sale) => {
                const product = products.find((row) => row.id === sale.productId);
                const branchName =
                  branches.find((row) => row.id === sale.branchId)?.name ?? sale.branchId;
                const state = displayedState(sale);
                return (
                  <tr key={sale.id} className="align-top">
                    <td>
                      <button
                        type="button"
                        className="text-left font-semibold text-[#6d28d9] hover:underline"
                        onClick={() => setViewing(sale)}
                      >
                        {sale.name}
                      </button>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {branchName} · {sale.channels.map((c) => channelLabels[c]).join(', ')}
                      </div>
                      {sale.returnReason && (
                        <p className="mt-1 max-w-52 text-xs text-amber-700">
                          Returned: {sale.returnReason}
                        </p>
                      )}
                    </td>
                    <td className="font-medium text-slate-800">
                      {product?.name ?? sale.productId}
                    </td>
                    <td className="whitespace-nowrap text-slate-500">
                      {product ? currency.formatMoney(product.sellingPrice) : '—'}
                    </td>
                    <td className="whitespace-nowrap font-semibold text-slate-900">
                      {currency.formatMoney(sale.salePrice)}
                    </td>
                    <td className="whitespace-nowrap text-xs text-slate-600">
                      <div>{formatDateTime(sale.startsAt)}</div>
                      <div className="text-slate-400">to {formatDateTime(sale.endsAt)}</div>
                    </td>
                    <td>
                      <StatusBadge status={state.replace(' ', '_')} label={state} />
                    </td>
                    <td>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canEdit && ['draft', 'returned'].includes(sale.status) && (
                          <Button size="sm" variant="secondary" onClick={() => open(sale)}>
                            Edit
                          </Button>
                        )}
                        {canSubmit && ['draft', 'returned'].includes(sale.status) && (
                          <Button
                            size="sm"
                            variant="primary"
                            className={primaryBtnClass}
                            onClick={() =>
                              run(
                                () => flashSaleService.submit(scope, permitted, sale.id, actor),
                                'Submitted for approval.',
                              )
                            }
                          >
                            Submit
                          </Button>
                        )}
                        {canApprove && sale.status === 'pending_approval' && (
                          <Button
                            size="sm"
                            variant="primary"
                            className={primaryBtnClass}
                            onClick={() =>
                              run(
                                () => flashSaleService.approve(scope, permitted, sale.id, actor),
                                'Flash sale approved.',
                              )
                            }
                          >
                            Approve
                          </Button>
                        )}
                        {canApprove && sale.status === 'pending_approval' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReturnReason('');
                              setReturning(sale);
                            }}
                          >
                            Return
                          </Button>
                        )}
                        {canDisable && sale.status === 'approved' && state !== 'expired' && (
                          <Button size="sm" variant="ghost" onClick={() => setDisabling(sale)}>
                            Disable
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {records.length === 0 && (
            <div className="py-12 text-center">
              <Zap size={28} className="mx-auto text-purple-300" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No flash sales for this branch
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Create a flash sale promotion to schedule temporary pricing.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Flash Sale Modal */}
      <Modal
        isOpen={showForm}
        onClose={() => setShowForm(false)}
        title={editing ? 'Edit Flash Sale Draft' : 'New Flash Sale Draft'}
        maxWidth="780px"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
            <Button type="submit" form="flash-sale-form" variant="primary" className={primaryBtnClass}>
              Save Draft
            </Button>
          </div>
        }
      >
        <form id="flash-sale-form" onSubmit={save} className="space-y-5">
          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Tag size={16} aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-900">Promotion &amp; Product</h3>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Name
                <input className={field} placeholder="e.g. Weekend Clearance" {...form.register('name')} />
                {form.formState.errors.name?.message && (
                  <span className="mt-1 block text-xs text-red-700">
                    {form.formState.errors.name.message}
                  </span>
                )}
              </label>
              <label className="text-sm font-medium text-slate-700">
                Branch
                <select className={field} {...form.register('branchId')}>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Product
                <select className={field} {...form.register('productId')}>
                  <option value="">Select product</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name} ({product.sku})
                    </option>
                  ))}
                </select>
                {form.formState.errors.productId?.message && (
                  <span className="mt-1 block text-xs text-red-700">
                    {form.formState.errors.productId.message}
                  </span>
                )}
              </label>
              {selectedProduct && (
                <div className="grid gap-3 rounded-xl border border-purple-200/80 bg-purple-50/70 p-4 sm:col-span-2 sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-medium text-[#6d28d9]">Current selling price</p>
                    <p className="mt-0.5 font-bold text-slate-900">
                      {currency.formatMoney(selectedProduct.sellingPrice)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#6d28d9]">Cost price / floor</p>
                    <p className="mt-0.5 font-bold text-slate-900">
                      {currency.formatMoney(selectedProduct.costPrice)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#6d28d9]">Maximum discount</p>
                    <p className="mt-0.5 font-bold text-slate-900">
                      {selectedProduct.sellingPrice
                        ? `${Math.max(0, (1 - selectedProduct.costPrice / selectedProduct.sellingPrice) * 100).toFixed(1)}%`
                        : '—'}
                    </p>
                  </div>
                </div>
              )}
              <label className="text-sm font-medium text-slate-700">
                Sale price ({currency.currencyCode ?? 'system currency'})
                <input
                  className={field}
                  type="number"
                  min={selectedProduct?.costPrice ?? 0.01}
                  max={selectedProduct ? selectedProduct.sellingPrice - 0.01 : undefined}
                  step="0.01"
                  {...form.register('salePrice', { valueAsNumber: true })}
                />
                {form.formState.errors.salePrice?.message && (
                  <span className="mt-1 block text-xs text-red-700">
                    {form.formState.errors.salePrice.message}
                  </span>
                )}
              </label>
              <label className="text-sm font-medium text-slate-700">
                Minimum quantity
                <input
                  className={field}
                  type="number"
                  min="1"
                  step="1"
                  {...form.register('minimumQuantity', { valueAsNumber: true })}
                />
              </label>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Clock size={16} aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-900">Schedule &amp; Limits</h3>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                Starts
                <input className={field} type="datetime-local" {...form.register('startsAt')} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Ends
                <input className={field} type="datetime-local" {...form.register('endsAt')} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Max quantity per transaction (optional)
                <input
                  className={field}
                  type="number"
                  min="1"
                  step="1"
                  {...form.register('maximumQuantity', optionalNumber)}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Total promotion quantity limit (optional)
                <input
                  className={field}
                  type="number"
                  min="1"
                  step="1"
                  {...form.register('promotionQuantityLimit', optionalNumber)}
                />
              </label>
              <fieldset className="rounded-xl border border-slate-200/80 bg-white p-3.5 sm:col-span-2">
                <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Sales channels
                </legend>
                <div className="mt-1 flex flex-wrap gap-4">
                  {flashSaleChannels.map((channel) => (
                    <label key={channel} className="flex items-center gap-2 text-sm text-slate-700">
                      <input type="checkbox" value={channel} {...form.register('channels')} />
                      {channelLabels[channel]}
                    </label>
                  ))}
                </div>
                {form.formState.errors.channels?.message && (
                  <span className="mt-1 block text-xs text-red-700">
                    {form.formState.errors.channels.message}
                  </span>
                )}
              </fieldset>
              <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input type="checkbox" {...form.register('allowAdditionalDiscounts')} />
                Allow coupons or additional line discounts on top of this price
              </label>
            </div>
          </section>
        </form>
      </Modal>

      {/* View Flash Sale Modal */}
      <Modal
        isOpen={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing ? viewing.name : 'Flash Sale Details'}
        maxWidth="720px"
        footer={
          <div className="flex justify-end">
            <Button variant="secondary" onClick={() => setViewing(null)}>
              Close
            </Button>
          </div>
        }
      >
        {viewing && (
          <div className="space-y-5">
            <div className="grid gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">Status</dt>
                <dd className="mt-1">
                  <StatusBadge
                    status={displayedState(viewing).replace(' ', '_')}
                    label={displayedState(viewing)}
                  />
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Created by
                </dt>
                <dd className="mt-1 font-medium text-slate-900">{viewing.createdByName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Consumed quantity
                </dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {viewing.consumedQuantity}
                  {viewing.promotionQuantityLimit ? ` / ${viewing.promotionQuantityLimit}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Additional discounts
                </dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {viewing.allowAdditionalDiscounts ? 'Allowed' : 'Not allowed'}
                </dd>
              </div>
            </div>

            <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
              <div className="mb-3 flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                  <Activity size={16} aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-slate-900">Promotion performance</h3>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200/70 bg-white p-3">
                  <p className="text-xs text-slate-500">Quantity</p>
                  <strong className="mt-1 block text-base text-slate-900">
                    {performance(viewing).quantity}
                  </strong>
                </div>
                <div className="rounded-xl border border-slate-200/70 bg-white p-3">
                  <p className="text-xs text-slate-500">Revenue</p>
                  <strong className="mt-1 block text-base text-slate-900">
                    {currency.formatMoney(performance(viewing).revenue)}
                  </strong>
                </div>
                <div className="rounded-xl border border-slate-200/70 bg-white p-3">
                  <p className="text-xs text-slate-500">Discount cost</p>
                  <strong className="mt-1 block text-base text-slate-900">
                    {currency.formatMoney(performance(viewing).discount)}
                  </strong>
                </div>
                <div className="rounded-xl border border-slate-200/70 bg-white p-3">
                  <p className="text-xs text-slate-500">Estimated margin</p>
                  <strong className="mt-1 block text-base text-slate-900">
                    {currency.formatMoney(performance(viewing).margin)}
                  </strong>
                </div>
              </div>
            </section>

            {viewing.returnReason && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
                <strong>Return reason:</strong> {viewing.returnReason}
              </p>
            )}

            <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">Approval history</h3>
              <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 bg-white">
                {viewing.approvalHistory.length ? (
                  viewing.approvalHistory.map((entry, index) => (
                    <div key={`${entry.at}-${index}`} className="p-3 text-sm">
                      <div className="flex justify-between gap-3">
                        <strong className="capitalize text-slate-900">{entry.status}</strong>
                        <span className="text-xs text-slate-500">{formatDateTime(entry.at)}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {entry.actorName}
                        {entry.reason ? ` · ${entry.reason}` : ''}
                      </p>
                    </div>
                  ))
                ) : (
                  <p className="p-4 text-sm text-slate-500">No approval actions yet.</p>
                )}
              </div>
            </section>
          </div>
        )}
      </Modal>

      {/* Return Flash Sale Modal */}
      <Modal
        isOpen={Boolean(returning)}
        onClose={() => setReturning(null)}
        title="Return Flash Sale for Correction"
        maxWidth="520px"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button variant="secondary" onClick={() => setReturning(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className={primaryBtnClass}
              disabled={returnReason.trim().length < 5}
              onClick={() => {
                if (!returning) return;
                run(
                  () => flashSaleService.returnForChanges(scope, permitted, returning.id, returnReason, actor),
                  'Flash sale returned for correction.',
                );
                setReturning(null);
              }}
            >
              Return
            </Button>
          </div>
        }
      >
        <label className="block text-sm font-medium text-slate-700">
          Reason
          <textarea
            autoFocus
            className={`${field} min-h-28`}
            placeholder="Explain what needs to be adjusted..."
            value={returnReason}
            onChange={(event) => setReturnReason(event.target.value)}
          />
        </label>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(disabling)}
        title="Disable flash sale"
        message={`Disable ${disabling?.name ?? 'this sale'}? Its normal price will apply immediately.`}
        onCancel={() => setDisabling(null)}
        onConfirm={() => {
          if (disabling)
            run(
              () => flashSaleService.disable(scope, permitted, disabling.id, actor),
              'Flash sale disabled.',
            );
          setDisabling(null);
        }}
      />
    </PageContainer>
  );
}
