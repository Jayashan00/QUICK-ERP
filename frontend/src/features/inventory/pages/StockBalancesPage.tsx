import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { TenantLink, useTenantRoute } from "@/core/routing";
import { Boxes, CheckCircle2, DollarSign, Layers, Package } from "lucide-react";
import { PERMISSIONS } from "@/core/permissions";
import { useBranch } from "@/core/branch/branch-context";
import { usePermissions } from "@/core/permissions/permission-context";
import { StatusBadge } from "@/shared/components/common/StatusBadge";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { Select } from "@/shared/components/forms/Select";
import { PageContainer } from "@/shared/components/layout/PageContainer";
import { PageHeader } from "@/shared/components/layout/PageHeader";
import { DataTable } from "@/shared/components/tables/DataTable";
import { FilterPanel } from "@/shared/components/tables/FilterPanel";
import type { Column } from "@/shared/components/tables/TableHeader";
import { TableToolbar } from "@/shared/components/tables/TableToolbar";
import { useTenantCurrency } from "@/features/settings/finance/currency";
import { useStockLevels } from "../hooks/useInventory";
import { useWarehouseOptions } from "../hooks/useWarehouseManagement";
import { useStockLocationOptions } from "../hooks/useStockLocationManagement";
import { InventoryExportActions } from "../components/InventoryExportActions";
import { PurchaseRequestFormModal } from "@/features/purchases/components/PurchasingForms";
import { productRelationshipStore } from "@/features/products/services/productRelationshipStore";
import type {
  StockAlertStatus,
  StockBalanceListItem,
} from "../types/inventory";
import type {
  StockGroupMode,
  StockSortField,
} from "../services/inventoryService";

function requestedStatus(value: string | null): StockAlertStatus | "all" {
  return value === "low_stock" ||
    value === "reorder_required" ||
    value === "out_of_stock" ||
    value === "healthy"
    ? value
    : "all";
}
export function StockBalancesPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toTenantPath } = useTenantRoute();
  const { currentBranch, branches } = useBranch();
  const { hasPermission } = usePermissions();
  const currency = useTenantCurrency();
  const canViewAllBranches = hasPermission(
    PERMISSIONS.INVENTORY.STOCK_VIEW_ALL_BRANCHES,
  );
  const permittedBranchIds = useMemo(
    () => branches.map((item) => item.id),
    [branches],
  );
  const [search, setSearch] = useState("");
  const [branchId, setBranchId] = useState(
    canViewAllBranches ? "all" : (currentBranch?.id ?? ""),
  );
  const [warehouseId, setWarehouseId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [status, setStatus] = useState<StockAlertStatus | "all">(
    requestedStatus(searchParams.get("status")),
  );
  const [sortField, setSortField] = useState<StockSortField>("productName");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [groupBy, setGroupBy] = useState<StockGroupMode>("branch");
  const [reorderPrefill, setReorderPrefill] = useState<{
    balanceId: string; productId: string; variantId?: string; branchId: string;
    warehouseId: string; locationId: string; available: number; lowStockLevel: number;
    suggestedQuantity: number;
    leadTimeDays?: number;
  } | null>(null);
  const effectiveBranchId = canViewAllBranches
    ? branchId
    : (currentBranch?.id ?? "");
  const warehousesQuery = useWarehouseOptions(
    effectiveBranchId && effectiveBranchId !== "all"
      ? effectiveBranchId
      : undefined,
  );
  const allowedWarehouses = (warehousesQuery.data ?? []).filter((item) =>
    permittedBranchIds.includes(item.branchId),
  );
  const locationsQuery = useStockLocationOptions(warehouseId || undefined);
  const allowedWarehouseIds = new Set(allowedWarehouses.map((item) => item.id));
  const allowedLocations = (locationsQuery.data ?? []).filter((item) =>
    allowedWarehouseIds.has(item.warehouseId),
  );
  const params = useMemo(
    () => ({
      search,
      branchId: effectiveBranchId,
      permittedBranchIds,
      warehouseId: warehouseId || undefined,
      locationId: locationId || undefined,
      status,
      sortField,
      sortOrder,
      page,
      pageSize,
      groupBy,
    }),
    [
      effectiveBranchId,
      groupBy,
      locationId,
      page,
      pageSize,
      permittedBranchIds,
      search,
      sortField,
      sortOrder,
      status,
      warehouseId,
    ],
  );
  const levels = useStockLevels(params);
  const resetPage = () => setPage(1);
  const changeBranch = (value: string) => {
    setBranchId(value);
    setWarehouseId("");
    setLocationId("");
    resetPage();
  };
  const changeWarehouse = (value: string) => {
    setWarehouseId(value);
    setLocationId("");
    resetPage();
  };
  const columns: Column<StockBalanceListItem>[] = [
    {
      key: "productName",
      header: "Product / Variant",
      sortable: false,
      render: (row) => (
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
            <Package size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-slate-900">{row.productName}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span className="rounded-md bg-purple-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#6d28d9]">
                {row.sku}
              </span>
              {row.variantName && <span>· {row.variantName}</span>}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "warehouseName",
      header: "Warehouse / Location",
      sortable: false,
      render: (row) => (
        <div>
          <div className="font-medium text-slate-800">{row.warehouseName}</div>
          <div className="text-xs text-slate-500">
            {row.locationName} · {row.branchName}
          </div>
        </div>
      ),
    },
    {
      key: "quantityOnHand",
      header: "On hand",
      align: "right",
      sortable: false,
      title: "Physical quantity currently in the warehouse location.",
    },
    {
      key: "quantityAvailable",
      header: "Available",
      align: "right",
      sortable: false,
      title: "On hand less committed quantities.",
    },
    {
      key: "quantityCommitted",
      header: "Committed",
      align: "right",
      sortable: false,
      title: "Quantity allocated to approved sales orders or pending fulfilment.",
    },
    {
      key: "quantityInTransit",
      header: "In transit",
      align: "right",
      sortable: false,
      title: "Quantity dispatched between locations or branches but not yet received.",
    },
    {
      key: "stockValue",
      header: "Stock value",
      align: "right",
      sortable: false,
      render: (row) => currency.formatMoney(row.stockValue),
    },
    {
      key: "alertStatus",
      header: "Status",
      sortable: false,
      render: (row) => (
        <div className="flex items-center gap-2">
          <StatusBadge
            status={row.alertStatus}
            tone={
              row.alertStatus === "out_of_stock" ||
              row.alertStatus === "reorder_required"
                ? "danger"
                : row.alertStatus === "healthy"
                  ? "success"
                  : "warning"
            }
          />
          {row.alertStatus !== "healthy" && (
            <button
              type="button"
              className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              onClick={(event) => {
                event.stopPropagation();
                const preferredSupplier = productRelationshipStore.suppliers()
                  .filter((relationship) => relationship.tenantId === row.tenantId &&
                    relationship.productId === row.productId && relationship.isActive)
                  .sort((left, right) => Number(right.isPreferred) - Number(left.isPreferred))[0];
                setReorderPrefill({
                  balanceId: row.id,
                  productId: row.productId,
                  variantId: row.variantId,
                  branchId: row.branchId,
                  warehouseId: row.warehouseId,
                  locationId: row.locationId,
                  available: row.quantityAvailable,
                  lowStockLevel: row.reorderLevel,
                  suggestedQuantity: Math.max(1, (row.minStockLevel ?? row.reorderLevel) + row.reorderLevel - row.quantityAvailable),
                  leadTimeDays: preferredSupplier?.leadTimeDays ?? 14,
                });
              }}
            >
              Create Request
            </button>
          )}
        </div>
      ),
    },
  ];
  const onSort = (field: string) => {
    const next = field as StockSortField;
    if (sortField === next)
      setSortOrder((value) => (value === "asc" ? "desc" : "asc"));
    else {
      setSortField(next);
      setSortOrder("asc");
    }
    resetPage();
  };
  return (
    <PageContainer>
      <PageHeader
        title="Stock Levels"
        description={`Read-only stock visibility for ${branchId === "all" ? "all permitted branches" : (currentBranch?.name ?? "the selected branch")}. Quantity changes require a future adjustment or count workflow.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <InventoryExportActions
              request={{ kind: "stock-levels", params }}
            />
            <TenantLink
              className="rounded-xl border border-white/80 bg-white/80 px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-xs backdrop-blur-md hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9]"
              to="/inventory"
            >
              Inventory overview
            </TenantLink>
          </div>
        }
      />
      {levels.error ? (
        <ErrorState
          title="Unable to load stock levels"
          onRetry={() => void levels.refetch()}
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
                <Boxes size={22} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Total SKUs
                </span>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {levels.data?.summary.trackedProducts ?? 0}
                </p>
                <p className="mt-1 text-xs text-slate-500">Tracked catalog items</p>
              </div>
            </div>

            <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
                <Package size={22} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  On Hand
                </span>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {levels.data?.summary.totalOnHandQuantity ?? 0}
                </p>
                <p className="mt-1 text-xs text-slate-500">Physical units in stock</p>
              </div>
            </div>

            <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
                <CheckCircle2 size={22} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Available
                </span>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {levels.data?.summary.totalAvailableQuantity ?? 0}
                </p>
                <p className="mt-1 text-xs text-slate-500">Uncommitted units</p>
              </div>
            </div>

            <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
                <DollarSign size={22} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Stock Value
                </span>
                <p className="mt-1 truncate text-xl font-bold text-slate-900">
                  {currency.formatMoney(
                    levels.data?.summary.totalStockValue ?? 0,
                  )}
                </p>
                <p className="mt-1 text-xs text-slate-500">Total inventory valuation</p>
              </div>
            </div>
          </div>
          <div className="glass-card rounded-2xl p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                  <Layers size={18} aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-semibold text-slate-900">
                    Stock by {groupBy}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Shared balance data summarized without duplicated stores.
                  </p>
                </div>
              </div>
              <Select
                className="w-44"
                value={groupBy}
                onChange={(event) =>
                  setGroupBy(event.target.value as StockGroupMode)
                }
                options={[
                  { value: "branch", label: "By Branch" },
                  { value: "warehouse", label: "By Warehouse" },
                  { value: "location", label: "By Location" },
                ]}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {levels.data?.groups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  className="rounded-xl border border-slate-200/80 bg-white/70 p-4 text-left transition hover:border-purple-300 hover:bg-purple-50/60"
                  onClick={() => {
                    if (groupBy === "branch" && canViewAllBranches) changeBranch(group.id);
                    if (groupBy === "warehouse") changeWarehouse(group.id);
                    if (groupBy === "location") {
                      setLocationId(group.id);
                      resetPage();
                    }
                  }}
                >
                  <div className="font-semibold text-slate-900">
                    {group.label}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-600 sm:grid-cols-3">
                    <span>{group.totalSkus} SKUs</span>
                    <span>{group.onHand} on hand</span>
                    <span>{group.available} available</span>
                    <span>{group.committed} committed</span>
                    <span
                      className={
                        group.lowStock ? "font-semibold text-amber-700" : ""
                      }
                    >
                      {group.lowStock} alerts
                    </span>
                    <span>{currency.formatMoney(group.stockValue)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
          <DataTable
            columns={columns}
            data={levels.data?.data ?? []}
            keyField="id"
            isLoading={levels.isLoading}
            onRowClick={(row) =>
              navigate(
                toTenantPath(
                  `/inventory/stock/${row.productId}${row.variantId ? `?variantId=${row.variantId}` : ""}`,
                ),
              )
            }
            emptyTitle={
              search || warehouseId || locationId || status !== "all"
                ? "No stock balances match your filters"
                : "No stock balances found"
            }
            emptyMessage={
              search || warehouseId || locationId || status !== "all"
                ? "Try adjusting the search or stock filters."
                : "No stock records are available in your permitted branch scope."
            }
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={onSort}
            pagination={{
              page,
              pageSize,
              total: levels.data?.total ?? 0,
              onPageChange: setPage,
              onPageSizeChange: (value) => {
                setPageSize(value);
                setPage(1);
              },
            }}
            toolbar={
              <TableToolbar
                searchValue={search}
                onSearchChange={(value) => {
                  setSearch(value);
                  resetPage();
                }}
                searchPlaceholder="Search product, SKU, warehouse..."
                filters={
                  <FilterPanel
                    activeFilterCount={
                      (branchId !== "all" ? 1 : 0) +
                      (warehouseId ? 1 : 0) +
                      (locationId ? 1 : 0) +
                      (status !== "all" ? 1 : 0)
                    }
                    onReset={() => {
                      if (canViewAllBranches) setBranchId("all");
                      setWarehouseId("");
                      setLocationId("");
                      setStatus("all");
                      resetPage();
                    }}
                  >
                    {canViewAllBranches && (
                      <Select
                        className="h-8 w-full py-0 text-xs sm:w-auto"
                        aria-label="Filter stock by branch"
                        value={branchId}
                        onChange={(event) => changeBranch(event.target.value)}
                        options={[
                          { value: "all", label: "All permitted branches" },
                          ...branches.map((item) => ({
                            value: item.id,
                            label: item.name,
                          })),
                        ]}
                      />
                    )}
                    <Select
                      className="h-8 w-full py-0 text-xs sm:w-auto"
                      aria-label="Filter stock by warehouse"
                      value={warehouseId}
                      onChange={(event) => changeWarehouse(event.target.value)}
                      options={[
                        { value: "", label: "All warehouses" },
                        ...allowedWarehouses.map((item) => ({
                          value: item.id,
                          label: item.name,
                        })),
                      ]}
                    />
                    <Select
                      className="h-8 w-full py-0 text-xs sm:w-auto"
                      aria-label="Filter stock by location"
                      value={locationId}
                      onChange={(event) => {
                        setLocationId(event.target.value);
                        resetPage();
                      }}
                      options={[
                        { value: "", label: "All locations" },
                        ...allowedLocations.map((item) => ({
                          value: item.id,
                          label: item.name,
                        })),
                      ]}
                    />
                    <Select
                      className="h-8 w-full py-0 text-xs sm:w-auto"
                      aria-label="Filter stock by status"
                      value={status}
                      onChange={(event) => {
                        setStatus(
                          event.target.value as StockAlertStatus | "all",
                        );
                        resetPage();
                      }}
                      options={[
                        { value: "all", label: "All statuses" },
                        { value: "healthy", label: "Healthy" },
                        { value: "low_stock", label: "Low stock" },
                        {
                          value: "reorder_required",
                          label: "Reorder required",
                        },
                        { value: "out_of_stock", label: "Out of stock" },
                      ]}
                    />
                  </FilterPanel>
                }
              />
            }
          />
        </div>
      )}
      <PurchaseRequestFormModal
        isOpen={Boolean(reorderPrefill)}
        initialReorder={reorderPrefill ?? undefined}
        onClose={() => setReorderPrefill(null)}
      />
    </PageContainer>
  );
}
