import { formatDateTime } from '@/shared/utils/formatters';
import { formatDate as formatErpDate } from '@/shared/utils/formatters';
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from 'react-router-dom';
import { z } from 'zod';

import { Button } from "@/shared/components/common/Button";
import { Modal } from "@/shared/components/common/Modal";
import { StatusBadge } from "@/shared/components/common/StatusBadge";
import { ConfirmDialog } from "@/shared/components/feedback/ConfirmDialog";
import { getErrorMessage } from "@/shared/utils/errors";
import { appToast } from "@/shared/utils/toast";
import { useBranch } from "@/core/branch/branch-context";
import { useTenant } from "@/core/tenant/tenant-context";
import { customerService } from "@/features/customers/services/customerService";
import { CustomerFormModal } from '@/features/customers/components/CustomerFormModal';
import type { CustomerFormValues } from '@/features/customers/schemas/customerSchema';
import { useUserOptions } from '@/features/settings/users/hooks/useUserOptions';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { resolveCrmValueCurrency } from '@/features/crm/valueCurrency';

import type { Lead } from '@/features/crm/leads/types/lead';
import type { LeadActivity } from '@/features/crm/leads/types/lead-activity';

import { LeadActivityFormModal } from "./LeadActivityFormModal";
import { LeadActivityTimeline } from "./LeadActivityTimeline";
import { useLeadActivities } from "../hooks/useLeadActivities";

interface LeadDetailModalProps {
  lead: Lead | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (lead: Lead) => void;
  canEdit?: boolean;
  canConvert?: boolean;
  canManageActivities?: boolean;
  canCreateOpportunity?: boolean;
  onCreateOpportunity?: (lead: Lead) => void;
  onConvert: (
    lead: Lead,
    data: CustomerFormValues,
  ) => Promise<void>;
}

function formatSource(
  source: Lead["source"],
) {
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

function formatDate(value?: string) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return formatErpDate(date);
}



function DetailItem({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 text-xs text-slate-500">
        {label}
      </div>

      <div className="text-sm font-medium text-slate-900">
        {value || "—"}
      </div>
    </div>
  );
}

export function LeadDetailModal({
  lead,
  isOpen,
  onClose,
  onEdit,
  onConvert,
  canEdit = true,
  canConvert = true,
  canManageActivities = true,
  canCreateOpportunity = false,
  onCreateOpportunity,
}: LeadDetailModalProps) {
  const location = useLocation();
  const aiFollowup = useMemo(() => z.object({ aiFollowup: z.object({
    leadId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    date: z.iso.date(),
    summary: z.string().trim().min(1).max(200),
  }) }).safeParse(location.state), [location.state]);
  const aiFollowupValues = useMemo(() => aiFollowup.success && aiFollowup.data.aiFollowup.leadId === lead?.id
    ? { type: 'task' as const, status: 'planned' as const, subject: aiFollowup.data.aiFollowup.summary,
      scheduledAt: `${aiFollowup.data.aiFollowup.date}T09:00` }
    : undefined, [aiFollowup, lead?.id]);
  const { tenantId } = useTenant();
  const { formatWholeMoneyInCurrency } = useTenantCurrency();
  const { branchId } = useBranch();
  const { users } = useUserOptions({ includeInactive: true });
  const getAssignedUserName = (assignedTo?: string) => users.find(user => user.id === assignedTo)?.name || assignedTo || "Unassigned";
  const customerInitialValues = useMemo<Partial<CustomerFormValues>>(() => ({
    name: lead?.company || `${lead?.firstName ?? ''} ${lead?.lastName ?? ''}`.trim(),
    type: lead?.company ? 'company' : 'individual',
    email: lead?.email ?? '',
    phone: lead?.phone ?? '',
    currency: resolveCrmValueCurrency(lead?.estimatedCurrency),
    status: 'active',
    notes: lead?.notes ?? '',
  }), [lead]);
  const [
    isConversionOpen,
    setIsConversionOpen,
  ] = useState(false);

  const [
    isActivityFormOpen,
    setIsActivityFormOpen,
  ] = useState(false);
  useEffect(() => {
    if (isOpen && canManageActivities && aiFollowupValues) setIsActivityFormOpen(true);
  }, [isOpen, canManageActivities, aiFollowupValues]);

  const [
    deletingActivity,
    setDeletingActivity,
  ] = useState<LeadActivity | null>(
    null,
  );

  const {
    activities,
    isLoading,
    isError,
    refetch,
    createActivity,
    updateActivityStatus,
    deleteActivity,
    isUpdating,
    isDeleting,
  } = useLeadActivities(lead?.id);

  if (!lead) {
    return null;
  }

  const convertedCustomer =
    lead.convertedCustomerId && tenantId && branchId
      ? customerService.getCachedCustomerById(
          { tenantId, branchId },
          lead.convertedCustomerId,
        )
      : null;

  const handleClose = () => {
    setIsConversionOpen(false);
    setIsActivityFormOpen(false);
    setDeletingActivity(null);
    onClose();
  };

  const handleEdit = () => {
    onEdit(lead);
  };

  const handleCompleteActivity = async (
    activity: LeadActivity,
  ) => {
    try {
      await updateActivityStatus(
        activity.id,
        "completed",
      );
      appToast.success("Activity marked as completed.");
    } catch (error) {
      appToast.error(getErrorMessage(error, "Unable to update the activity. Please try again."));
    }
  };

  const handleConfirmDeleteActivity =
    async () => {
      if (!deletingActivity) {
        return;
      }

      try {
        await deleteActivity(
          deletingActivity.id,
        );

        setDeletingActivity(null);
        appToast.success("Activity deleted successfully.");
      } catch (error) {
        appToast.error(getErrorMessage(error, "Unable to delete the activity. Please try again."));
      }
    };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        title="Lead Details"
        maxWidth="760px"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              onClick={handleClose}
            >
              Close
            </Button>

            {canConvert && lead.status === "qualified" && (
              <Button
                variant="secondary"
                onClick={() =>
                  setIsConversionOpen(true)
                }
              >
                Convert to Customer
              </Button>
            )}

            {canCreateOpportunity && onCreateOpportunity && (lead.status === "qualified" || lead.status === "converted") && (
              <Button variant="secondary" onClick={() => onCreateOpportunity(lead)}>
                Create Opportunity
              </Button>
            )}

            {canEdit && (
              <Button variant="primary" onClick={handleEdit}>
                Edit Lead
              </Button>
            )}
          </div>
        }
      >
        <div className="grid gap-6">
          {/* Lead Header */}
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-lg font-semibold text-slate-900">
                  {lead.firstName}{" "}
                  {lead.lastName}
                </div>

                <div className="mt-1 text-sm text-slate-600">
                  {lead.company ||
                    "Individual Lead"}
                </div>
              </div>

              <StatusBadge
                status={lead.status}
              />
            </div>
          </div>

          {/* Lead Information */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <DetailItem
              label="Lead Code"
              value={lead.code}
            />

            <DetailItem
              label="Source"
              value={formatSource(
                lead.source,
              )}
            />

            <DetailItem
              label="Email"
              value={lead.email}
            />

            <DetailItem
              label="Phone"
              value={lead.phone}
            />

            <DetailItem
              label="Estimated Value"
              value={formatValue(
                lead.estimatedValue,
                resolveCrmValueCurrency(lead.estimatedCurrency),
                formatWholeMoneyInCurrency,
              )}
            />

            <DetailItem
              label="Next Follow-up"
              value={formatDate(
                lead.nextFollowUpAt,
              )}
            />

            <DetailItem
              label="Assigned User"
              value={getAssignedUserName(
                lead.assignedTo,
              )}
            />
          </div>

          {lead.status === "converted" && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
              <div className="text-sm font-semibold text-emerald-900">
                Lead Converted
              </div>

              <div className="mt-1 text-xs text-emerald-800">
                Customer: {convertedCustomer?.name || "Customer created"}
              </div>

              {lead.convertedAt && (
                <div className="mt-1 text-xs text-emerald-800">
                  Converted:{" "}
                  {formatDateTime(
                    lead.convertedAt,
                  )}
                </div>
              )}
            </div>
          )}

          {lead.status === "lost" && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3">
              <div className="text-sm font-semibold text-rose-900">Lead Lost</div>
              <div className="mt-1 text-xs text-rose-800">
                Reason: {lead.lostReason?.replace(/_/g, " ") || "Not recorded"}
              </div>
              {lead.lostNote && <div className="mt-2 whitespace-pre-wrap text-xs text-rose-800">{lead.lostNote}</div>}
            </div>
          )}

          {/* Notes */}
          <div>
            <div className="mb-2 text-xs font-medium text-slate-500">
              Notes
            </div>

            <div className="min-h-[70px] whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
              {lead.notes ||
                "No notes have been added."}
            </div>
          </div>

          {/* Activities */}
          <div className="border-t border-slate-200 pt-5">
            <LeadActivityTimeline
              activities={activities}
              isLoading={isLoading}
              isError={isError}
              onRetry={() => void refetch()}
              isUpdating={isUpdating}
              canManage={canManageActivities}
              getAssignedUserName={getAssignedUserName}
              onAdd={() =>
                setIsActivityFormOpen(
                  true,
                )
              }
              onComplete={
                handleCompleteActivity
              }
              onDelete={(activity) =>
                setDeletingActivity(
                  activity,
                )
              }
            />
          </div>
        </div>
      </Modal>

      {/* Add Activity */}
      {canManageActivities && <LeadActivityFormModal
        isOpen={isActivityFormOpen}
        initialValues={aiFollowupValues}
        suggestedTime={Boolean(aiFollowupValues)}
        onClose={() =>
          setIsActivityFormOpen(false)
        }
        onSubmit={async (data) => {
          await createActivity(data);
        }}
      />}

      {canConvert && <CustomerFormModal
        isOpen={isConversionOpen}
        onClose={() =>
          setIsConversionOpen(false)
        }
        initialValues={customerInitialValues}
        title="Convert Lead to Customer"
        submitLabel="Convert to Customer"
        successMessage="Lead converted to a customer successfully."
        onSubmit={async (data) => {
          await onConvert(
            lead,
            data,
          );
        }}
      />}

      {/* Delete Activity Confirmation */}
      {canManageActivities && <ConfirmDialog
        isOpen={Boolean(
          deletingActivity,
        )}
        title="Delete Activity"
        message="Are you sure you want to delete this lead activity? This action cannot be undone."
        variant="danger"
        confirmLabel="Delete"
        isLoading={isDeleting}
        onConfirm={
          handleConfirmDeleteActivity
        }
        onCancel={() =>
          setDeletingActivity(null)
        }
      />}
    </>
  );
}
