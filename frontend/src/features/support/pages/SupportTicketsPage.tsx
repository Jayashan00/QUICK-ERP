import { formatDate, formatDateTime } from '@/shared/utils/formatters';
import { ModuleDashboardPage } from "@/features/dashboard/components/ModuleDashboard";
import { useState } from "react";
import { Activity, AlertTriangle, Archive, ArrowUpRight, CheckCircle2, Clock, Download, Inbox, Plus } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { useBranch } from "@/core/branch/branch-context";
import { usePermissions } from "@/core/permissions/permission-context";
import { Button } from "@/shared/components/common/Button";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { PageContainer } from "@/shared/components/layout/PageContainer";
import { PageHeader } from "@/shared/components/layout/PageHeader";
import { DataTable } from "@/shared/components/tables/DataTable";
import { FilterPanel } from "@/shared/components/tables/FilterPanel";
import { TableToolbar } from "@/shared/components/tables/TableToolbar";
import type { Column } from "@/shared/components/tables/TableHeader";
import { Select } from "@/shared/components/forms/Select";
import { TextInput } from "@/shared/components/forms/TextInput";
import { downloadCsv } from "@/shared/utils/fileExport";
import { appToast } from "@/shared/utils/toast";
import {
  SupportPriorityBadge,
  SupportStatusBadge,
} from "../components/SupportBadges";
import { CreateSupportTicketModal } from "../components/CreateSupportTicketModal";
import { supportCategoryLabels } from "../components/supportLabels";
import {
  useSupportActions,
  useSupportDashboard,
  useSupportTickets,
} from "../hooks/useSupportTickets";
import {
  supportCategories,
  supportModules,
  supportPriorities,
  supportStatuses,
} from "../types/support";
import type { SupportTicket, SupportTicketFilters } from "../types/support";

const label = (value: string) =>
  value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());

export function SupportTicketList({
  defaultCreateOpen = false,
}: {
  defaultCreateOpen?: boolean;
}) {
  const navigate = useNavigate();
  const { branches } = useBranch();
  const { hasPermission } = usePermissions();
  const actions = useSupportActions();
  const [isCreateOpen, setIsCreateOpen] = useState(defaultCreateOpen);
  const [filters, setFilters] = useState<SupportTicketFilters>({
    status: "all",
    priority: "all",
    category: "all",
    relatedModule: "all",
    branchId: "all",
    sortField: "updatedAt",
    sortOrder: "desc",
    page: 1,
    pageSize: 10,
  });
  const tickets = useSupportTickets(filters);
  const dashboard = useSupportDashboard();
  const update = <K extends keyof SupportTicketFilters>(
    key: K,
    value: SupportTicketFilters[K],
  ) => setFilters((current) => ({ ...current, [key]: value, page: 1 }));
  const reset = () =>
    setFilters({
      status: "all",
      priority: "all",
      category: "all",
      relatedModule: "all",
      branchId: "all",
      sortField: "updatedAt",
      sortOrder: "desc",
      page: 1,
      pageSize: 10,
    });
  const activeFilters = [
    filters.status !== "all",
    filters.priority !== "all",
    filters.category !== "all",
    filters.relatedModule !== "all",
    filters.branchId !== "all",
    Boolean(filters.createdBy),
    Boolean(filters.dateFrom),
    Boolean(filters.dateTo),
  ].filter(Boolean).length;
  const branchName = (id?: string) =>
    id
      ? (branches.find((branch) => branch.id === id)?.name ?? id)
      : "Company-wide";
  const columns: Column<SupportTicket>[] = [
    {
      key: "ticketNumber",
      header: "Ticket",
      sortable: true,
      render: (row) => (
        <span className="inline-flex whitespace-nowrap rounded-lg bg-[#f3e8ff] px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9]">
          {row.ticketNumber}
        </span>
      ),
    },
    {
      key: "subject",
      header: "Subject",
      render: (row) => (
        <div className="max-w-72 whitespace-normal">
          <p className="font-semibold text-slate-900">{row.subject}</p>
          <p className="text-xs text-slate-500">
            {supportCategoryLabels[row.category]}
          </p>
        </div>
      ),
    },
    {
      key: "priority",
      header: "Priority",
      sortable: true,
      render: (row) => <SupportPriorityBadge priority={row.priority} />,
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      render: (row) => <SupportStatusBadge status={row.status} />,
    },
    {
      key: "escalation",
      header: "Super admin",
      render: (row) => (
        <span
          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.sentToSuperAdminAt ? "bg-[#f3e8ff] text-[#6d28d9]" : "bg-slate-100 text-slate-600"}`}
        >
          {row.sentToSuperAdminAt ? "Sent" : "Not sent"}
        </span>
      ),
    },
    {
      key: "createdBy",
      header: "Created by",
      render: (row) => {
        const name = row.createdBy.name;
        const initial = name.charAt(0).toUpperCase();
        return (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f3e8ff] text-xs font-bold text-[#6d28d9]">
              {initial}
            </span>
            <span className="font-medium text-slate-800">{name}</span>
          </div>
        );
      },
    },
    {
      key: "branchId",
      header: "Branch",
      render: (row) => (
        <span className="whitespace-nowrap font-medium text-slate-700">
          {branchName(row.branchId)}
        </span>
      ),
    },
    {
      key: "createdAt",
      header: "Created",
      sortable: true,
      render: (row) => formatDate(row.createdAt),
    },
    {
      key: "updatedAt",
      header: "Updated",
      sortable: true,
      render: (row) => formatDateTime(row.updatedAt),
    },
  ];
  const exportTickets = async () => {
    try {
      const rows = await actions.exportRows(filters);
      downloadCsv(
        `support-tickets-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          { header: "Ticket", value: (row: SupportTicket) => row.ticketNumber },
          { header: "Subject", value: (row) => row.subject },
          {
            header: "Category",
            value: (row) => supportCategoryLabels[row.category],
          },
          { header: "Priority", value: (row) => row.priority },
          { header: "Status", value: (row) => row.status },
          { header: "Created by", value: (row) => row.createdBy.name },
          { header: "Branch", value: (row) => branchName(row.branchId) },
          { header: "Created", value: (row) => row.createdAt },
          { header: "Updated", value: (row) => row.updatedAt },
        ],
        rows,
      );
      appToast.success("Support tickets exported.");
    } catch (error) {
      appToast.error(
        error instanceof Error ? error.message : "Unable to export tickets.",
      );
    }
  };
  const sort = (field: string) =>
    setFilters((current) => ({
      ...current,
      sortField: field as SupportTicketFilters["sortField"],
      sortOrder:
        current.sortField === field && current.sortOrder === "asc"
          ? "desc"
          : "asc",
    }));

  return (
    <PageContainer>
      <PageHeader
        title="Support Tickets"
        description="Create and track company support requests. Tenant administrators can send unresolved tickets to super admin."
        actions={
          <>
            {hasPermission("support.export") && (
              <Button
                variant="secondary"
                className="rounded-xl border-slate-200 bg-white font-semibold text-slate-700 shadow-xs hover:border-[#c4b5fd] hover:text-[#6d28d9]"
                leftIcon={<Download size={16} />}
                isLoading={actions.isExporting}
                onClick={() => void exportTickets()}
              >
                Export
              </Button>
            )}
            <Button
              className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<Plus size={16} />}
              onClick={() => setIsCreateOpen(true)}
            >
              Create Ticket
            </Button>
          </>
        }
      />
      {dashboard.isError ? (
        <ErrorState
          title="Support dashboard unavailable"
          message="Try again."
          onRetry={() => void dashboard.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
                <Inbox className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">New</p>
                <p className="mt-0.5 text-2xl font-bold text-slate-900">{dashboard.data?.new ?? 0}</p>
              </div>
            </div>
            <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">In Progress</p>
                <p className="mt-0.5 text-2xl font-bold text-slate-900">{dashboard.data?.inProgress ?? 0}</p>
              </div>
            </div>
            <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Resolved</p>
                <p className="mt-0.5 text-2xl font-bold text-slate-900">{dashboard.data?.resolved ?? 0}</p>
              </div>
            </div>
            <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-500 text-white shadow-sm">
                <Archive className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Closed</p>
                <p className="mt-0.5 text-2xl font-bold text-slate-900">{dashboard.data?.closed ?? 0}</p>
              </div>
            </div>
            <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white shadow-sm">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">High Priority</p>
                <p className="mt-0.5 text-2xl font-bold text-slate-900">{dashboard.data?.highPriority ?? 0}</p>
              </div>
            </div>
          </div>

          <div className="glass-card mt-5 rounded-2xl p-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#f3e8ff] text-[#6d28d9]">
                <Activity className="h-4 w-4" />
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Recent ticket activity
              </h2>
            </div>
            <div className="mt-3.5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {dashboard.data?.recentActivity.length ? (
                dashboard.data.recentActivity.map((activity) => (
                  <button
                    key={`${activity.ticketId}-${activity.at}-${activity.action}`}
                    type="button"
                    onClick={() =>
                      navigate(`/support/tickets/${activity.ticketId}`)
                    }
                    className="group rounded-xl border border-slate-200/80 bg-white/75 p-3.5 text-left transition hover:border-[#c4b5fd] hover:bg-[#faf5ff]/70"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex rounded-lg bg-[#f3e8ff] px-2 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]">
                        {activity.ticketNumber}
                      </span>
                      <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-[#6d28d9]" />
                    </div>
                    <p className="mt-2 truncate text-sm font-semibold text-slate-900">
                      {activity.subject}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {activity.action} · {formatDateTime(activity.at)}
                    </p>
                  </button>
                ))
              ) : (
                <p className="text-sm text-slate-500">No recent activity.</p>
              )}
            </div>
          </div>
        </>
      )}
      <div className="mt-5">
        {tickets.isError ? (
          <ErrorState
            title="Unable to load support tickets"
            message="Try again or check your permissions."
            onRetry={() => void tickets.refetch()}
          />
        ) : (
          <DataTable
            columns={columns}
            data={tickets.data?.data ?? []}
            keyField="id"
            isLoading={tickets.isLoading}
            onRowClick={(ticket) => navigate(`/support/tickets/${ticket.id}`)}
            sortField={filters.sortField}
            sortOrder={filters.sortOrder}
            onSort={sort}
            emptyTitle={
              activeFilters
                ? "No tickets match these filters"
                : "No support tickets"
            }
            emptyMessage={
              activeFilters
                ? "Reset or change the filters."
                : "Create a ticket when you need help from Quick ERP support."
            }
            pagination={
              tickets.data
                ? {
                    page: filters.page ?? 1,
                    pageSize: filters.pageSize ?? 10,
                    total: tickets.data.total,
                    onPageChange: (page) =>
                      setFilters((current) => ({ ...current, page })),
                    onPageSizeChange: (pageSize) =>
                      setFilters((current) => ({
                        ...current,
                        page: 1,
                        pageSize,
                      })),
                  }
                : undefined
            }
            toolbar={
              <TableToolbar
                searchValue={filters.search ?? ""}
                onSearchChange={(value) => update("search", value)}
                searchPlaceholder="Search ticket, subject or reference..."
                filters={
                  <FilterPanel
                    activeFilterCount={activeFilters}
                    onReset={reset}
                  >
                    <Select
                      className="w-40"
                      value={filters.status}
                      onChange={(event) =>
                        update(
                          "status",
                          event.target.value as SupportTicketFilters["status"],
                        )
                      }
                      options={[
                        { value: "all", label: "All statuses" },
                        ...supportStatuses.map((value) => ({
                          value,
                          label: label(value),
                        })),
                      ]}
                    />
                    <Select
                      className="w-36"
                      value={filters.priority}
                      onChange={(event) =>
                        update(
                          "priority",
                          event.target
                            .value as SupportTicketFilters["priority"],
                        )
                      }
                      options={[
                        { value: "all", label: "All priorities" },
                        ...supportPriorities.map((value) => ({
                          value,
                          label: label(value),
                        })),
                      ]}
                    />
                    <Select
                      className="w-44"
                      value={filters.category}
                      onChange={(event) =>
                        update(
                          "category",
                          event.target
                            .value as SupportTicketFilters["category"],
                        )
                      }
                      options={[
                        { value: "all", label: "All categories" },
                        ...supportCategories.map((value) => ({
                          value,
                          label: supportCategoryLabels[value],
                        })),
                      ]}
                    />
                    <Select
                      className="w-40"
                      value={filters.relatedModule}
                      onChange={(event) =>
                        update(
                          "relatedModule",
                          event.target
                            .value as SupportTicketFilters["relatedModule"],
                        )
                      }
                      options={[
                        { value: "all", label: "All modules" },
                        ...supportModules.map((value) => ({
                          value,
                          label: label(value),
                        })),
                      ]}
                    />
                    <Select
                      className="w-44"
                      value={filters.branchId}
                      onChange={(event) =>
                        update("branchId", event.target.value)
                      }
                      options={[
                        { value: "all", label: "All permitted branches" },
                        ...branches.map((branch) => ({
                          value: branch.id,
                          label: branch.name,
                        })),
                      ]}
                    />
                    <TextInput
                      className="w-40"
                      aria-label="Created by"
                      placeholder="Created by"
                      value={filters.createdBy ?? ""}
                      onChange={(event) =>
                        update("createdBy", event.target.value)
                      }
                    />
                    <TextInput
                      className="w-40"
                      aria-label="Created from"
                      type="date"
                      value={filters.dateFrom ?? ""}
                      onChange={(event) =>
                        update("dateFrom", event.target.value)
                      }
                    />
                    <TextInput
                      className="w-40"
                      aria-label="Created to"
                      type="date"
                      value={filters.dateTo ?? ""}
                      onChange={(event) => update("dateTo", event.target.value)}
                    />
                  </FilterPanel>
                }
              />
            }
          />
        )}
      </div>
      <CreateSupportTicketModal
        isOpen={isCreateOpen}
        onClose={() => {
          setIsCreateOpen(false);
          if (defaultCreateOpen) navigate("/support/tickets");
        }}
      />
    </PageContainer>
  );
}

export function SupportTicketsPage() {
  const { pathname } = useLocation();
  return pathname === "/support" ? (
    <ModuleDashboardPage module="support" />
  ) : (
    <SupportTicketList />
  );
}
