import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Truck,
  CheckCircle2,
  Clock,
  XCircle,
  Plus,
  Trash2,
  MapPin,
  Edit,
  Power,
  PowerOff,
  Download,
  FileSpreadsheet,
  TrendingUp,
} from 'lucide-react';

import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { DataTable } from '@/shared/components/tables/DataTable';
import { TableToolbar } from '@/shared/components/tables/TableToolbar';
import { FilterPanel } from '@/shared/components/tables/FilterPanel';
import { Button } from '@/shared/components/common/Button';
import { Dropdown } from '@/shared/components/common/Dropdown';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { Card } from '@/shared/components/common/Card';
import { controlBase } from '@/shared/components/forms/controlStyles';
import { cn } from '@/shared/utils/cn';
import { getErrorMessage } from '@/shared/utils/errors';
import { appToast } from '@/shared/utils/toast';
import { PERMISSIONS } from '@/core/permissions';
import { usePermissions } from '@/core/permissions/permission-context';

import type { Column } from '@/shared/components/tables/TableHeader';
import type { DropdownItem } from '@/shared/components/common/Dropdown';
import type { Supplier, SupplierStatus } from '@/features/suppliers/types/supplier';
import type { CreateSupplierInput } from '../services/supplierService';
import { useSuppliers } from '../hooks/useSuppliers';
import { SupplierStatusBadge } from '../components/SupplierStatusBadge';
import { SupplierFormModal } from '../components/SupplierFormModal';
import { useSupplierExport } from '../hooks/useSupplierExport';

export function SupplierListPage() {
  const navigate = useNavigate();
  const { hasPermission } = usePermissions();
  const canCreate = hasPermission(PERMISSIONS.SUPPLIERS.SUPPLIERS_CREATE);
  const canEdit = hasPermission(PERMISSIONS.SUPPLIERS.SUPPLIERS_EDIT);
  const canDelete = hasPermission(PERMISSIONS.SUPPLIERS.SUPPLIERS_DELETE);
  const canExport = hasPermission(PERMISSIONS.SUPPLIERS.SUPPLIERS_EXPORT);
  const { exportSuppliers, isExporting } = useSupplierExport();

  const {
    suppliers,
    total,
    isLoading,
    error,
    refetch,
    search,
    setSearch,
    status,
    setStatus,
    country,
    setCountry,
    sortField,
    sortOrder,
    toggleSort,
    resetFilters,
    page,
    setPage,
    pageSize,
    exportParams,
    setPageSize,
    deleteSupplier,
    isDeleting,
    createSupplier,
    updateSupplier,
    isUpdating,
  } = useSuppliers();

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [deletingSupplier, setDeletingSupplier] = useState<Supplier | null>(null);
  const [deactivatingSupplier, setDeactivatingSupplier] = useState<Supplier | null>(null);

  const openCreateModal = () => {
    setEditingSupplier(null);
    setIsFormOpen(true);
  };

  const openEditModal = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setIsFormOpen(true);
  };

  const handleFormSubmit = async (payload: CreateSupplierInput) => {
    if (editingSupplier) {
      await updateSupplier(editingSupplier.id, payload);
    } else {
      await createSupplier(payload);
    }
  };

  // Stats calculation
  const activeCount = suppliers.filter((s) => s.status === 'active').length;
  const pendingCount = suppliers.filter((s) => s.status === 'pending').length;
  const inactiveCount = suppliers.filter((s) => s.status === 'inactive').length;

  const columns: Column<Supplier>[] = [
    {
      key: 'code',
      header: 'Code',
      sortable: true,
      render: (row) => (
        <span className="inline-flex whitespace-nowrap rounded-lg bg-purple-50 px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9]">
          {row.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Supplier Name',
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#7c3aed] text-xs font-bold text-white shadow-2xs">
            {row.name.charAt(0).toUpperCase()}
          </span>
          <div>
            <div className="font-semibold text-slate-900">{row.name}</div>
            <div className="text-xs text-slate-500">{row.email}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'contactPerson',
      header: 'Contact Person',
      sortable: true,
      render: (row) => (
        <div>
          <div className="font-medium text-slate-800">{row.contactPerson}</div>
          <div className="text-xs text-slate-500">{row.phone}</div>
        </div>
      ),
    },
    {
      key: 'city',
      header: 'Location',
      render: (row) => {
        const parts = [row.address.city, row.address.state, row.address.country].filter(Boolean);
        return parts.length > 0 ? (
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <MapPin size={13} className="shrink-0 text-slate-400" />
            <span>{parts.join(', ')}</span>
          </div>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        );
      },
    },
    {
      key: 'currency',
      header: 'Terms & Currency',
      render: (row) => (
        <div className="flex items-center gap-1.5 text-xs text-slate-700">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
            {row.currency}
          </span>
          <span className="text-slate-400">•</span>
          <span>
            {row.paymentTermsDays ? `${row.paymentTermsDays} Days` : 'Immediate'}
          </span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      width: '110px',
      render: (row) => <SupplierStatusBadge status={row.status} />,
    },
  ];

  const handleConfirmDelete = async () => {
    if (!deletingSupplier) return;
    try {
      await deleteSupplier(deletingSupplier.id);
      appToast.success(`Supplier "${deletingSupplier.name}" deleted successfully.`);
      setDeletingSupplier(null);
    } catch (err) {
      appToast.error(getErrorMessage(err, 'Unable to delete supplier. Please try again.'));
    }
  };

  const handleActivate = async (supplier: Supplier) => {
    try {
      await updateSupplier(supplier.id, { status: 'active' });
      appToast.success(`Supplier "${supplier.name}" is now active.`);
    } catch (err) {
      appToast.error(getErrorMessage(err, 'Unable to activate supplier. Please try again.'));
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivatingSupplier) return;
    try {
      await updateSupplier(deactivatingSupplier.id, { status: 'inactive' });
      appToast.success(`Supplier "${deactivatingSupplier.name}" has been deactivated.`);
      setDeactivatingSupplier(null);
    } catch (err) {
      appToast.error(getErrorMessage(err, 'Unable to deactivate supplier. Please try again.'));
    }
  };

  const hasActiveFilters = status !== 'all' || country !== 'all' || Boolean(search);
  const activeFiltersCount = (status !== 'all' ? 1 : 0) + (country !== 'all' ? 1 : 0);

  return (
    <PageContainer>
      <PageHeader
        title="Suppliers"
        description="Manage supplier directory, vendor profiles, contact details, and payment terms."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <Dropdown
                align="right"
                trigger={
                  <Button
                    variant="secondary"
                    className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white"
                    leftIcon={<Download size={16} />}
                    isLoading={isExporting}
                  >
                    Export
                  </Button>
                }
                items={[
                  { key: 'csv', label: 'Export CSV', icon: <Download size={14} />, onClick: () => void exportSuppliers(exportParams, 'csv') },
                  { key: 'excel', label: 'Export Excel', icon: <FileSpreadsheet size={14} />, onClick: () => void exportSuppliers(exportParams, 'excel') },
                ]}
              />
            )}
            {canCreate && (
              <Button
                variant="primary"
                className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
                leftIcon={<Plus size={16} />}
                onClick={openCreateModal}
              >
                Add Supplier
              </Button>
            )}
          </div>
        }
      />

      {/* KPI Stats */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <Truck size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Total Suppliers</span>
            <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{total}</div>
            <div className="mt-1.5 text-xs font-medium text-slate-600">Registered vendors</div>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
            <CheckCircle2 size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Active Vendors</span>
            <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{activeCount}</div>
            <div className="mt-1.5 flex items-center gap-1 text-xs font-medium text-emerald-700">
              <TrendingUp size={13} /> In good standing
            </div>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
            <Clock size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Pending Review</span>
            <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{pendingCount}</div>
            <div className="mt-1.5 text-xs font-medium text-slate-600">Awaiting verification</div>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-slate-600 text-white shadow-sm">
            <XCircle size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Inactive</span>
            <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{inactiveCount}</div>
            <div className="mt-1.5 text-xs font-medium text-slate-600">Dormant vendors</div>
          </div>
        </div>
      </div>

      {/* Data Table with Search, Filters, Sorting, and Pagination */}
      {error ? (
        <Card className="p-0">
          <ErrorState message={error} onRetry={() => void refetch()} />
        </Card>
      ) : (
        <DataTable<Supplier>
          columns={columns}
          data={suppliers}
          keyField="id"
          isLoading={isLoading}
          sortField={sortField}
          sortOrder={sortOrder}
          onSort={toggleSort}
          emptyTitle={hasActiveFilters ? 'No suppliers match your search or filters' : 'No suppliers found'}
          emptyMessage={
            hasActiveFilters
              ? 'Try adjusting your search query or filter settings.'
              : 'No suppliers have been added to the directory yet.'
          }
          emptyAction={
            hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                Reset Filters
              </Button>
            ) : canCreate ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus size={14} />}
                onClick={openCreateModal}
              >
                Add Supplier
              </Button>
            ) : undefined
          }
          onRowClick={(supplier) => navigate(`/suppliers/${supplier.id}`)}
          rowActions={(supplier) => {
            const actions: DropdownItem[] = [];

            if (canEdit) {
              actions.push({
                key: 'edit',
                label: 'Edit Supplier',
                icon: <Edit size={14} />,
                onClick: () => openEditModal(supplier),
              });

              if (supplier.status === 'active') {
                actions.push({
                  key: 'deactivate',
                  label: 'Deactivate Supplier',
                  icon: <PowerOff size={14} />,
                  onClick: () => setDeactivatingSupplier(supplier),
                });
              } else if (supplier.status === 'inactive') {
                actions.push({
                  key: 'activate',
                  label: 'Activate Supplier',
                  icon: <Power size={14} />,
                  onClick: () => void handleActivate(supplier),
                });
              }
            }

            if (canDelete) {
              actions.push({
                key: 'delete',
                label: 'Delete Supplier',
                icon: <Trash2 size={14} />,
                danger: true,
                onClick: () => setDeletingSupplier(supplier),
              });
            }

            return actions;
          }}
          pagination={{
            page,
            pageSize,
            total,
            onPageChange: setPage,
            onPageSizeChange: setPageSize,
          }}
          toolbar={
            <TableToolbar
              searchValue={search}
              onSearchChange={setSearch}
              searchPlaceholder="Search by name, code, contact, email, phone..."
              filters={
                <FilterPanel
                  activeFilterCount={activeFiltersCount}
                  onReset={resetFilters}
                >
                  <select
                    className={cn(controlBase, 'h-8 w-full py-0 text-xs sm:w-auto')}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SupplierStatus | 'all')}
                    aria-label="Filter by Status"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="pending">Pending</option>
                    <option value="inactive">Inactive</option>
                  </select>
                  <select
                    className={cn(controlBase, 'h-8 w-full py-0 text-xs sm:w-auto')}
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    aria-label="Filter by Country"
                  >
                    <option value="all">All Countries</option>
                    <option value="US">United States (US)</option>
                    <option value="DE">Germany (DE)</option>
                    <option value="JP">Japan (JP)</option>
                    <option value="CA">Canada (CA)</option>
                    <option value="GB">United Kingdom (GB)</option>
                    <option value="CN">China (CN)</option>
                  </select>
                </FilterPanel>
              }
            />
          }
        />
      )}

      {/* Delete Confirmation Dialog */}
      {canDelete && (
        <ConfirmDialog
          isOpen={Boolean(deletingSupplier)}
          title="Delete Supplier"
          message={`Are you sure you want to delete supplier "${deletingSupplier?.name}" (${deletingSupplier?.code})? This action cannot be undone.`}
          variant="danger"
          confirmLabel="Delete Supplier"
          isLoading={isDeleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeletingSupplier(null)}
        />
      )}

      {canEdit && (
        <ConfirmDialog
          isOpen={Boolean(deactivatingSupplier)}
          title="Deactivate Supplier"
          message={`Deactivate "${deactivatingSupplier?.name}" (${deactivatingSupplier?.code})? The supplier record will remain in the directory and can be activated again.`}
          variant="warning"
          confirmLabel="Deactivate Supplier"
          isLoading={isUpdating}
          onConfirm={handleConfirmDeactivate}
          onCancel={() => setDeactivatingSupplier(null)}
        />
      )}
      {(canCreate || canEdit) && (
        <SupplierFormModal
          isOpen={isFormOpen}
          onClose={() => {
            setIsFormOpen(false);
            setEditingSupplier(null);
          }}
          onSubmit={handleFormSubmit}
          supplier={editingSupplier}
          canEditStatus={canEdit}
        />
      )}
    </PageContainer>
  );
}
