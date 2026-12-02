import { useSearchRecord } from '@/features/global-search/hooks/useSearchRecord';
import { leadService } from '../services/leadService';
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CircleCheck,
  Download,
  Plus,
  RefreshCw,
  Target,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";

import { Button } from "@/shared/components/common/Button";
import { Modal } from "@/shared/components/common/Modal";
import { StatusBadge } from "@/shared/components/common/StatusBadge";
import { ConfirmDialog } from "@/shared/components/feedback/ConfirmDialog";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { Card } from "@/shared/components/common/Card";
import { FormField } from "@/shared/components/forms/FormField";
import { Select } from "@/shared/components/forms/Select";
import { PageContainer } from "@/shared/components/layout/PageContainer";
import { PageHeader } from "@/shared/components/layout/PageHeader";
import { DataTable } from "@/shared/components/tables/DataTable";
import { FilterPanel } from "@/shared/components/tables/FilterPanel";
import { TableToolbar } from "@/shared/components/tables/TableToolbar";

import type { Column } from "@/shared/components/tables/TableHeader";
import type { Lead, LeadSource, LeadStatus } from '@/features/crm/leads/types/lead';

import { LeadDetailModal } from "../components/LeadDetailModal";
import { LeadFormModal } from "../components/LeadFormModal";
import { useLeads } from "../hooks/useLeads";
import type { LeadFormValues } from "../schemas/leadSchema";
import { controlBase } from "@/shared/components/forms/controlStyles";
import { cn } from "@/shared/utils/cn";
import { getErrorMessage } from "@/shared/utils/errors";
import { downloadCsv, type ExportColumn } from "@/shared/utils/fileExport";
import { appToast } from "@/shared/utils/toast";
import { Can } from "@/core/permissions/components";
import { PERMISSIONS } from "@/core/permissions";
import { usePermissions } from "@/core/permissions/permission-context";
import type { DropdownItem } from "@/shared/components/common/Dropdown";
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { resolveCrmValueCurrency } from '@/features/crm/valueCurrency';

function formatSource(source: Lead["source"]) {
  return source
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) =>
      character.toUpperCase(),
    );
}

function formatValue(
  value: number | undefined,
  currency: string | undefined,
  formatMoney: (amount: number, currencyCode?: string) => string,
) {
  if (value === undefined) {
    return "—";
  }

  return formatMoney(value, currency);
}

const leadExportColumns: ExportColumn<Lead>[] = [
  { header: "Code", value: (lead) => lead.code },
  { header: "First Name", value: (lead) => lead.firstName },
  { header: "Last Name", value: (lead) => lead.lastName },
  { header: "Company", value: (lead) => lead.company },
  { header: "Email", value: (lead) => lead.email },
  { header: "Phone", value: (lead) => lead.phone },
  { header: "Source", value: (lead) => formatSource(lead.source) },
  { header: "Status", value: (lead) => lead.status.replace(/_/g, " ") },
  { header: "Estimated Value", value: (lead) => lead.estimatedValue },
  { header: "Estimated Currency", value: (lead) => resolveCrmValueCurrency(lead.estimatedCurrency) },
  { header: "Next Follow-up", value: (lead) => lead.nextFollowUpAt },
  { header: "Lost Reason", value: (lead) => lead.lostReason?.replace(/_/g, " ") },
  { header: "Lost Note", value: (lead) => lead.lostNote },
  { header: "Notes", value: (lead) => lead.notes },
  { header: "Converted At", value: (lead) => lead.convertedAt },
  { header: "Created At", value: (lead) => lead.createdAt },
  { header: "Updated At", value: (lead) => lead.updatedAt },
];

export function LeadsPage() {
  const searchRecord = useSearchRecord('leads', 'leads.view', leadService.getById);
  const navigate = useNavigate();
  const { hasPermission } = usePermissions();
  const { formatWholeMoneyInCurrency } = useTenantCurrency();
  const canCreate = hasPermission(PERMISSIONS.LEADS.CREATE);
  const canEdit = hasPermission(PERMISSIONS.LEADS.EDIT);
  const canDelete = hasPermission(PERMISSIONS.LEADS.DELETE);
  const canExport = hasPermission(PERMISSIONS.LEADS.EXPORT);
  const canConvert = hasPermission(PERMISSIONS.LEADS.CONVERT);
  const {
    leads,
    total,
    summary,
    isLoading,
    isError,
    error,
    refetch,

    search,
    setSearch,

    status,
    setStatus,

    source,
    setSource,

    page,
    setPage,

    pageSize,
    setPageSize,

    createLead,
    updateLead,
    deleteLead,
    convertLead,
    exportLeads,
    isDeleting,
    isExporting,
  } = useLeads(searchRecord.initialSearch);

  const [
    selectedLead,
    setSelectedLead,
  ] = useState<Lead | null>(null);

  const [
    editingLead,
    setEditingLead,
  ] = useState<Lead | null>(null);

  const [
    isDetailOpen,
    setIsDetailOpen,
  ] = useState(false);

  const [
    isFormOpen,
    setIsFormOpen,
  ] = useState(false);

  const [
    deletingId,
    setDeletingId,
  ] = useState<string | null>(null);

  const [statusModalLead, setStatusModalLead] = useState<Lead | null>(null);
  const [pendingStatus, setPendingStatus] = useState<LeadStatus>('new');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const closedCount =
    (summary?.byStatus.unqualified ?? 0) +
    (summary?.byStatus.lost ?? 0);

  const columns: Column<Lead>[] = [
    {
      key: "code",
      header: "Code",
      width: "120px",
      render: (lead) => (
        <span className="inline-flex rounded-lg bg-purple-50 px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9]">
          {lead.code}
        </span>
      ),
    },
    {
      key: "name",
      header: "Lead",
      sortable: true,
      render: (lead) => (
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#7c3aed] text-xs font-bold text-white shadow-2xs">
            {lead.firstName.charAt(0).toUpperCase()}
          </span>
          <div>
            <div className="font-semibold text-slate-900">
              {lead.firstName}{" "}
              {lead.lastName}
            </div>

            <div className="text-xs text-slate-500">
              {lead.company ||
                lead.email}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "source",
      header: "Source",
      width: "130px",
      render: (lead) => (
        <span className="text-xs text-slate-600">
          {formatSource(lead.source)}
        </span>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      render: (lead) => lead.phone,
    },
    {
      key: "estimatedValue",
      header: "Est. Value",
      render: (lead) =>
        formatValue(
          lead.estimatedValue,
          resolveCrmValueCurrency(lead.estimatedCurrency),
          formatWholeMoneyInCurrency,
        ),
    },
    {
      key: "status",
      header: "Status",
      width: "120px",
      render: (lead) => (
        <StatusBadge
          status={lead.status}
        />
      ),
    },
  ];

  const handleCreateOrUpdate =
    async (
      data: LeadFormValues,
    ) => {
      if (editingLead) {
        await updateLead(
          editingLead.id,
          data,
        );
      } else {
        await createLead(data);
      }
    };

  const handleConfirmDelete =
    async () => {
      if (!deletingId) {
        return;
      }

      try {
        await deleteLead(deletingId);
        setDeletingId(null);
        appToast.success("Lead deleted successfully.");
      } catch (error) {
        appToast.error(getErrorMessage(error, "Unable to delete the lead. Please try again."));
      }
    };

  const handleExport = async () => {
    try {
      const rows = await exportLeads();
      downloadCsv(
        `leads-${new Date().toISOString().slice(0, 10)}.csv`,
        leadExportColumns,
        rows,
      );
      appToast.success(`Exported ${rows.length} lead record(s).`);
    } catch (error) {
      appToast.error(getErrorMessage(error, "Unable to export leads. Please try again."));
    }
  };

  const openCreateModal = () => {
    setEditingLead(null);
    setIsFormOpen(true);
  };

  return (
    <PageContainer>{searchRecord.recordId && searchRecord.unavailable && <ErrorState message="Requested lead is unavailable in this branch." />}
      <PageHeader
        title="Leads"
        description="Capture, qualify, assign and manage prospective customers."
        actions={(canExport || canCreate) ? (
          <>
            <Can permission={PERMISSIONS.LEADS.EXPORT}>
              <Button
                variant="secondary"
                className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white"
                leftIcon={<Download size={16} />}
                isLoading={isExporting}
                onClick={() => void handleExport()}
              >
                Export
              </Button>
            </Can>

            <Can permission={PERMISSIONS.LEADS.CREATE}>
              <Button
                variant="primary"
                className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
                leftIcon={<Plus size={16} />}
                onClick={openCreateModal}
              >
                Add Lead
              </Button>
            </Can>
          </>
        ) : undefined}
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[
          { title: 'Total Leads', value: summary?.total ?? 0, desc: 'All prospective customers', icon: Users, bg: 'bg-[#6d28d9]' },
          { title: 'New', value: summary?.byStatus.new ?? 0, desc: 'Awaiting first contact', icon: UserPlus, bg: 'bg-[#7c3aed]' },
          { title: 'Contacted', value: summary?.byStatus.contacted ?? 0, desc: 'Follow-up in progress', icon: Target, bg: 'bg-[#0284c7]' },
          { title: 'Qualified', value: summary?.byStatus.qualified ?? 0, desc: 'Ready for sales process', icon: UserCheck, bg: 'bg-[#f97316]' },
          { title: 'Converted', value: summary?.byStatus.converted ?? 0, desc: 'Converted into customers', icon: CircleCheck, bg: 'bg-[#00b85c]' },
          { title: 'Closed', value: closedCount, desc: 'Unqualified or lost leads', icon: UserX, bg: 'bg-slate-600' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="glass-card flex items-start gap-4 rounded-2xl p-5">
              <div className={`flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-sm ${item.bg}`}>
                <Icon size={22} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  {item.title}
                </span>
                <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                  {item.value}
                </div>
                <div className="mt-1.5 text-xs font-medium text-slate-600">{item.desc}</div>
              </div>
            </div>
          );
        })}
      </div>

      {isError ? (
        <Card className="p-0">
          <ErrorState
            message={getErrorMessage(error, "Failed to load leads. Please try again.")}
            onRetry={() => void refetch()}
          />
        </Card>
      ) : (
      <DataTable<Lead>
        columns={columns}
        data={leads}
        keyField="id"
        isLoading={isLoading}
        emptyTitle="No leads found"
        emptyMessage="Try adjusting your search or filter settings."
        emptyAction={canCreate ? (
          <Button
            variant="primary"
            size="sm"
            onClick={
              openCreateModal
            }
          >
            Add First Lead
          </Button>
        ) : undefined}
        onRowClick={(lead) => {
          setSelectedLead(lead);
          setIsDetailOpen(true);
        }}
        rowActions={(lead) => {
          const actions: DropdownItem[] = [];

          if (canEdit && lead.status !== 'converted') actions.push({
            key: "change-status",
            label: "Change Status",
            icon: <RefreshCw size={14} />,
            onClick: () => {
              setStatusModalLead(lead);
              setPendingStatus(lead.status);
            },
          });

          if (canEdit) actions.push({
            key: "edit",
            label: "Edit Lead",
            onClick: () => {
              setEditingLead(lead);
              setIsFormOpen(true);
            },
          });

          if (canDelete) actions.push({
            key: "delete",
            label: "Delete Lead",
            danger: true,
            onClick: () =>
              setDeletingId(lead.id),
          });

          return actions;
        }}
        pagination={{
          page,
          pageSize,
          total,
          onPageChange: setPage,
          onPageSizeChange:
            setPageSize,
        }}
        toolbar={
          <TableToolbar
            searchValue={search}
            onSearchChange={
              setSearch
            }
            searchPlaceholder="Search name, company, email, phone or code..."
            filters={
              <FilterPanel
                activeFilterCount={
                  (status !== "all"
                    ? 1
                    : 0) +
                  (source !== "all"
                    ? 1
                    : 0)
                }
                onReset={() => {
                  setStatus("all");
                  setSource("all");
                  setSearch("");
                }}
              >
                <select
                  className={cn(controlBase, "h-8 w-full py-0 text-xs sm:w-auto")}
                  value={status}
                  onChange={(event) =>
                    setStatus(
                      event.target
                        .value as
                        | LeadStatus
                        | "all",
                    )
                  }
                >
                  <option value="all">
                    All Statuses
                  </option>
                  <option value="new">
                    New
                  </option>
                  <option value="contacted">
                    Contacted
                  </option>
                  <option value="qualified">
                    Qualified
                  </option>
                  <option value="unqualified">
                    Unqualified
                  </option>
                  <option value="converted">
                    Converted
                  </option>
                  <option value="lost">
                    Lost
                  </option>
                </select>

                <select
                  className={cn(controlBase, "h-8 w-full py-0 text-xs sm:w-auto")}
                  value={source}
                  onChange={(event) =>
                    setSource(
                      event.target
                        .value as
                        | LeadSource
                        | "all",
                    )
                  }
                >
                  <option value="all">
                    All Sources
                  </option>
                  <option value="website">
                    Website
                  </option>
                  <option value="referral">
                    Referral
                  </option>
                  <option value="social_media">
                    Social Media
                  </option>
                  <option value="email">
                    Email
                  </option>
                  <option value="phone">
                    Phone
                  </option>
                  <option value="event">
                    Event
                  </option>
                  <option value="advertisement">
                    Advertisement
                  </option>
                  <option value="other">
                    Other
                  </option>
                </select>
              </FilterPanel>
            }
          />
        }
      />

      )}

      <LeadDetailModal
        lead={searchRecord.recordId ? searchRecord.record : selectedLead}
        isOpen={searchRecord.recordId ? Boolean(searchRecord.record) : isDetailOpen}
        canEdit={canEdit}
        canConvert={canConvert}
        canManageActivities={hasPermission(PERMISSIONS.CRM.ACTIVITIES_EDIT)}
        canCreateOpportunity={hasPermission(PERMISSIONS.CRM.OPPORTUNITIES_CREATE)}
        onClose={() => {
          setIsDetailOpen(false);
          setSelectedLead(null);
          searchRecord.clearRecord();
        }}
        onEdit={(lead) => {
          setIsDetailOpen(false);
          setSelectedLead(null);
          searchRecord.clearRecord();
          setEditingLead(lead);
          setIsFormOpen(true);
        }}
        onConvert={async (
          lead,
          data,
        ) => {
          const result = await convertLead(
            lead,
            data,
          );

          setSelectedLead(result.lead);
        }}
        onCreateOpportunity={(lead) => {
          const query = new URLSearchParams({
            leadId: lead.id,
            leadName: `${lead.firstName} ${lead.lastName}`,
            opportunityName: `${lead.company || `${lead.firstName} ${lead.lastName}`} Opportunity`,
            expectedValue: String(lead.estimatedValue ?? 0),
            ownerId: lead.assignedTo ?? '',
          });
          navigate(`/crm/opportunities/new?${query.toString()}`);
        }}
      />

      {(canCreate || canEdit) && <LeadFormModal
        lead={editingLead}
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingLead(null);
        }}
        onSubmit={
          handleCreateOrUpdate
        }
      />}

      {canDelete && <ConfirmDialog
        isOpen={Boolean(deletingId)}
        title="Delete Lead"
        message="Are you sure you want to delete this lead? This action cannot be undone."
        variant="danger"
        confirmLabel="Delete"
        isLoading={isDeleting}
        onConfirm={
          handleConfirmDelete
        }
        onCancel={() =>
          setDeletingId(null)
        }
      />}

      <Modal
        isOpen={Boolean(statusModalLead)}
        title={statusModalLead ? `Change Status · ${statusModalLead.firstName} ${statusModalLead.lastName}` : 'Change Status'}
        onClose={() => setStatusModalLead(null)}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setStatusModalLead(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white hover:from-[#7c3aed] hover:to-[#5b21b6]"
              isLoading={isUpdatingStatus}
              onClick={async () => {
                if (!statusModalLead) return;
                setIsUpdatingStatus(true);
                try {
                  await updateLead(statusModalLead.id, {
                    firstName: statusModalLead.firstName,
                    lastName: statusModalLead.lastName,
                    company: statusModalLead.company ?? '',
                    email: statusModalLead.email,
                    phone: statusModalLead.phone,
                    source: statusModalLead.source,
                    status: pendingStatus,
                    assignedTo: statusModalLead.assignedTo ?? '',
                    estimatedCurrency: resolveCrmValueCurrency(statusModalLead.estimatedCurrency),
                    estimatedValue: statusModalLead.estimatedValue,
                    nextFollowUpAt: statusModalLead.nextFollowUpAt ?? '',
                    notes: statusModalLead.notes ?? '',
                    lostReason: pendingStatus === 'lost' ? (statusModalLead.lostReason ?? 'other') : statusModalLead.lostReason,
                    lostNote: statusModalLead.lostNote ?? '',
                  });
                  appToast.success('Lead status updated.');
                  setStatusModalLead(null);
                } catch (err) {
                  appToast.error(getErrorMessage(err, 'Unable to update lead status.'));
                } finally {
                  setIsUpdatingStatus(false);
                }
              }}
            >
              Update Status
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <FormField label="Lead Status">
            <Select
              value={pendingStatus}
              onChange={(event) => setPendingStatus(event.target.value as LeadStatus)}
              options={[
                { value: 'new', label: 'New' },
                { value: 'contacted', label: 'Contacted' },
                { value: 'qualified', label: 'Qualified' },
                { value: 'unqualified', label: 'Unqualified' },
                { value: 'lost', label: 'Lost' },
              ]}
            />
          </FormField>
        </div>
      </Modal>
    </PageContainer>
  );
}
