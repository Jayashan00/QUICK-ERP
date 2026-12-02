import { formatDateTime } from '@/shared/utils/formatters';
import { useMemo, useState } from "react";
import { Activity, Flame, Gauge, Package, TrendingUp } from "lucide-react";
import { useCategoryOptions } from "@/features/products/hooks/useProductMasterData";
import { DataTable } from "@/shared/components/tables/DataTable";
import type { Column } from "@/shared/components/tables/TableHeader";
import { TableToolbar } from "@/shared/components/tables/TableToolbar";
import { StatusBadge } from "@/shared/components/common/StatusBadge";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { Select } from "@/shared/components/forms/Select";
import { TextInput } from "@/shared/components/forms/TextInput";
import { PageHeader } from "@/shared/components/layout/PageHeader";
import { InventoryExportActions } from "../components/InventoryExportActions";
import { InventoryTrackingFilters } from "../components/InventoryTrackingFilters";
import { useInventoryListFilters } from "../hooks/useInventoryListFilters";
import { useStockVelocity } from "../hooks/useStockVelocity";
import type { StockVelocityClass, StockVelocityItem } from "../types/stockVelocity";

const velocityLabels: Record<StockVelocityClass, string> = {
  fast: "Fast",
  medium: "Medium",
  slow: "Slow",
  no_movement: "No Movement",
};
const velocityTones: Record<StockVelocityClass, "success" | "info" | "warning" | "default"> = {
  fast: "success",
  medium: "info",
  slow: "warning",
  no_movement: "default",
};

export function StockVelocityPage() {
  const filters = useInventoryListFilters("all");
  const categories = useCategoryOptions();
  const [categoryId, setCategoryId] = useState("all");
  const [dateFrom, setDateFrom] = useState(() => new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10));
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const params = useMemo(
    () => ({
      search: filters.debouncedSearch,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      categoryId,
      productId: filters.productId || undefined,
      velocityClass: filters.status as StockVelocityClass | "all",
      branchId: filters.effectiveBranchId,
      warehouseId: filters.warehouseId || undefined,
      locationId: filters.locationId || undefined,
      sortField: (filters.sortField || "outboundQuantity") as keyof Pick<StockVelocityItem, "productName" | "sku" | "stockOnHand" | "movementQuantity" | "inboundQuantity" | "outboundQuantity" | "inboundPerDay" | "outboundPerDay" | "movementCount" | "lastMovementAt" | "velocityClass">,
      sortOrder: filters.sortField ? filters.sortOrder : "desc",
      page: filters.page,
      pageSize: filters.pageSize,
    }),
    [categoryId, dateFrom, dateTo, filters.debouncedSearch, filters.effectiveBranchId, filters.locationId, filters.page, filters.pageSize, filters.productId, filters.sortField, filters.sortOrder, filters.status, filters.warehouseId],
  );
  const query = useStockVelocity(params);
  const columns: Column<StockVelocityItem>[] = [
    {
      key: "productName",
      header: "Product",
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
            <Package size={16} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900">{row.productName}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span className="max-w-[160px] truncate rounded-md bg-purple-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#6d28d9]">
                {row.sku}
              </span>
              <span>· {row.categoryName}</span>
            </div>
          </div>
        </div>
      ),
    },
    { key: "stockOnHand", header: "On Hand", align: "right", sortable: true },
    {
      key: "movementQuantity",
      header: "In / Out",
      align: "right",
      sortable: true,
      render: (row) => (
        <div className="whitespace-nowrap text-xs">
          <span className="font-semibold text-[#00a854]">+{row.inboundQuantity}</span>
          <span className="mx-1 text-slate-300">/</span>
          <span className="font-semibold text-red-600">-{row.outboundQuantity}</span>
        </div>
      ),
    },
    {
      key: "outboundPerDay",
      header: "In / Out Day",
      align: "right",
      sortable: true,
      render: (row) => (
        <span className="whitespace-nowrap text-xs text-slate-700">
          {row.inboundPerDay.toFixed(2)} / {row.outboundPerDay.toFixed(2)}
        </span>
      ),
    },
    { key: "movementCount", header: "Movements", align: "right", sortable: true },
    {
      key: "lastMovementAt",
      header: "Last Movement",
      sortable: true,
      render: (row) => (
        <span className="whitespace-nowrap text-xs text-slate-600">
          {row.lastMovementAt ? formatDateTime(row.lastMovementAt) : "—"}
        </span>
      ),
    },
    {
      key: "velocityClass",
      header: "Velocity",
      sortable: true,
      render: (row) => (
        <StatusBadge
          status={row.velocityClass}
          label={velocityLabels[row.velocityClass]}
          tone={velocityTones[row.velocityClass]}
        />
      ),
    },
  ];
  const rows = query.data?.data ?? [];
  const fastCount = rows.filter((r) => r.velocityClass === "fast").length;
  const mediumSlowCount = rows.filter((r) => r.velocityClass === "medium" || r.velocityClass === "slow").length;
  const totalMovementQty = rows.reduce((s, r) => s + r.movementQuantity, 0);

  const reset = () => {
    filters.reset();
    setCategoryId("all");
    setDateFrom(new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10));
    setDateTo(new Date().toISOString().slice(0, 10));
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Stock Velocity" description="Review stock moving in and out by product across your permitted branches and locations." actions={<InventoryExportActions request={{ kind: "velocity", params: { ...params, permittedBranchIds: filters.permittedBranchIds } }} />} />
      <div className="glass-card flex items-start gap-3 rounded-2xl border-purple-200/80 bg-purple-50/70 p-4 text-sm text-[#5b21b6]">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
          <Gauge size={16} aria-hidden="true" />
        </span>
        <p className="pt-0.5">Daily rates divide physical movement quantities by calendar days in the selected period. Reservations, opening balances, and stock counts are excluded. Current on-hand stock is shown separately. Fast means 6+ movements or 30+ units, Medium means 3+ or 10+, and Slow means some movement.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <Package size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Tracked Products</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{query.data?.total ?? 0}</p>
            <p className="mt-1 text-xs text-slate-500">Matching velocity filters</p>
          </div>
        </div>
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
            <Flame size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Fast Moving</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{fastCount}</p>
            <p className="mt-1 text-xs text-slate-500">High turnover on page</p>
          </div>
        </div>
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
            <TrendingUp size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Medium / Slow</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{mediumSlowCount}</p>
            <p className="mt-1 text-xs text-slate-500">Moderate turnover on page</p>
          </div>
        </div>
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
            <Activity size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Movement Qty</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{totalMovementQty}</p>
            <p className="mt-1 text-xs text-slate-500">Total units moved on page</p>
          </div>
        </div>
      </div>
      {dateFrom && dateTo && dateFrom > dateTo && <p role="alert" className="text-sm text-red-700">The start date must be on or before the end date.</p>}
      {query.error ? <ErrorState title="Unable to load stock velocity" message="Velocity data could not be calculated for this inventory scope." onRetry={() => void query.refetch()} /> : (
        <DataTable
          columns={columns}
          data={query.data?.data ?? []}
          keyField="id"
          isLoading={query.isLoading}
          emptyTitle={filters.search || filters.warehouseId || filters.locationId || filters.productId || filters.status !== "all" || categoryId !== "all" || dateFrom || dateTo ? "No stock matches these velocity filters" : "No stock velocity data"}
          emptyMessage="Try a broader date range or different branch, location, product, or category."
          sortField={filters.sortField || "outboundQuantity"}
          sortOrder={filters.sortField ? filters.sortOrder : "desc"}
          onSort={filters.onSort}
          pagination={{ page: filters.page, pageSize: filters.pageSize, total: query.data?.total ?? 0, onPageChange: filters.setPage, onPageSizeChange: filters.setPageSize }}
          toolbar={<TableToolbar searchValue={filters.search} onSearchChange={filters.setSearch} searchPlaceholder="Search product, SKU or category..." filters={<InventoryTrackingFilters {...filters} onBranch={filters.setBranchId} onWarehouse={filters.setWarehouseId} onLocation={filters.setLocationId} onProduct={filters.setProductId} onStatus={filters.setStatus} onReset={reset} statusOptions={[{ value: "all", label: "All velocity classes" }, ...Object.entries(velocityLabels).map(([value, label]) => ({ value, label }))]} extra={<><Select className="h-8 w-full py-0 text-xs sm:w-auto" aria-label="Filter by product category" value={categoryId} onChange={(event) => { setCategoryId(event.target.value); filters.setPage(1); }} options={[{ value: "all", label: "All categories" }, ...(categories.data ?? []).map((item) => ({ value: item.id, label: item.name }))]} /><TextInput className="h-8 w-full py-0 text-xs sm:w-auto" aria-label="Velocity date from" type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); filters.setPage(1); }} /><TextInput className="h-8 w-full py-0 text-xs sm:w-auto" aria-label="Velocity date to" type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); filters.setPage(1); }} /></>} />} />}
        />
      )}
    </div>
  );
}
