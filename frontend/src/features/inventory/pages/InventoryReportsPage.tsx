import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  DollarSign,
  Download,
  FileSpreadsheet,
  Info,
  TrendingUp,
} from 'lucide-react';
import { useBranch } from '@/core/branch/branch-context';
import { useTenant } from '@/core/tenant/tenant-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { TENANT_PERMISSIONS as P } from '@/core/permissions';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { Button } from '@/shared/components/common/Button';
import { Select } from '@/shared/components/forms/Select';
import { DatePicker } from '@/shared/components/forms/DatePicker';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { downloadCsv } from '@/shared/utils/fileExport';
import { inventoryReportService } from '../services/inventoryReportService';

type Report = 'aging' | 'expiry' | 'wastage' | 'margins';
type Column = { key: string; label: string; align?: 'right' };

const titles: Record<Report, string> = {
  aging: 'Stock Ageing',
  expiry: 'Expiry Report',
  wastage: 'Wastage Report',
  margins: 'Stock Margins',
};

const exportColumns: Record<Report, Column[]> = {
  aging: [
    { key: 'branchId', label: 'Branch' },
    { key: 'product', label: 'Product' },
    { key: 'batch', label: 'Batch' },
    { key: 'receivedAt', label: 'Received' },
    { key: 'quantity', label: 'Remaining', align: 'right' },
    { key: 'ageDays', label: 'Age (days)', align: 'right' },
    { key: 'bucket', label: 'Age band' },
    { key: 'expiryDate', label: 'Expiry' },
  ],
  expiry: [
    { key: 'branchId', label: 'Branch' },
    { key: 'product', label: 'Product' },
    { key: 'batch', label: 'Batch' },
    { key: 'quantity', label: 'Remaining', align: 'right' },
    { key: 'expiryDate', label: 'Expiry' },
    { key: 'daysRemaining', label: 'Days left', align: 'right' },
    { key: 'status', label: 'Status' },
  ],
  wastage: [
    { key: 'branchId', label: 'Branch' },
    { key: 'reference', label: 'Reference' },
    { key: 'date', label: 'Submitted' },
    { key: 'products', label: 'Products' },
    { key: 'quantity', label: 'Quantity', align: 'right' },
    { key: 'reason', label: 'Reason' },
    { key: 'status', label: 'Status' },
  ],
  margins: [
    { key: 'branchId', label: 'Branch' },
    { key: 'product', label: 'Product' },
    { key: 'sku', label: 'SKU' },
    { key: 'warehouseId', label: 'Warehouse' },
    { key: 'locationId', label: 'Location' },
    { key: 'quantity', label: 'On hand', align: 'right' },
    { key: 'unitCost', label: 'Unit cost', align: 'right' },
    { key: 'unitSellingPrice', label: 'Unit selling price', align: 'right' },
    { key: 'unitMargin', label: 'Unit margin', align: 'right' },
    { key: 'marginPercent', label: 'Margin %', align: 'right' },
    { key: 'costValue', label: 'Stock cost', align: 'right' },
    { key: 'sellingValue', label: 'Potential sales', align: 'right' },
    { key: 'potentialMargin', label: 'Potential margin', align: 'right' },
  ],
};

const tableColumns: Record<Report, Column[]> = {
  aging: exportColumns.aging,
  expiry: exportColumns.expiry,
  wastage: exportColumns.wastage,
  margins: [
    { key: 'product', label: 'Product' },
    { key: 'quantity', label: 'On Hand', align: 'right' },
    { key: 'unitCost', label: 'Unit Cost', align: 'right' },
    { key: 'unitSellingPrice', label: 'Unit Price', align: 'right' },
    { key: 'marginPercent', label: 'Margin %', align: 'right' },
    { key: 'costValue', label: 'Stock Cost', align: 'right' },
    { key: 'potentialMargin', label: 'Potential Margin', align: 'right' },
  ],
};

const moneyFields = new Set([
  'unitCost',
  'unitSellingPrice',
  'unitMargin',
  'costValue',
  'sellingValue',
  'potentialMargin',
]);

export function InventoryReportsPage({ report }: { report: Report }) {
  const { tenantId } = useTenant();
  const { branches } = useBranch();
  const { hasPermission } = usePermissions();
  const currency = useTenantCurrency();
  const [branchId, setBranchId] = useState('');
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));

  const scope = { tenantId: tenantId ?? '', permittedBranchIds: branches.map((row) => row.id) };
  const filters = {
    branchId: branchId || undefined,
    asOf,
    thresholdDays: report === 'expiry' ? 30 : undefined,
  };

  const rows =
    report === 'aging'
      ? inventoryReportService.aging(scope, filters)
      : report === 'expiry'
        ? inventoryReportService.expiry(scope, filters)
        : report === 'wastage'
          ? inventoryReportService.wastage(scope, filters)
          : inventoryReportService.margins(scope, filters);

  const marginRows =
    report === 'margins' ? (rows as ReturnType<typeof inventoryReportService.margins>) : [];
  const totals = marginRows.reduce(
    (sum, row) => ({ cost: sum.cost + row.costValue, selling: sum.selling + row.sellingValue }),
    { cost: 0, selling: 0 },
  );

  const fields = tableColumns[report];
  const exportFields = exportColumns[report];
  const records = rows as unknown as Record<string, unknown>[];

  const description =
    report === 'margins'
      ? 'Potential margin on current on-hand stock, using current product and variant prices.'
      : report === 'wastage'
        ? 'Submitted and completed wastage records from the approval workflow.'
        : 'Batch-based inventory report for permitted branches.';

  const resolveBranchName = (id: unknown) => {
    const str = String(id ?? '');
    return branches.find((b) => b.id === str)?.name ?? str;
  };

  const renderCell = (row: Record<string, unknown>, key: string) => {
    const value = row[key];
    if (key === 'branchId') {
      return <span className="font-medium text-slate-800">{resolveBranchName(value)}</span>;
    }
    if (report === 'margins' && key === 'product') {
      return (
        <div>
          <div className="font-semibold text-slate-900">{String(value ?? '—')}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {Boolean(row.sku) && (
              <span className="rounded-md bg-purple-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#6d28d9]">
                {String(row.sku)}
              </span>
            )}
            <span>· {resolveBranchName(row.branchId)}</span>
          </div>
        </div>
      );
    }
    if (report === 'margins' && typeof value === 'number') {
      if (key === 'marginPercent') {
        return (
          <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
            {value.toFixed(1)}%
          </span>
        );
      }
      if (key === 'potentialMargin') {
        return <span className="font-bold text-[#00a854]">{currency.formatMoney(value)}</span>;
      }
      if (moneyFields.has(key)) {
        return <span className="font-medium text-slate-900">{currency.formatMoney(value)}</span>;
      }
    }
    return String(value ?? '—');
  };

  return (
    <PageContainer>
      <PageHeader
        title={titles[report]}
        description={description}
        actions={
          hasPermission(P.INVENTORY.EXPORT) ? (
            <Button
              variant="secondary"
              className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white"
              leftIcon={<Download size={16} />}
              onClick={() =>
                downloadCsv(
                  `inventory-${report}.csv`,
                  exportFields.map((field) => ({
                    header: field.label,
                    value: (row: Record<string, unknown>) => String(row[field.key] ?? ''),
                  })),
                  records,
                )
              }
            >
              Export CSV
            </Button>
          ) : undefined
        }
      />

      {/* Filter Bar */}
      <div className="glass-card mb-6 flex flex-wrap items-end gap-4 rounded-2xl p-4">
        <label className="min-w-[220px] flex-1 text-xs font-semibold uppercase tracking-wider text-slate-500 sm:flex-none">
          Branch
          <Select
            className="mt-1.5"
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
            options={[
              { value: '', label: 'All permitted branches' },
              ...branches.map((row) => ({ value: row.id, label: row.name })),
            ]}
          />
        </label>
        {report !== 'margins' && (
          <label className="min-w-[180px] text-xs font-semibold uppercase tracking-wider text-slate-500">
            Reference date
            <DatePicker
              className="mt-1.5"
              value={asOf}
              onChange={(event) => setAsOf(event.target.value)}
            />
          </label>
        )}
      </div>

      {/* KPI Cards (Margins) */}
      {report === 'margins' && (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
              <DollarSign size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Stock Cost
              </span>
              <p className="mt-1 truncate text-xl font-bold text-slate-900">
                {currency.formatMoney(totals.cost)}
              </p>
              <p className="mt-1 text-xs text-slate-500">On-hand cost valuation</p>
            </div>
          </div>

          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
              <TrendingUp size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Potential Sales
              </span>
              <p className="mt-1 truncate text-xl font-bold text-slate-900">
                {currency.formatMoney(totals.selling)}
              </p>
              <p className="mt-1 text-xs text-slate-500">At current selling prices</p>
            </div>
          </div>

          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
              <CheckCircle2 size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Potential Margin
              </span>
              <p className="mt-1 truncate text-xl font-bold text-[#00a854]">
                {currency.formatMoney(totals.selling - totals.cost)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Gross unrealized margin</p>
            </div>
          </div>
        </div>
      )}

      {/* Info Banner */}
      <div className="glass-card mb-6 flex items-start gap-3 rounded-2xl border-purple-200/80 bg-purple-50/70 p-4 text-sm text-[#5b21b6]">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
          <Info size={16} aria-hidden="true" />
        </span>
        <div className="pt-0.5">
          <p>
            {report === 'margins'
              ? `${rows.length} on-hand stock record${rows.length === 1 ? '' : 's'} in this view. Margin is selling price minus reference cost; the total uses on-hand quantities. It is not realized profit and excludes tax, discounts, and other expenses.`
              : `${rows.length} record${rows.length === 1 ? '' : 's'} in this view. Ageing uses tracked batches. Quantities and workflow states are current mock records; the reference date does not reconstruct past stock.`}
          </p>
          {report === 'wastage' && (
            <Link
              className="mt-2 inline-block text-sm font-semibold text-[#6d28d9] hover:underline"
              to="/inventory/returns-wastage"
            >
              Open wastage workflow →
            </Link>
          )}
        </div>
      </div>

      {/* Report Table */}
      <div className="glass-card overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                {fields.map((field) => (
                  <th
                    key={field.key}
                    scope="col"
                    className={field.align === 'right' ? 'text-right' : undefined}
                  >
                    {field.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.map((row, index) => (
                <tr key={String(row.id ?? index)}>
                  {fields.map((field) => (
                    <td
                      key={field.key}
                      className={
                        field.align === 'right' ? 'whitespace-nowrap text-right' : undefined
                      }
                    >
                      {renderCell(row, field.key)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <div className="py-12 text-center">
              <FileSpreadsheet size={28} className="mx-auto text-purple-300" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No records match these filters
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Try selecting a different branch or reference date.
              </p>
            </div>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
