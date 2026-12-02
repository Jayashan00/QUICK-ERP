import { formatDateTime } from '@/shared/utils/formatters';
import { ModuleDashboardPage } from '@/features/dashboard/components/ModuleDashboard';
import { useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, CheckCircle2, History, Landmark, Layers, Pencil, Plus, RotateCcw, Send, Trash2, Upload, XCircle } from 'lucide-react';
import { PostingDefaultsPanel } from './PostingDefaultsPanel';
import { PayrollAccountingPanel } from '@/features/hr/PayrollCommissionPanel';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '@/core/auth/auth-context';
import { useBranch } from '@/core/branch/branch-context';
import { useTenant } from '@/core/tenant/tenant-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { TENANT_PERMISSIONS as PERMISSIONS } from '@/core/permissions';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { TaxPreparationPanel } from './TaxPreparationPanel';
import { Button } from '@/shared/components/common/Button';
import { Card } from '@/shared/components/common/Card';
import { Modal } from '@/shared/components/common/Modal';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Select } from '@/shared/components/forms/Select';
import { DatePicker } from '@/shared/components/forms/DatePicker';
import { TextInput } from '@/shared/components/forms/TextInput';
import { downloadCsv } from '@/shared/utils/fileExport';
import { appToast } from '@/shared/utils/toast';
import { documentService } from '@/features/documents/documentService';
import { accountingService, type Account, type AccountingScope, type Actor, type AuditEvent, type Filters, type Journal, type JournalStatus, type OpeningBalance } from './accountingService';
import { AccountForm, ExpenseForm, JournalForm, OpeningForm, ReferenceForm, SettlementForm } from './AccountingForms';
import { FxRevaluationPanel } from './FxRevaluationPanel';
import { InvoiceApprovalPanel } from './InvoiceApprovalPanel';
import { CreditNoteApprovalPanel } from './CreditNoteApprovalPanel';

const descriptions: Record<string, string> = {
  'invoice-approvals': 'Review, return, approve and post sales invoices before they enter Accounts Receivable.',
  dashboard: 'Branch-aware balances, overdue invoices and pending approvals.', accounts: 'Company chart of accounts and account status.', opening: 'Opening balances with account, party, date and audit history.', journals: 'Draft, approve and post balanced manual entries.', import: 'Preview and validate CSV journal rows before import.', ledger: 'Posted journal and opening balance activity by account.', trial: 'Debit and credit balances from the general ledger.', receivables: 'Customer invoice balances and ageing.', statements: 'Customer invoice and receipt history.', payables: 'Supplier invoice balances and ageing.', matching: 'Compare purchase orders, goods receipts and supplier invoices.', settlements: 'Customer receipts and supplier payments.', expenses: 'Expense entry and approval.', petty: 'Petty cash movement and running balance.', bank: 'Match bank statement lines with ERP settlements.', pnl: 'Revenue and expenses from posted ledger entries.', balance: 'Assets, liabilities and equity from posted ledger entries.', cashflow: 'Posted cash and bank activity with provisional categories.', tax: 'VAT return and WHT preparation from company tax settings.', budgets: 'Budget plans and actual expense comparison.', 'cost-centers': 'Cost centers for finance classification.', 'fixed-assets': 'Asset register and acquisition values.', 'credit-memos': 'Review, approve, post and refund customer credit notes created by customer returns.', recurring: 'Recurring entry schedules; no automatic posting.', fx: 'Currency revaluation preparation; no automatic posting.', documents: 'Accounting attachment metadata and source documents.', audit: 'Entry, approval, settlement and reconciliation history.', handoffs: 'Pending Sales, Purchasing, POS, Inventory and Payroll mappings.', 'posting-defaults': 'Prepare company account mappings for operational sources.' };
const titles: Record<string, string> = { dashboard: 'Accounting dashboard', 'invoice-approvals': 'Sales invoice approvals', accounts: 'Chart of accounts', opening: 'Opening balances', journals: 'Journal entries', import: 'Journal import', ledger: 'General ledger', trial: 'Trial balance', receivables: 'Accounts receivable', statements: 'Customer statements', payables: 'Accounts payable', matching: 'GRN matching', settlements: 'Payments and receipts', expenses: 'Expenses', petty: 'Petty cash', bank: 'Bank reconciliation', pnl: 'Profit & loss', balance: 'Balance sheet', cashflow: 'Cash flow', tax: 'VAT, WHT & tax', budgets: 'Budgets', 'cost-centers': 'Cost centers', 'fixed-assets': 'Fixed assets', 'credit-memos': 'Customer credit notes', recurring: 'Recurring accounting', fx: 'FX revaluation', documents: 'Accounting documents', audit: 'Audit logs', handoffs: 'Integration handoffs', 'posting-defaults': 'Posting defaults' };
type Cell = ReactNode;
type Row = { key: string; cells: Cell[] };
function Table({ headers, rows, empty = 'No records for these filters.' }: { headers: string[]; rows: Row[]; empty?: string }) { const [searchParams, setSearchParams] = useSearchParams(); const recordId = searchParams.get('record'); const visibleRows = recordId ? rows.filter(row => row.key === recordId) : rows;
  return <div className="glass-card overflow-hidden rounded-2xl"><div className="overflow-x-auto">{recordId && <Button variant="ghost" size="sm" onClick={() => { const next = new URLSearchParams(searchParams); next.delete('record'); setSearchParams(next); }}>Show all records</Button>}<table className="data-table"><thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead><tbody>{visibleRows.map((row) => <tr key={row.key}>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table>{visibleRows.length === 0 && <p className="p-8 text-center text-sm text-slate-500">{empty}</p>}</div></div>;
}
function Badge({ children }: { children: ReactNode }) { return <span className="inline-flex rounded-full bg-purple-50 px-2.5 py-0.5 text-xs font-semibold capitalize text-[#6d28d9]">{children}</span>; }
function Metric({ label, value }: { label: string; value: string }) { return <Card className="glass-card rounded-2xl p-5"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value}</p></Card>; }

function AccountingPageWorkspace({ section }: { section: string }) {
  const [searchParams] = useSearchParams();
  const { tenantId } = useTenant();
  const { branchId, branches } = useBranch();
  const { user } = useAuth();
  const { hasPermission, permissions } = usePermissions();
  const { currencyCode, convertFromBaseAmount, convertToBaseAmount, formatMoney, formatMoneyInCurrency } = useTenantCurrency();
  const client = useQueryClient();
  const [branchFilter, setBranchFilter] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [accountSearch, setAccountSearch] = useState('');
  const [accountTypeFilter, setAccountTypeFilter] = useState('');
  const [accountStatusFilter, setAccountStatusFilter] = useState('');
  useEffect(() => { if (searchParams.get('record')) { setBranchFilter(''); setFrom(''); setTo(''); } }, [searchParams]);
  const [modal, setModal] = useState<string | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | undefined>();
  const [editingJournal, setEditingJournal] = useState<Journal | undefined>();
  const [editingOpening, setEditingOpening] = useState<OpeningBalance | undefined>();
  const [selectedHandoff, setSelectedHandoff] = useState<ReturnType<typeof accountingService.handoffs>[number] | null>(null);
  const [settlementDocumentId, setSettlementDocumentId] = useState('');
  const [correctionInvoiceId, setCorrectionInvoiceId] = useState('');
  const [correctionAccountId, setCorrectionAccountId] = useState('');
  const [confirm, setConfirm] = useState<{ title: string; message: string; action: () => Promise<unknown> | unknown; confirmLabel?: string; variant?: 'danger' | 'warning' | 'primary'; successMessage?: string } | null>(null);
  const scope: AccountingScope = { tenantId: tenantId ?? '', branchId: branchId ?? '', permittedBranchIds: branches.map((branch) => branch.id) };
  const actor: Actor = { id: user?.id ?? 'unknown', name: user?.name ?? 'Unknown user' };
  const filters: Filters = { branchId: branchFilter || undefined, from: from || undefined, to: to || undefined };
  const query = useQuery({ queryKey: ['accounting', section, tenantId, branchId, scope.permittedBranchIds, branchFilter, from, to], queryFn: async () => { await new Promise((resolve) => setTimeout(resolve, 120)); return true; }, enabled: Boolean(tenantId && branchId) });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['accounting'] }),
      client.invalidateQueries({ queryKey: ['sales'] }),
    ]);
  };
  const run = async (action: () => Promise<unknown> | unknown, success = 'Saved.') => { try { await action(); await refresh(); setModal(null); setConfirm(null); appToast.success(success); } catch (error) { appToast.error(error instanceof Error ? error.message : 'Unable to complete the action.'); } };
  const systemCurrency = currencyCode ?? 'LKR';
  const money = (amount: number, code?: string) => formatMoney(amount, code);
  const systemMoney = (amount: number) => formatMoneyInCurrency(amount, systemCurrency);
  const toSystemAmount = (amount: number) => convertToBaseAmount(amount) ?? amount;
  const toDocumentAmount = (amount: number) => Math.round((convertFromBaseAmount(amount) ?? amount) * 100) / 100;
  const accounts = accountingService.accounts(scope.tenantId);
  const accountBalances = useMemo(() => {
    const map: Record<string, number> = {};
    for (const account of accounts) {
      map[account.id] = accountingService.availableBalance(scope, account.id);
    }
    return map;
  }, [accounts, scope]);
  const accountName = (id: string) => accounts.find((row) => row.id === id)?.name ?? id;
  const can = (permission: string) => hasPermission(permission);
  const exportRows = (name: string, headers: string[], rows: (string | number)[][]) => downloadCsv(`${name}.csv`, headers.map((header, index) => ({ header, value: (row: (string | number)[]) => row[index] })), rows);
  const exportButton = (name: string, headers: string[], rows: (string | number)[][]) => can(PERMISSIONS.FINANCE.REPORTS_EXPORT) ? <Button variant="secondary" onClick={() => exportRows(name, headers, rows)}>Export CSV</Button> : null;
  const journalAction = (journal: Journal, status: JournalStatus) => setConfirm({ title: `${status.replace('_', ' ')} journal`, message: `Change ${journal.reference} from ${journal.status} to ${status}?`, action: () => accountingService.changeJournalStatus(scope, actor, journal.id, status, status === 'reversed' ? 'Reversal requested for review' : '') });
  let content: ReactNode;

  if (section === 'invoice-approvals') {
    content = <InvoiceApprovalPanel branchId={filters.branchId} from={filters.from} to={filters.to} money={money} />;
  } else if (section === 'credit-memos') {
    content = <CreditNoteApprovalPanel branchId={filters.branchId} from={filters.from} to={filters.to} money={money} />;
  } else if (section === 'accounts') {
    const filteredAccounts = accounts.filter((row) => {
      if (accountSearch.trim()) {
        const q = accountSearch.trim().toLowerCase();
        if (!row.code.toLowerCase().includes(q) && !row.name.toLowerCase().includes(q)) return false;
      }
      if (accountTypeFilter && row.type !== accountTypeFilter) return false;
      if (accountStatusFilter === 'active' && !row.active) return false;
      if (accountStatusFilter === 'inactive' && row.active) return false;
      return true;
    });
    const activeAccountsCount = accounts.filter((r) => r.active).length;
    const cashBankCount = accounts.filter((r) => Boolean(r.cashKind)).length;
    content = (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
              <Layers size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Total Accounts</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{accounts.length}</p>
              <p className="mt-1 text-xs text-slate-500">In company chart</p>
            </div>
          </div>
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
              <CheckCircle2 size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Active Accounts</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{activeAccountsCount}</p>
              <p className="mt-1 text-xs text-slate-500">Available for posting</p>
            </div>
          </div>
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
              <Landmark size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Cash / Bank</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{cashBankCount}</p>
              <p className="mt-1 text-xs text-slate-500">Treasury &amp; settlement accounts</p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-slate-500">Showing {filteredAccounts.length} of {accounts.length} accounts</p>
          {can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_CREATE) && (
            <Button
              variant="primary"
              className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<Plus size={16} />}
              onClick={() => { setEditingAccount(undefined); setModal('account'); }}
            >
              Add account
            </Button>
          )}
        </div>
        <Table
          headers={['Code', 'Name', 'Type', 'Cash / bank', 'Parent', 'Cash flow', 'Status', 'Actions']}
          rows={filteredAccounts.map((row) => ({
            key: row.id,
            cells: [
              <span className="inline-flex rounded-lg bg-purple-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]">{row.code}</span>,
              <div className="flex items-center gap-2.5"><span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#7c3aed] text-[11px] font-bold text-white">{row.name.charAt(0).toUpperCase()}</span><span className="font-semibold text-slate-900">{row.name}</span></div>,
              <span className="capitalize text-slate-700">{row.type}</span>,
              row.cashKind ?? '—',
              row.parentId ? accountName(row.parentId) : '—',
              <span className="capitalize text-slate-600">{row.cashFlowCategory ?? 'Unclassified'}</span>,
              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{row.active ? 'Active' : 'Inactive'}</span>,
              can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_EDIT) ? (
                <button
                  type="button"
                  title="Edit account"
                  aria-label={`Edit ${row.name}`}
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-purple-200 hover:bg-purple-50 hover:text-[#6d28d9]"
                  onClick={() => { setEditingAccount(row); setModal('account'); }}
                >
                  <Pencil size={14} />
                </button>
              ) : '—',
            ],
          }))}
        />
      </div>
    );
  } else if (section === 'opening') {
    const rows = accountingService.openingBalances(scope, filters);
    content = <><div className="mb-4 flex justify-end">{can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_CREATE) && <Button leftIcon={<Plus size={16} />} onClick={() => { setEditingOpening(undefined); setModal('opening'); }}>Add opening balance</Button>}</div><Table headers={['Date', 'Reference', 'Account', 'Party', 'Debit', 'Credit', 'History', 'Actions']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, row.reference, accountName(row.accountId), row.partyId || '—', row.side === 'debit' ? money(row.amount) : '—', row.side === 'credit' ? money(row.amount) : '—', `${row.history.length} event(s)`, <div className="flex items-center gap-2"><Button size="sm" variant="secondary" className="border-slate-300 text-slate-700 hover:bg-slate-50 shadow-sm" leftIcon={<History size={13} className="text-slate-500" />} onClick={() => { setEditingOpening(row); setModal('history'); }}>History</Button>{can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_EDIT) && <Button size="sm" variant="secondary" className="border-blue-200 text-blue-700 hover:bg-blue-50 hover:border-blue-300 shadow-sm" leftIcon={<Pencil size={13} className="text-blue-600" />} onClick={() => { setEditingOpening(row); setModal('opening'); }}>Edit</Button>}{(can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_DELETE) || can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_EDIT)) && <Button size="sm" variant="secondary" className="border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 hover:text-red-700 shadow-sm" leftIcon={<Trash2 size={13} className="text-red-500" />} onClick={() => setConfirm({ title: 'Delete opening balance', message: `Are you sure you want to delete opening balance "${row.reference}"? This action cannot be undone.`, confirmLabel: 'Delete', variant: 'danger', action: () => accountingService.deleteOpeningBalance(scope, actor, row.id), successMessage: 'Opening balance deleted.' })}>Delete</Button>}</div>] }))} /></>;
  } else if (section === 'journals') {
    const rows = accountingService.journals(scope, filters);
    const postedCount = rows.filter((r) => r.status === 'posted').length;
    const pendingCount = rows.filter((r) => ['draft', 'pending_approval', 'approved'].includes(r.status)).length;
    content = (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
              <Layers size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Total Journals</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{rows.length}</p>
              <p className="mt-1 text-xs text-slate-500">Matching current filters</p>
            </div>
          </div>
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
              <CheckCircle2 size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Posted</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{postedCount}</p>
              <p className="mt-1 text-xs text-slate-500">Committed to general ledger</p>
            </div>
          </div>
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
              <History size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Draft / In Workflow</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{pendingCount}</p>
              <p className="mt-1 text-xs text-slate-500">Awaiting approval or posting</p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Link to="/finance/import">
            <Button
              variant="secondary"
              className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white"
              leftIcon={<Upload size={15} />}
            >
              Import journals
            </Button>
          </Link>
          {can(PERMISSIONS.FINANCE.JOURNALS_CREATE) && (
            <Button
              variant="primary"
              className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<Plus size={16} />}
              onClick={() => { setEditingJournal(undefined); setModal('journal'); }}
            >
              New journal
            </Button>
          )}
        </div>
        <Table
          headers={['Date', 'Reference', 'Notes', 'Debit', 'Credit', 'Status', 'History', 'Actions']}
          rows={rows.map((row) => {
            const debit = row.lines.reduce((sum, line) => sum + line.debit, 0);
            const credit = row.lines.reduce((sum, line) => sum + line.credit, 0);
            return {
              key: row.id,
              cells: [
                <span className="whitespace-nowrap text-slate-700">{row.date}</span>,
                <span className="inline-flex whitespace-nowrap rounded-lg bg-purple-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]">{row.reference}</span>,
                <span className="block max-w-[260px] truncate text-slate-700" title={row.notes}>{row.notes}</span>,
                <span className="whitespace-nowrap font-semibold text-slate-900">{money(debit)}</span>,
                <span className="whitespace-nowrap font-semibold text-slate-900">{money(credit)}</span>,
                <Badge>{row.status.replace('_', ' ')}</Badge>,
                <span className="whitespace-nowrap text-xs text-slate-500">{row.history.length} event(s)</span>,
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="secondary" className="border-slate-200 text-slate-700 hover:bg-slate-50 shadow-2xs" leftIcon={<History size={13} className="text-slate-500" />} onClick={() => { setEditingJournal(row); setModal('history'); }}>History</Button>
                  {['draft', 'rejected'].includes(row.status) && can(PERMISSIONS.FINANCE.JOURNALS_EDIT) && <Button size="sm" variant="secondary" className="border-purple-200 text-[#6d28d9] hover:bg-purple-50 shadow-2xs font-medium" leftIcon={<Pencil size={13} />} onClick={() => { setEditingJournal(row); setModal('journal'); }}>Edit</Button>}
                  {row.status === 'draft' && can(PERMISSIONS.FINANCE.JOURNALS_EDIT) && <Button size="sm" variant="secondary" className="border-amber-300 text-amber-800 hover:bg-amber-50 shadow-2xs font-medium" leftIcon={<Send size={13} className="text-amber-700" />} onClick={() => journalAction(row, 'pending_approval')}>Submit</Button>}
                  {row.status === 'pending_approval' && can(PERMISSIONS.FINANCE.JOURNALS_APPROVE) && <><Button size="sm" variant="secondary" className="border-emerald-300 text-emerald-800 hover:bg-emerald-50 shadow-2xs font-medium" leftIcon={<CheckCircle2 size={13} className="text-emerald-700" />} onClick={() => journalAction(row, 'approved')}>Approve</Button><Button size="sm" variant="secondary" className="border-red-200 text-red-700 hover:bg-red-50 shadow-2xs font-medium" leftIcon={<XCircle size={13} className="text-red-600" />} onClick={() => journalAction(row, 'rejected')}>Reject</Button></>}
                  {row.status === 'approved' && can(PERMISSIONS.FINANCE.JOURNALS_POST) && <Button size="sm" variant="secondary" className="border-purple-200 text-[#6d28d9] hover:bg-purple-50 shadow-2xs font-medium" leftIcon={<Check size={13} />} onClick={() => journalAction(row, 'posted')}>Post</Button>}
                  {row.status === 'posted' && can(PERMISSIONS.FINANCE.JOURNALS_POST) && <Button size="sm" variant="secondary" className="border-amber-300 text-amber-800 hover:bg-amber-50 shadow-2xs font-medium" leftIcon={<RotateCcw size={13} className="text-amber-700" />} onClick={() => journalAction(row, 'reversed')}>Reverse</Button>}
                </div>,
              ],
            };
          })}
        />
      </div>
    );
  } else if (section === 'ledger') {
    const rows = accountingService.ledger(scope, filters);
    content = <><div className="mb-4 flex justify-end">{exportButton('general-ledger', ['Date', 'Reference', 'Account', 'Debit', 'Credit', 'Balance'], rows.map((row) => [row.date, row.reference, accountName(row.accountId), row.debit, row.credit, row.balance]))}</div><Table headers={['Date', 'Reference', 'Account', 'Source', 'Debit', 'Credit', 'Balance']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, row.reference, accountName(row.accountId), row.source, money(row.debit), money(row.credit), money(row.balance)] }))} /></>;
  } else if (section === 'trial') {
    const rows = accountingService.trialBalance(scope, filters);
    const debit = rows.reduce((sum, row) => sum + row.debit, 0), credit = rows.reduce((sum, row) => sum + row.credit, 0);
    content = <><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm">Debits {money(debit)} · Credits {money(credit)} · Difference {money(debit - credit)}</p>{exportButton('trial-balance', ['Code', 'Account', 'Debit', 'Credit'], rows.map((row) => [row.account.code, row.account.name, row.debit, row.credit]))}</div><Table headers={['Code', 'Account', 'Type', 'Debit', 'Credit']} rows={rows.map((row) => ({ key: row.account.id, cells: [row.account.code, row.account.name, row.account.type, money(row.debit), money(row.credit)] }))} /></>;
  } else if (section === 'receivables' || section === 'payables' || section === 'statements') {
    const rows = section === 'payables' ? accountingService.payables(scope, filters) : accountingService.receivables(scope, filters);
    const today = new Date().toISOString().slice(0, 10);
    const showReceiptAction = section === 'receivables' && can(PERMISSIONS.FINANCE.RECEIVABLES_CREATE);
    content = <><div className="mb-4 flex flex-wrap justify-between gap-2"><p className="text-sm text-slate-600">Outstanding: {money(rows.reduce((sum, row) => sum + row.outstanding, 0))}</p>{exportButton(section, ['Invoice', 'Party', 'Date', 'Due', 'Total', 'Paid', 'Outstanding'], rows.map((row) => [row.reference, row.party, row.date, row.dueDate, row.total, row.paid, row.outstanding]))}</div><Table headers={['Invoice', 'Party', 'Date', 'Due', 'Total', 'Paid', 'Outstanding', 'State', ...(showReceiptAction ? ['Actions'] : [])]} rows={rows.map((row) => ({ key: row.id, cells: [row.reference, row.party, row.date, row.dueDate, money(row.total, row.currency), money(row.paid, row.currency), money(row.outstanding, row.currency), <Badge>{row.outstanding === 0 ? 'Paid' : row.dueDate < today ? 'Overdue' : row.paid > 0 ? 'Partial' : 'Open'}</Badge>, ...(showReceiptAction ? [row.outstanding > 0 && !accountingService.mispostedReceivableAccount(scope, row.id) ? <Button size="sm" variant="secondary" className="border-blue-200 text-blue-700 hover:bg-blue-50 shadow-sm" onClick={() => { setSettlementDocumentId(row.id); setModal('receipt'); }}>Record Receipt</Button> : '—'] : [])] }))} />{section === 'statements' && <Card className="mt-4"><h2 className="font-semibold">Receipt history</h2><div className="mt-3"><Table headers={['Date', 'Reference', 'Invoice', 'Amount']} rows={accountingService.settlements(scope, filters).filter((row) => row.kind === 'receipt').map((row) => ({ key: row.id, cells: [row.date, row.reference, row.documentId, systemMoney(row.amount)] }))} /></div></Card>}</>;
    if (section === 'receivables') {
      const mispostedRows = rows.map((row) => ({ row, account: accountingService.mispostedReceivableAccount(scope, row.id) })).filter((item) => Boolean(item.account));
      if (mispostedRows.length > 0) content = <>
        {mispostedRows.map(({ row, account }) => <Card key={row.id} className="mb-4 border-amber-300 bg-amber-50">
          <p className="font-medium text-amber-900">{row.reference} was posted to {account?.code} · {account?.name}, a cash or bank account.</p>
          <p className="mt-1 text-sm text-amber-800">Create a receivable asset account in this company’s chart, then post a correction before recording a receipt.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/finance/chart-of-accounts"><Button size="sm" variant="secondary">Chart of accounts</Button></Link>
            {can(PERMISSIONS.FINANCE.JOURNALS_APPROVE) && can(PERMISSIONS.FINANCE.JOURNALS_POST) && <Button size="sm" onClick={() => { setCorrectionInvoiceId(row.id); setCorrectionAccountId(''); setModal('receivable-correction'); }}>Correct invoice posting</Button>}
          </div>
        </Card>)}
        {content}
      </>;
    }
  } else if (section === 'matching') {
    const rows = accountingService.matching(scope);
    content = <Table headers={['Supplier invoice', 'PO', 'GRN', 'Accepted quantity', 'Invoiced quantity', 'Result']} rows={rows.map((row) => ({ key: row.reference, cells: [row.reference, row.order, row.grn, row.received, row.invoiced, <Badge>{row.status}</Badge>] }))} />;
  } else if (section === 'settlements') {
    const rows = accountingService.settlements(scope, filters);
    content = <><div className="mb-4 flex flex-wrap justify-end gap-2">{can(PERMISSIONS.FINANCE.RECEIVABLES_CREATE) && <Button leftIcon={<Plus size={16} />} onClick={() => setModal('receipt')}>Customer receipt</Button>}{can(PERMISSIONS.FINANCE.PAYABLES_CREATE) && <Button variant="secondary" leftIcon={<Plus size={16} />} onClick={() => setModal('payment')}>Supplier payment</Button>}</div><Table headers={['Date', 'Reference', 'Type', 'Document', 'Party', 'Account', 'Amount']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, row.reference, <Badge>{row.kind}</Badge>, row.documentId, row.party, accountName(row.accountId), systemMoney(row.amount)] }))} /></>;
  } else if (section === 'expenses') {
    const rows = accountingService.expenses(scope, filters);
    content = <><div className="mb-4 flex justify-end">{can(PERMISSIONS.FINANCE.EXPENSES_CREATE) && <Button leftIcon={<Plus size={16} />} onClick={() => setModal('expense')}>New expense</Button>}</div><Table headers={['Date', 'Reference', 'Category', 'Account', 'Amount', 'Status', 'Actions']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, row.reference, row.category, accountName(row.accountId), money(row.amount), <Badge>{row.status}</Badge>, <div className="flex items-center gap-1.5">{row.status === 'submitted' && can(PERMISSIONS.FINANCE.EXPENSES_APPROVE) && <><Button size="sm" variant="secondary" className="border-emerald-300 text-emerald-800 hover:bg-emerald-50 shadow-sm" onClick={() => setConfirm({ title: 'Approve expense', message: `Approve ${row.reference}?`, action: () => accountingService.changeExpenseStatus(scope, actor, row.id, 'approved') })}>Approve</Button><Button size="sm" variant="secondary" className="border-red-200 text-red-700 hover:bg-red-50 shadow-sm" onClick={() => setConfirm({ title: 'Reject expense', message: `Reject ${row.reference}?`, action: () => accountingService.changeExpenseStatus(scope, actor, row.id, 'rejected') })}>Reject</Button></>}{row.status === 'approved' && can(PERMISSIONS.FINANCE.EXPENSES_APPROVE) && <Button size="sm" variant="secondary" className="border-blue-300 text-blue-800 hover:bg-blue-50 shadow-sm" onClick={() => setConfirm({ title: 'Mark expense paid', message: `Mark ${row.reference} paid?`, action: () => accountingService.changeExpenseStatus(scope, actor, row.id, 'paid') })}>Mark paid</Button>}</div>] }))} /></>;
  } else if (section === 'petty') {
    const rows = accountingService.ledger(scope, filters).filter((row) => row.accountId === 'acct-1100');
    content = <><Card className="mb-4"><p className="text-sm text-slate-600">Petty cash is based on posted entries to the Cash on Hand account. Draft expenses do not change its balance.</p></Card><Table headers={['Date', 'Reference', 'Debit', 'Credit', 'Running balance']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, row.reference, money(row.debit), money(row.credit), money(row.balance)] }))} /></>;
  } else if (section === 'bank') {
    const rows = accountingService.bankLines(scope, filters);
    const settlementOptions = accountingService.settlements(scope, filters);
    content = <><Card className="mb-4"><p className="text-sm text-slate-600">Match equal amounts in the same branch and account, investigate unmatched lines, then finalize reviewed matches.</p><p className="mt-2 text-sm">Unmatched statement total: {money(rows.filter((row) => row.status === 'unmatched').reduce((sum, row) => sum + row.amount, 0))}</p></Card><Table headers={['Date', 'Reference', 'Description', 'Amount', 'Status', 'ERP match']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, row.reference, row.description, money(row.amount), <Badge>{row.status}</Badge>, row.status === 'unmatched' && can(PERMISSIONS.FINANCE.RECONCILIATION_RECONCILE) ? <Select aria-label={`Match ${row.reference}`} value="" onChange={(event) => setConfirm({ title: 'Match bank transaction', message: `Match ${row.reference} to the selected ERP settlement?`, action: () => accountingService.matchBankLine(scope, actor, row.id, event.target.value) })} options={[{ value: '', label: 'Choose settlement' }, ...settlementOptions.filter((item) => item.branchId === row.branchId && item.accountId === row.accountId && (item.kind === 'receipt' ? item.amount : -item.amount) === row.amount).map((item) => ({ value: item.id, label: item.reference }))]} /> : row.status === 'matched' && can(PERMISSIONS.FINANCE.RECONCILIATION_RECONCILE) ? <Button size="sm" onClick={() => setConfirm({ title: 'Finalize match', message: `Finalize ${row.reference}?`, action: () => accountingService.finalizeBankLine(scope, actor, row.id) })}>Finalize</Button> : row.matchedSettlementId ?? '—'] }))} /></>;
  } else if (section === 'cashflow') {
    const report = accountingService.cashFlow(scope, filters);
    content = <><Card className="mb-4"><p className="text-sm text-slate-600">Posted cash and bank activity from the general ledger.</p></Card><div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(report.groups).map(([category, amount]) => <Metric key={category} label={category[0].toUpperCase() + category.slice(1)} value={money(amount)} />)}</div><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="font-semibold">Net cash movement: {money(report.net)}</p>{exportButton('cash-flow', ['Date', 'Reference', 'Branch', 'Category', 'In', 'Out', 'Net'], report.rows.map((row) => [row.date, row.reference, row.branchId, row.category, row.debit, row.credit, row.amount]))}</div><Table headers={['Date', 'Reference', 'Branch', 'Category', 'Cash in', 'Cash out', 'Net']} rows={report.rows.map((row) => ({ key: row.id, cells: [row.date, row.reference, row.branchId, <Badge>{row.category}</Badge>, money(row.debit), money(row.credit), money(row.amount)] }))} /></>;
  } else if (section === 'pnl' || section === 'balance') {
    const rows = accountingService.trialBalance(scope, filters).filter((row) => section === 'pnl' ? ['revenue', 'expense'].includes(row.account.type) : section === 'balance' ? ['asset', 'liability', 'equity'].includes(row.account.type) : ['acct-1100', 'acct-1200'].includes(row.account.id));
    content = <><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-600">Derived from posted general ledger transactions and opening balances.</p>{exportButton(section, ['Code', 'Account', 'Type', 'Debit', 'Credit'], rows.map((row) => [row.account.code, row.account.name, row.account.type, row.debit, row.credit]))}</div><Table headers={['Code', 'Account', 'Type', 'Debit', 'Credit']} rows={rows.map((row) => ({ key: row.account.id, cells: [row.account.code, row.account.name, row.account.type, money(row.debit), money(row.credit)] }))} /></>;
    if (section === 'pnl') {
      const revenue = rows.filter((row) => row.account.type === 'revenue').reduce((sum, row) => sum + row.credit - row.debit, 0);
      const costs = rows.filter((row) => row.account.type === 'expense').reduce((sum, row) => sum + row.debit - row.credit, 0);
      content = <><div className="mb-4 grid gap-4 sm:grid-cols-3"><Metric label="Posted revenue" value={money(revenue)} /><Metric label="Posted cost and expenses" value={money(costs)} /><Metric label="Posted profit / loss" value={money(revenue - costs)} /></div>{content}</>;
    }
    if (section === 'balance') {
      const assets = rows.filter((row) => row.account.type === 'asset').reduce((sum, row) => sum + row.debit - row.credit, 0);
      const liabilities = rows.filter((row) => row.account.type === 'liability').reduce((sum, row) => sum + row.credit - row.debit, 0);
      const equity = rows.filter((row) => row.account.type === 'equity').reduce((sum, row) => sum + row.credit - row.debit, 0);
      content = <><div className="mb-4 grid gap-4 sm:grid-cols-3"><Metric label="Assets" value={money(assets)} /><Metric label="Liabilities" value={money(liabilities)} /><Metric label="Equity" value={money(equity)} /></div>{content}</>;
    }
  } else if (section === 'tax') {
    content = <TaxPreparationPanel scope={scope} actor={actor} filters={filters} money={money} canManage={can(PERMISSIONS.FINANCE.REPORTS_EXPORT)} onSaved={refresh} />;
  } else if (section === 'posting-defaults') {
    content = <PostingDefaultsPanel scope={scope} actor={actor} accounts={accounts} canEdit={can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_EDIT)} onSaved={refresh} />;
  } else if (section === 'budgets') {
    const rows = accountingService.referenceRecords(scope, 'budgets', filters);
    const expenses = accountingService.expenses(scope, filters).filter((row) => row.status === 'approved' || row.status === 'paid');
    content = <><div className="mb-4 flex justify-end">{can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_CREATE) && <Button onClick={() => setModal('reference')}>Add budget</Button>}</div><Table headers={['Period', 'Reference', 'Budget', 'Account', 'Planned', 'Approved expenses', 'Remaining']} rows={rows.map((row) => { const actual = expenses.filter((expense) => expense.date.slice(0, 7) === row.date.slice(0, 7) && expense.branchId === row.branchId && (!row.accountId || expense.accountId === row.accountId) && (!row.costCenterId || expense.costCenterId === row.costCenterId)).reduce((sum, expense) => sum + expense.amount, 0); return { key: row.id, cells: [row.date.slice(0, 7), row.reference, row.name, row.accountId ? accountName(row.accountId) : 'All accounts', money(row.amount ?? 0), money(actual), money((row.amount ?? 0) - actual)] }; })} /></>;
  } else if (section === 'fx') {
    content = <FxRevaluationPanel scope={scope} actor={actor} accounts={accounts} filters={filters} money={money} canPrepare={can(PERMISSIONS.FINANCE.JOURNALS_CREATE)} canReview={can(PERMISSIONS.FINANCE.JOURNALS_APPROVE)} />;
  } else if (['cost-centers', 'fixed-assets', 'recurring'].includes(section)) {
    const rows = accountingService.referenceRecords(scope, section, filters);
    content = <><div className="mb-4 flex justify-end">{can(PERMISSIONS.FINANCE.CHART_OF_ACCOUNTS_CREATE) && <Button onClick={() => setModal('reference')}>Add record</Button>}</div><Table headers={['Date', 'Reference', 'Name', 'Amount', 'Status', 'Notes']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, row.reference, row.name, row.amount === undefined ? '—' : money(row.amount), <Badge>{row.status}</Badge>, row.notes || '—'] }))} /></>;
  } else if (section === 'documents') {
    const linked = hasPermission(PERMISSIONS.DOCUMENTS.VIEW) ? documentService.list(scope, permissions, { module: 'Accounting', pageSize: 1000 }).data : [];
    const rows = [...linked.map((document) => ({ id: document.id, reference: document.entityReference, name: document.name, size: document.sizeBytes })), ...accountingService.journals(scope, filters).flatMap((journal) => journal.attachments.map((file, index) => ({ id: `${journal.id}-${index}`, reference: journal.reference, name: file.name, size: file.size }))), ...accountingService.expenses(scope, filters).filter((expense) => expense.attachment).map((expense) => ({ id: expense.id, reference: expense.reference, name: expense.attachment ?? '', size: 0 }))];
    content = <><Card className="mb-4"><p className="text-sm text-slate-600">Accounting entries retain attachment metadata. Uploaded files and version history are managed in the shared document library.</p>{hasPermission(PERMISSIONS.DOCUMENTS.VIEW) && <Link to="/documents" className="mt-2 inline-block text-sm text-blue-700">Open document library</Link>}</Card><Table headers={['Reference', 'Name', 'Size']} rows={rows.map((row) => ({ key: row.id, cells: [row.reference, row.name, `${row.size} bytes`] }))} /></>;
  } else if (section === 'audit') {
    const rows = accountingService.audit(scope, filters);
    content = <Table headers={['Time', 'Actor', 'Action', 'Reference', 'Remarks']} rows={rows.map((row) => ({ key: row.id, cells: [formatDateTime(row.at), row.actorName, row.action, row.reference, row.remarks || '—'] }))} />;
  } else if (section === 'handoffs') {
    const rows = accountingService.mappingPreviews(scope, filters);
    content = <><Card className="mb-4"><p className="text-sm text-slate-600">Operational records are queued for review. Draft account pairs are a starting point. Check tax splits, POS payment methods, stock valuation and payroll liabilities before saving a balanced journal draft.</p><Link className="mt-2 inline-block text-sm text-blue-700" to="/finance/posting-defaults">Review posting defaults</Link></Card><Table headers={['Source', 'Reference', 'Branch', 'Stock detail', 'Amount', 'Debit account', 'Credit account', 'Review', 'Action']} rows={rows.map((row) => ({ key: `${row.source}-${row.sourceKey}`, cells: [row.source, row.reference, row.branchId, row.stock ? `${row.stock.product} · ${row.stock.type.replace(/_/g, ' ')} · ${row.stock.quantity} × ${row.stock.unitCost ?? 'cost unavailable'}` : '—', money(row.amount), row.debitAccount ? accountName(row.debitAccount) : '—', row.creditAccount ? accountName(row.creditAccount) : '—', <Badge>{row.review}</Badge>, row.journalId ? <Link to="/finance/journal" className="text-blue-700">View journal</Link> : can(PERMISSIONS.FINANCE.JOURNALS_CREATE) ? <Button size="sm" variant="secondary" disabled={Boolean(row.stock && (row.stock.amount === null || row.stock.amount <= 0))} onClick={() => { setSelectedHandoff(row); setModal('handoff-journal'); }}>Prepare journal</Button> : '—'] }))} /><PayrollAccountingPanel scope={scope} branchId={filters.branchId} money={money} /></>;
  } else {
    content = <Card>Accounting view unavailable.</Card>;
  }

  return <PageContainer><PageHeader title={titles[section] ?? 'Accounting'} description={descriptions[section]} />{section === 'accounts' ? (
    <div className="glass-card mb-6 flex flex-wrap gap-3 rounded-2xl p-4">
      <label className="min-w-48 flex-[2] text-xs font-semibold uppercase tracking-wider text-slate-500">Search accounts<TextInput className="mt-1.5" placeholder="Search by code or name…" value={accountSearch} onChange={(event) => setAccountSearch(event.target.value)} /></label>
      <label className="min-w-36 flex-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Account type<Select className="mt-1.5" value={accountTypeFilter} onChange={(event) => setAccountTypeFilter(event.target.value)} options={[{ value: '', label: 'All types' }, { value: 'asset', label: 'Asset' }, { value: 'liability', label: 'Liability' }, { value: 'equity', label: 'Equity' }, { value: 'revenue', label: 'Revenue' }, { value: 'expense', label: 'Expense' }]} /></label>
      <label className="min-w-36 flex-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Status<Select className="mt-1.5" value={accountStatusFilter} onChange={(event) => setAccountStatusFilter(event.target.value)} options={[{ value: '', label: 'All statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} /></label>
    </div>
  ) : (
    <div className="glass-card mb-6 flex flex-wrap gap-3 rounded-2xl p-4">
      <label className="min-w-40 flex-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Branch<Select className="mt-1.5" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)} options={[{ value: '', label: 'All permitted branches' }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]} /></label>
      <label className="min-w-36 flex-1 text-xs font-semibold uppercase tracking-wider text-slate-500">From<DatePicker className="mt-1.5" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label className="min-w-36 flex-1 text-xs font-semibold uppercase tracking-wider text-slate-500">To<DatePicker className="mt-1.5" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    </div>
  )}{query.isLoading ? <Card role="status">Loading accounting data…</Card> : query.isError ? <ErrorState title="Unable to load accounting data" message="Try again." onRetry={() => void query.refetch()} /> : content}
    <Modal isOpen={Boolean(modal)} onClose={() => { setModal(null); setEditingAccount(undefined); setEditingJournal(undefined); setEditingOpening(undefined); }} title={modal === 'receivable-correction' ? 'Correct invoice receivable' : modal === 'account' ? (editingAccount ? 'Edit account' : 'Account') : modal === 'opening' ? (editingOpening ? 'Edit opening balance' : 'Add opening balance') : modal === 'journal' ? 'Journal entry' : modal === 'handoff-journal' ? 'Prepare source journal' : modal === 'history' ? (editingOpening ? 'Opening balance history' : 'Journal history') : modal === 'expense' ? 'Expense' : modal === 'reference' ? 'Accounting record' : 'Settlement'} maxWidth="760px">
      {modal === 'account' && <AccountForm accounts={accounts} initial={editingAccount} onCancel={() => setModal(null)} onSave={(value) => run(() => accountingService.saveAccount(scope, actor, { ...value, parentId: value.parentId || undefined, cashKind: value.cashKind || undefined, cashFlowCategory: value.cashFlowCategory || undefined, id: editingAccount?.id }), 'Account saved.')} />}
      {modal === 'receivable-correction' && <div className="space-y-4">
        <h2 className="text-lg font-semibold">Correct invoice receivable</h2>
        <p className="text-sm text-slate-700">This posts a separate journal that moves the invoice amount from the bank account used during invoice posting to the selected receivable account. The original journal remains in the audit trail.</p>
        <label className="block text-sm font-medium">Receivable account
          <Select className="mt-1" value={correctionAccountId} onChange={(event) => setCorrectionAccountId(event.target.value)} options={[{ value: '', label: 'Choose account' }, ...accounts.filter((row) => row.active && row.type === 'asset' && !row.cashKind).map((row) => ({ value: row.id, label: `${row.code} · ${row.name}` }))]} />
        </label>
        {accounts.every((row) => !row.active || row.type !== 'asset' || Boolean(row.cashKind)) && <p className="text-sm text-amber-800">This company has no active noncash asset account. <Link className="underline" to="/finance/chart-of-accounts">Add one in Chart of Accounts</Link> first.</p>}
        <p className="text-sm text-slate-600">Update <Link className="underline" to="/finance/posting-defaults">Posting Defaults</Link> too, so future invoices use the correct account.</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button disabled={!correctionAccountId || !correctionInvoiceId} onClick={() => void run(() => accountingService.correctInvoiceReceivable(scope, actor, correctionInvoiceId, correctionAccountId, permissions), 'Invoice receivable corrected.')}>Post correction</Button></div>
      </div>}
      {modal === 'opening' && <OpeningForm accounts={accounts} initial={editingOpening} onCancel={() => { setModal(null); setEditingOpening(undefined); }} onSave={(value) => run(() => accountingService.saveOpeningBalance(scope, actor, { ...value, id: editingOpening?.id, branchId: editingOpening?.branchId ?? scope.branchId, partyId: value.partyId || undefined }), editingOpening ? 'Opening balance updated.' : 'Opening balance saved.')} />}
      {modal === 'history' && (editingJournal || editingOpening) && <Table headers={['Time', 'Actor', 'Action', 'Remarks']} rows={((editingOpening ? editingOpening.history : editingJournal?.history) ?? []).map((event: AuditEvent) => ({ key: event.id, cells: [formatDateTime(event.at), event.actorName, event.action, event.remarks || '—'] }))} />}
      {modal === 'journal' && <JournalForm accounts={accounts} accountBalances={accountBalances} initial={editingJournal} onCancel={() => setModal(null)} onSave={(value) => run(() => accountingService.saveJournal(scope, actor, { ...value, branchId: scope.branchId, id: editingJournal?.id }), 'Journal draft saved.')} />}
      {modal === 'handoff-journal' && selectedHandoff && <><p className="mb-3 text-sm text-slate-600">{selectedHandoff.source} · {selectedHandoff.reference}. Review all lines and enter a valuation where the source has no amount. This saves a draft for the normal approval flow.</p><JournalForm accounts={accounts} accountBalances={accountBalances} initial={{ id: '', tenantId: scope.tenantId, branchId: selectedHandoff.branchId, date: selectedHandoff.stock?.date ?? new Date().toISOString().slice(0, 10), reference: `ACC-${selectedHandoff.stock ? selectedHandoff.stock.movementId : selectedHandoff.reference}`, notes: `Prepared from ${selectedHandoff.source} ${selectedHandoff.reference}; review before approval.`, status: 'draft', attachments: [], history: [], lines: (() => { const mapping = accountingService.postingDefaults(scope.tenantId).find((row) => row.source === ({ 'Sales invoice': 'sales', 'Purchase invoice': 'purchase', 'POS sale': 'pos', 'Stock movement': selectedHandoff.stock?.effect === 'cogs' ? 'inventory_cogs' : 'inventory', Payroll: 'payroll' } as Record<string, string>)[selectedHandoff.source]); return selectedHandoff.source === 'Payroll' ? [{ accountId: '', debit: 0, credit: 0 }, { accountId: '', debit: 0, credit: 0 }] : [{ accountId: mapping?.debitAccountId ?? '', debit: selectedHandoff.amount, credit: 0 }, { accountId: mapping?.creditAccountId ?? '', debit: 0, credit: selectedHandoff.amount }]; })() }} onCancel={() => setModal(null)} onSave={(value) => run(() => accountingService.prepareHandoffJournal(scope, actor, selectedHandoff.source, selectedHandoff.sourceKey, value), 'Source journal draft prepared.')} /></>}
      {(modal === 'receipt' || modal === 'payment') && (() => { const sourceDocuments = modal === 'receipt' ? accountingService.receivables(scope) : accountingService.payables(scope); const documents = sourceDocuments.map((row) => ({ ...row, outstanding: toSystemAmount(row.outstanding) })); return <SettlementForm accounts={accounts} accountBalances={accountBalances} documents={documents} initialDocumentId={modal === 'receipt' ? settlementDocumentId : ''} mode={modal} systemCurrency={systemCurrency} formatMoney={systemMoney} onCancel={() => { setModal(null); setSettlementDocumentId(''); }} onSave={(value) => { const document = sourceDocuments.find((row) => row.id === value.documentId); return run(() => accountingService.createSettlement(scope, actor, { ...value, documentAmount: toDocumentAmount(value.amount), documentCurrency: document?.currency, branchId: document?.branchId ?? scope.branchId, kind: modal as 'receipt' | 'payment', party: document?.party ?? '' }), 'Settlement recorded and posted.'); }} />; })()}
      {modal === 'expense' && <ExpenseForm accounts={accounts} costCenters={accountingService.referenceRecords(scope, 'cost-centers')} onCancel={() => setModal(null)} onSave={(value) => run(() => accountingService.addExpense(scope, actor, { ...value, branchId: scope.branchId, costCenterId: value.costCenterId || undefined }), 'Expense submitted.')} />}
      {modal === 'reference' && <ReferenceForm onCancel={() => setModal(null)} onSave={(value) => run(() => accountingService.saveReferenceRecord(scope, actor, { ...value, branchId: scope.branchId, category: section }), 'Record saved.')} />}
    </Modal><ConfirmDialog isOpen={Boolean(confirm)} title={confirm?.title ?? ''} message={confirm?.message ?? ''} confirmLabel={confirm?.confirmLabel ?? 'Confirm'} variant={confirm?.variant ?? 'primary'} onCancel={() => setConfirm(null)} onConfirm={() => { if (confirm) void run(confirm.action, confirm.successMessage ?? 'Status updated.'); }} /></PageContainer>;
}

export function AccountingPage(props: { section: string }) {
  return props.section === 'dashboard' ? <ModuleDashboardPage module="finance" showWorkflow={false} /> : <AccountingPageWorkspace {...props} />;
}
