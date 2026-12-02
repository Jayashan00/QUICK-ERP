import { formatDate, formatDateTime } from '@/shared/utils/formatters';
import { Calendar, User, Building, Clock, TrendingUp } from 'lucide-react';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import type { Opportunity } from '@/features/crm/opportunities/types/opportunity';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { resolveCrmValueCurrency } from '@/features/crm/valueCurrency';

interface OpportunityDetailViewProps {
  opportunity: Opportunity;
}

export function OpportunityDetailView({ opportunity }: OpportunityDetailViewProps) {
  const { formatWholeMoneyInCurrency } = useTenantCurrency();
  const expectedCurrency = resolveCrmValueCurrency(opportunity.expectedCurrency);
  const weightedValue = Math.round((opportunity.expectedValue * opportunity.probability) / 100);

  return (
    <div className="space-y-5">
      {/* Top Profile Header Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4">
        <div className="flex items-center gap-3.5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[#7c3aed] text-base font-bold text-white shadow-sm">
            {opportunity.name.charAt(0).toUpperCase()}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">{opportunity.name}</h2>
              <span className="rounded-lg bg-purple-100 px-2 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]">
                {opportunity.code}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-600">
              <Building size={14} className="text-slate-400" />
              <span>{opportunity.customerName}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge status={opportunity.stage} />
          <StatusBadge status={opportunity.status} />
        </div>
      </div>

      {/* Main 2-Column Content */}
      <div className="grid gap-5 md:grid-cols-12">
        {/* Left: Core Details & Notes */}
        <div className="space-y-4 md:col-span-7">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">Expected Value</div>
              <div className="mt-0.5 text-base font-bold text-slate-900">
                {formatWholeMoneyInCurrency(opportunity.expectedValue, expectedCurrency)}
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                Weighted: {formatWholeMoneyInCurrency(weightedValue, expectedCurrency)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">Win Probability</div>
              <div className="mt-1.5 flex items-center gap-2.5">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#00b85c] transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, opportunity.probability))}%` }}
                  />
                </div>
                <span className="text-sm font-bold text-slate-900">{opportunity.probability}%</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">Sales Owner</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <User size={14} className="shrink-0 text-slate-400" />
                <span className="truncate">{opportunity.salesOwnerName || 'Unassigned'}</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">Expected Close</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Calendar size={14} className="shrink-0 text-slate-400" />
                <span>
                  {opportunity.expectedCloseDate ? formatDate(opportunity.expectedCloseDate) : 'Not set'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">Lead Source</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <TrendingUp size={14} className="shrink-0 text-slate-400" />
                <span className="truncate">{opportunity.leadName || 'Direct'}</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/70 bg-white/90 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">Last Activity</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Clock size={14} className="shrink-0 text-slate-400" />
                <span className="truncate">
                  {opportunity.lastActivityAt ? formatDateTime(opportunity.lastActivityAt) : 'No recent activity'}
                </span>
              </div>
            </div>
          </div>

          {opportunity.status === 'lost' && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-rose-700">Lost Reason</div>
              <p className="mt-1 text-sm font-semibold capitalize text-rose-900">
                {opportunity.lostReason?.replace(/_/g, ' ') || 'Not recorded'}
              </p>
              {opportunity.lostNote && (
                <p className="mt-1.5 whitespace-pre-line text-xs text-rose-800">{opportunity.lostNote}</p>
              )}
            </div>
          )}

          {(opportunity.description || opportunity.notes) && (
            <div className="space-y-3">
              {opportunity.description && (
                <div>
                  <div className="mb-1 text-xs font-semibold text-slate-600">Description</div>
                  <div className="whitespace-pre-line rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-700">
                    {opportunity.description}
                  </div>
                </div>
              )}
              {opportunity.notes && (
                <div>
                  <div className="mb-1 text-xs font-semibold text-slate-600">Internal Notes</div>
                  <div className="whitespace-pre-line rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-700">
                    {opportunity.notes}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Activity & History */}
        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 md:col-span-5">
          <h3 className="mb-4 text-sm font-semibold text-slate-900">Activity &amp; History</h3>
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200/80 bg-white/95 p-3.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">Current Stage</span>
                <StatusBadge status={opportunity.stage} />
              </div>
              <p className="mt-1.5 text-xs text-slate-600">
                Active pipeline stage for this opportunity.
              </p>
              <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-500">
                Updated {formatDateTime(opportunity.updatedAt)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white/95 p-3.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">Opportunity Created</span>
                <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Created
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-600">
                Initialized as <span className="font-mono font-semibold text-slate-800">{opportunity.code}</span>
              </p>
              <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-500">
                {formatDateTime(opportunity.createdAt)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
