import {
  CalendarClock,
  Check,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Trash2,
  Users,
} from "lucide-react";

import { Button } from "@/shared/components/common/Button";
import { formatDate as formatErpDate, formatDateTime } from '@/shared/utils/formatters';
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { Skeleton } from "@/shared/components/feedback/Skeleton";

import type { LeadActivity } from '@/features/crm/leads/types/lead-activity';

interface LeadActivityTimelineProps {
  activities: LeadActivity[];
  isLoading: boolean;
  isError?: boolean;
  onRetry?: () => void;
  isUpdating?: boolean;
  canManage?: boolean;
  getAssignedUserName?: (userId: string) => string;
  onAdd: () => void;
  onComplete: (
    activity: LeadActivity,
  ) => void;
  onDelete: (
    activity: LeadActivity,
  ) => void;
}

function getActivityIcon(
  type: LeadActivity["type"],
) {
  switch (type) {
    case "call":
      return <Phone size={16} />;

    case "email":
      return <Mail size={16} />;

    case "meeting":
      return <Users size={16} />;

    case "task":
      return (
        <CalendarClock size={16} />
      );

    case "note":
      return (
        <MessageSquare size={16} />
      );
  }
}

function formatType(
  type: LeadActivity["type"],
) {
  return (
    type.charAt(0).toUpperCase() +
    type.slice(1)
  );
}

function formatDate(
  value?: string,
) {
  if (!value) {
    return "No date scheduled";
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatErpDate(value) : formatDateTime(value);
}

export function LeadActivityTimeline({
  activities,
  isLoading,
  isError = false,
  onRetry,
  isUpdating = false,
  canManage = true,
  getAssignedUserName,
  onAdd,
  onComplete,
  onDelete,
}: LeadActivityTimelineProps) {
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-slate-900">
            Activities & Follow-ups
          </div>

          <div className="mt-0.5 text-xs text-slate-500">
            Calls, emails, meetings,
            tasks and notes
          </div>
        </div>

        {canManage && (
          <Button variant="secondary" size="sm" leftIcon={<Plus size={14} />} onClick={onAdd}>
            Add Activity
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="grid gap-3" aria-label="Loading activities" role="status">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="rounded-lg border border-slate-200 p-4">
              <Skeleton height={18} />
              <div className="mt-3 max-w-xs">
                <Skeleton height={14} />
              </div>
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState
          title="Unable to load activities"
          message="Lead activities could not be loaded. Please try again."
          onRetry={onRetry}
        />
      ) : activities.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          No activities have been
          recorded for this lead.
        </div>
      ) : (
        <div className="space-y-3">
          {activities.map((activity) => {
            const isCompleted = activity.status === 'completed';
            return (
              <div
                key={activity.id}
                className="rounded-xl border border-slate-200/80 bg-white/95 p-3.5 shadow-2xs transition-colors hover:border-purple-200"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${
                        isCompleted
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-purple-100 text-[#6d28d9]'
                      }`}
                    >
                      {getActivityIcon(activity.type)}
                    </span>
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {activity.subject}
                    </span>
                  </div>

                  {canManage && (
                    <div className="flex shrink-0 items-center gap-1">
                      {activity.status === 'planned' && (
                        <button
                          type="button"
                          title="Mark activity completed"
                          aria-label="Mark activity completed"
                          disabled={isUpdating}
                          onClick={() => onComplete(activity)}
                          className="flex size-7 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-emerald-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-40"
                        >
                          <Check size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        title="Delete activity"
                        aria-label="Delete activity"
                        onClick={() => onDelete(activity)}
                        className="flex size-7 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-[#6d28d9]">
                    {formatType(activity.type)}
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                      isCompleted
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {activity.status}
                  </span>
                  {activity.origin === 'system' && (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      System
                    </span>
                  )}
                </div>

                {activity.description && (
                  <p className="mt-2 text-xs leading-relaxed text-slate-700">
                    {activity.description}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-600">
                  <span>
                    {activity.assignedTo && getAssignedUserName
                      ? `Assigned to ${getAssignedUserName(activity.assignedTo)}`
                      : 'Unassigned'}
                  </span>
                  <span>
                    {formatDate(activity.scheduledAt ?? activity.completedAt)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
