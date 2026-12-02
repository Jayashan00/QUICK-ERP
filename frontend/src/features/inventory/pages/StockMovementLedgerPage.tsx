import { formatDateTime } from '@/shared/utils/formatters';
import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Layers, Package } from "lucide-react";
import { PageHeader } from "@/shared/components/layout/PageHeader";
import { DataTable } from "@/shared/components/tables/DataTable";
import type { Column } from "@/shared/components/tables/TableHeader";
import { TableToolbar } from "@/shared/components/tables/TableToolbar";
import { StatusBadge } from "@/shared/components/common/StatusBadge";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { TextInput } from "@/shared/components/forms/TextInput";
import { InventoryTrackingFilters } from "../components/InventoryTrackingFilters";
import { InventoryExportActions } from "../components/InventoryExportActions";
import { useInventoryListFilters } from "../hooks/useInventoryListFilters";
import { useStockMovementLedger } from "../hooks/useInventoryTracking";
import type {
  StockMovementLedgerItem,
  StockMovementType,
} from "../types/inventory";
const movementLabels: Record<StockMovementType, string> = {
  wastage: "Wastage",
  opening_balance: "Opening Balance",
  goods_receipt: "GRN / Stock In",
  sale: "Sale / POS Stock Out",
  reservation: "Reservation",
  reservation_release: "Reservation Release",
  transfer_out: "Transfer Out",
  transfer_in: "Transfer In",
  adjustment_in: "Adjustment Increase",
  adjustment_out: "Adjustment Decrease",
  return_in: "Return In",
  return_out: "Return Out",
  stock_count: "Stock Count Correction",
};
export function StockMovementLedgerPage() {
  const f = useInventoryListFilters("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const params = useMemo(
    () => ({
      search: f.debouncedSearch,
      branchId: f.effectiveBranchId,
      permittedBranchIds: f.permittedBranchIds,
      warehouseId: f.warehouseId || undefined,
      locationId: f.locationId || undefined,
      productId: f.productId || undefined,
      movementType: f.status as StockMovementType | "all",
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      page: f.page,
      pageSize: f.pageSize,
      sortField: f.sortField || "movementDate",
      sortOrder: f.sortField ? f.sortOrder : "desc",
    }),
    [
      dateFrom,
      dateTo,
      f.debouncedSearch,
      f.effectiveBranchId,
      f.locationId,
      f.page,
      f.pageSize,
      f.permittedBranchIds,
      f.productId,
      f.sortField,
      f.sortOrder,
      f.status,
      f.warehouseId,
    ],
  );
  const query = useStockMovementLedger(params);
  const columns: Column<StockMovementLedgerItem>[] = [
    {
      key: "movementDate",
      header: "Date / Time",
      sortable: true,
      render: (row) => (
        <div className="whitespace-nowrap">
          <div className="font-medium text-slate-800">{formatDateTime(row.movementDate)}</div>
          {row.createdByName && (
            <div className="text-xs text-slate-500">{row.createdByName}</div>
          )}
        </div>
      ),
    },
    {
      key: "type",
      header: "Movement",
      sortable: true,
      render: (row) => (
        <StatusBadge
          status={row.type}
          label={movementLabels[row.type]}
          tone={row.quantity > 0 ? "success" : "default"}
        />
      ),
    },
    {
      key: "productName",
      header: "Product / Variant",
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
            <Package size={16} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900">{row.productName}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-slate-500">
              <span className="max-w-[160px] truncate rounded-md bg-purple-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#6d28d9]">
                {row.sku}
              </span>
              {row.variantName && <span>· {row.variantName}</span>}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "quantity",
      header: "Qty",
      align: "right",
      sortable: true,
      render: (row) => (
        <span
          className={
            row.quantity > 0
              ? "whitespace-nowrap font-bold text-[#00a854]"
              : "whitespace-nowrap font-bold text-red-600"
          }
        >
          {row.quantity > 0 ? "+" : ""}
          {row.quantity}
        </span>
      ),
    },
    {
      key: "sourceLocationName",
      header: "Source → Destination",
      render: (row) => {
        const src = row.sourceLocationName
          ? `${row.sourceBranchName} (${row.sourceLocationName})`
          : "External / Opening";
        const dst = row.destinationLocationName
          ? `${row.destinationBranchName} (${row.destinationLocationName})`
          : "Issued / External";
        return (
          <div className="max-w-[200px] text-xs">
            <div className="truncate font-medium text-slate-800" title={src}>{src}</div>
            <div className="truncate text-slate-500" title={dst}>→ {dst}</div>
          </div>
        );
      },
    },
    {
      key: "referenceNumber",
      header: "Reference",
      sortable: true,
      render: (row) => (
        <span
          className="inline-block max-w-[130px] truncate rounded-lg bg-purple-50 px-2 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]"
          title={row.referenceNumber}
        >
          {row.referenceNumber}
        </span>
      ),
    },
  ];
  const reset = () => {
    f.reset();
    setDateFrom("");
    setDateTo("");
  };
  const rows = query.data?.data ?? [];
  const totalIn = rows.filter((r) => r.quantity > 0).reduce((s, r) => s + r.quantity, 0);
  const totalOut = rows.filter((r) => r.quantity < 0).reduce((s, r) => s + Math.abs(r.quantity), 0);
  const netChange = totalIn - totalOut;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock Movement Ledger"
        description="Immutable audit history for stock receipts, issues, transfers, adjustments, returns, reservations, and counts."
        actions={
          <InventoryExportActions request={{ kind: "movements", params }} />
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <ArrowLeftRight size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Total Movements
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{query.data?.total ?? 0}</p>
            <p className="mt-1 text-xs text-slate-500">Matching ledger entries</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
            <ArrowDownLeft size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Stock In (+)
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">+{totalIn}</p>
            <p className="mt-1 text-xs text-slate-500">Units received on page</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
            <ArrowUpRight size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Stock Out (-)
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">-{totalOut}</p>
            <p className="mt-1 text-xs text-slate-500">Units issued on page</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
            <Layers size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Net Page Change
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {netChange > 0 ? `+${netChange}` : netChange}
            </p>
            <p className="mt-1 text-xs text-slate-500">Net units on current page</p>
          </div>
        </div>
      </div>
      {query.error ? (
        <ErrorState
          title="Unable to load stock movement ledger"
          onRetry={() => void query.refetch()}
        />
      ) : (
        <DataTable
          columns={columns}
          data={query.data?.data ?? []}
          keyField="id"
          isLoading={query.isLoading}
          emptyTitle={
            f.search || f.warehouseId || f.locationId || f.productId || f.status !== "all" || dateFrom || dateTo
              ? "No movements match your filters"
              : "No stock movements found"
          }
          emptyMessage={
            f.search || f.warehouseId || f.locationId || f.productId || f.status !== "all" || dateFrom || dateTo
              ? "Try adjusting the ledger filters or date range."
              : "No stock movement history is available in your permitted branch scope."
          }
          sortField={f.sortField || "movementDate"}
          sortOrder={f.sortField ? f.sortOrder : "desc"}
          onSort={f.onSort}
          pagination={{
            page: f.page,
            pageSize: f.pageSize,
            total: query.data?.total ?? 0,
            onPageChange: f.setPage,
            onPageSizeChange: f.setPageSize,
          }}
          toolbar={
            <TableToolbar
              searchValue={f.search}
              onSearchChange={f.setSearch}
              searchPlaceholder="Search product, SKU, serial, batch or reference..."
              filters={
                <InventoryTrackingFilters
                  {...f}
                  onBranch={f.setBranchId}
                  onWarehouse={f.setWarehouseId}
                  onLocation={f.setLocationId}
                  onProduct={f.setProductId}
                  onStatus={f.setStatus}
                  onReset={reset}
                  statusOptions={[
                    { value: "all", label: "All movement types" },
                    ...Object.entries(movementLabels).map(([value, label]) => ({
                      value,
                      label,
                    })),
                  ]}
                  extra={
                    <>
                      <TextInput
                        className="h-8 w-full py-0 text-xs sm:w-auto"
                        aria-label="Movement date from"
                        type="date"
                        value={dateFrom}
                        onChange={(event) => {
                          setDateFrom(event.target.value);
                          f.setPage(1);
                        }}
                      />
                      <TextInput
                        className="h-8 w-full py-0 text-xs sm:w-auto"
                        aria-label="Movement date to"
                        type="date"
                        value={dateTo}
                        onChange={(event) => {
                          setDateTo(event.target.value);
                          f.setPage(1);
                        }}
                      />
                    </>
                  }
                />
              }
            />
          }
        />
      )}
    </div>
  );
}
