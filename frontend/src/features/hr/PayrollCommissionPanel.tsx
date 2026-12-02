import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Coins, Landmark } from 'lucide-react';
import { Button } from '@/shared/components/common/Button';
import { appToast } from '@/shared/utils/toast';
import { hrService, type HrActor, type HrScope } from './hrService';

const previousMonth = () => { const date = new Date(); date.setMonth(date.getMonth() - 1); return date.toISOString().slice(0, 7); };

const statusBadgeClass = (status: string) => {
  const normalized = status.toLowerCase();
  if (normalized === 'approved' || normalized === 'included in payroll') return 'bg-emerald-50 text-emerald-700 ring-emerald-200/80';
  if (normalized === 'pending') return 'bg-amber-50 text-amber-700 ring-amber-200/80';
  if (normalized === 'rejected') return 'bg-rose-50 text-rose-700 ring-rose-200/80';
  return 'bg-slate-100 text-slate-600 ring-slate-200/80';
};

export function PayrollCommissionPanel({ scope, actor, branchId, canPrepare, canApprove, money }: { scope: HrScope; actor: HrActor; branchId: string; canPrepare: boolean; canApprove: boolean; money: (amount: number) => string }) {
  const [period, setPeriod] = useState(previousMonth);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [revision, refresh] = useState(0);
  void revision;
  const sources = hrService.commissionCandidates(scope, period, branchId);
  const employees = hrService.employees(scope, branchId).filter(row => row.status === 'active');
  const act = (action: () => void, message: string) => { try { action(); refresh(value => value + 1); appToast.success(message); } catch (error) { appToast.error(error instanceof Error ? error.message : 'Unable to update commission.'); } };

  return (
    <div className="glass-card mt-5 overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f3e8ff] text-[#6d28d9]">
            <Coins className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Sales commissions for payroll</h2>
            <p className="mt-0.5 text-sm text-slate-500">Match collected sales payments to an employee, then approve each amount before preparing payroll.</p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Collection month
          <input
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium normal-case tracking-normal text-slate-800 shadow-xs focus:border-[#7c3aed] focus:outline-none"
            type="month"
            value={period}
            onChange={event => setPeriod(event.target.value)}
          />
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="data-table min-w-full text-left text-sm">
          <thead>
            <tr>
              {['Payment', 'Salesperson', 'Collected', 'Commission 2.5%', 'Employee', 'Status', 'Action'].map(label => (
                <th key={label} scope="col" className="whitespace-nowrap">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sources.map(source => {
              const statusLabel = source.handoff?.payrollId ? 'Included in payroll' : source.handoff?.status ?? 'Unlinked';
              return (
                <tr key={source.paymentId}>
                  <td>
                    <span className="inline-flex rounded-lg bg-[#f3e8ff] px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9]">
                      {source.reference}
                    </span>
                  </td>
                  <td className="font-medium text-slate-800">{source.salespersonName}</td>
                  <td className="tabular-nums text-slate-700">{money(source.collectedAmount)}</td>
                  <td className="font-semibold tabular-nums text-slate-900">{money(source.amount)}</td>
                  <td>
                    {source.handoff ? (
                      <span className="font-medium text-slate-800">
                        {employees.find(row => row.id === source.handoff?.employeeId)?.firstName ?? source.handoff.employeeId}
                      </span>
                    ) : (
                      <select
                        aria-label={`Employee for ${source.reference}`}
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-[#7c3aed] focus:outline-none"
                        value={chosen[source.paymentId] ?? ''}
                        onChange={event => setChosen(current => ({ ...current, [source.paymentId]: event.target.value }))}
                      >
                        <option value="">Choose employee</option>
                        {employees.map(worker => <option key={worker.id} value={worker.id}>{worker.firstName} {worker.lastName}</option>)}
                      </select>
                    )}
                  </td>
                  <td>
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${statusBadgeClass(statusLabel)}`}>
                      {statusLabel}
                    </span>
                  </td>
                  <td className="whitespace-nowrap">
                    {!source.handoff && canPrepare ? (
                      <Button size="sm" disabled={!chosen[source.paymentId]} onClick={() => act(() => { hrService.prepareCommission(scope, actor, source.paymentId, chosen[source.paymentId]); }, 'Commission prepared for review.')}>
                        Prepare
                      </Button>
                    ) : source.handoff?.status === 'pending' && canApprove ? (
                      <div className="flex gap-1.5">
                        <Button size="sm" onClick={() => act(() => { hrService.decideCommission(scope, actor, source.handoff!.id, 'approved'); }, 'Commission approved.')}>Approve</Button>
                        <Button size="sm" variant="secondary" onClick={() => act(() => { hrService.decideCommission(scope, actor, source.handoff!.id, 'rejected'); }, 'Commission rejected.')}>Reject</Button>
                      </div>
                    ) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {sources.length === 0 && (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            No collected sales payments for this branch and month.
          </div>
        )}
      </div>
      <div className="border-t border-slate-100 bg-slate-50/60 px-6 py-2.5 text-xs text-slate-500">
        The salesperson ID comes from Sales; HR chooses the matching employee explicitly. Rejected commissions stay out of payroll.
      </div>
    </div>
  );
}

export function PayrollAccountingPanel({ scope, branchId, money, branchName = (id) => id }: { scope: HrScope; branchId?: string; money: (amount: number) => string; branchName?: (id: string) => string }) {
  const rows = hrService.payrollHandoffs(scope).filter(row => !branchId || row.branchId === branchId);
  return (
    <div className="glass-card mt-5 overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <Landmark className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Accounting handoff</h2>
            <p className="mt-0.5 text-sm text-slate-500">Approved payroll amounts are available for Accounting review. No journal is posted automatically.</p>
          </div>
        </div>
        <Link
          to="/finance/handoffs"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#6d28d9] shadow-xs transition hover:border-[#c4b5fd] hover:bg-[#f5f3ff]"
        >
          Open handoffs
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="overflow-x-auto">
        <table className="data-table min-w-full text-left text-sm">
          <thead>
            <tr>
              {['Period', 'Branch', 'Gross', 'Commission in gross', 'Employee EPF', 'Employer EPF', 'Employer ETF', 'Deductions', 'Loan recovery', 'Net pay', 'Employer cost'].map(label => (
                <th key={label} scope="col" className="whitespace-nowrap">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.id}>
                <td className="whitespace-nowrap">
                  <span className="inline-flex rounded-lg bg-[#f3e8ff] px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9]">
                    {row.period}
                  </span>
                </td>
                <td className="whitespace-nowrap font-medium text-slate-800">{branchName(row.branchId)}</td>
                <td className="whitespace-nowrap tabular-nums text-slate-700">{money(row.gross)}</td>
                <td className="whitespace-nowrap tabular-nums text-slate-700">{money(row.commission)}</td>
                <td className="whitespace-nowrap tabular-nums text-slate-700">{money(row.employeeEpf)}</td>
                <td className="whitespace-nowrap tabular-nums text-slate-700">{money(row.employerEpf)}</td>
                <td className="whitespace-nowrap tabular-nums text-slate-700">{money(row.employerEtf)}</td>
                <td className="whitespace-nowrap tabular-nums text-slate-700">{money(row.deductions)}</td>
                <td className="whitespace-nowrap tabular-nums text-slate-700">{money(row.loanRecovery)}</td>
                <td className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{money(row.net)}</td>
                <td className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{money(row.totalEmployerCost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            No approved payroll batches in this branch.
          </div>
        )}
      </div>
    </div>
  );
}
