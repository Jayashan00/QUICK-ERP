import { salesStore } from '@/features/sales/services/salesStore';
import { purchasingStore } from '@/features/purchases/services/purchasingStore';
import { posSalesHandoff } from '@/features/sales/services/posSalesHandoff';
import { hrService } from '@/features/hr/hrService';
import { projectService } from '@/features/projects/projectService';
import { stockAccountingService, type StockAccountingPreview } from '@/features/inventory/services/stockAccountingService';
import { getTenantTaxRates } from '@/features/settings/finance/tax';
import { tenantSettingsService } from '@/features/settings/finance/services/tenantSettingsService';
import { assertOpenAccountingPeriod, registerPeriodCloseHandler } from '@/features/settings/finance/accountingPeriodEnforcement';
import { auditEventService } from '@/core/audit';
import { registerList, registerMap, replaceArray } from '@/core/persistence/stateRegistry';
import { settlementStore, type Settlement } from './settlementStore';

export type AccountingScope = { tenantId: string; branchId: string; permittedBranchIds: string[] };
export type Actor = { id: string; name: string };
export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type JournalStatus = 'draft' | 'pending_approval' | 'approved' | 'posted' | 'rejected' | 'reversed';
export type ScopedRecord = { id: string; tenantId: string; branchId: string; date: string; reference: string };
export type Account = { id: string; tenantId: string; code: string; name: string; type: AccountType; parentId?: string; active: boolean; cashKind?: 'cash' | 'bank'; cashFlowCategory?: 'operating' | 'investing' | 'financing' };
export type JournalLine = { accountId: string; debit: number; credit: number; costCenterId?: string };
export type AuditEvent = { id: string; tenantId: string; branchId: string; actorId: string; actorName: string; action: string; reference: string; at: string; remarks?: string };
export type Journal = ScopedRecord & { status: JournalStatus; notes: string; lines: JournalLine[]; attachments: { name: string; size: number }[]; history: AuditEvent[]; source?: string; sourceReference?: string };
export type { Settlement } from './settlementStore';
export type Expense = ScopedRecord & { category: string; amount: number; accountId: string; costCenterId?: string; notes: string; status: 'submitted' | 'approved' | 'rejected' | 'paid'; attachment?: string; history: AuditEvent[] };
export type BankLine = ScopedRecord & { accountId: string; description: string; amount: number; matchedSettlementId?: string; status: 'unmatched' | 'matched' | 'finalized' };
export type OpeningBalance = ScopedRecord & { accountId: string; partyId?: string; amount: number; side: 'debit' | 'credit'; history: AuditEvent[] };
export type ReferenceRecord = ScopedRecord & { name: string; status: string; amount?: number; category?: string; notes?: string; accountId?: string; costCenterId?: string };
export type LedgerRow = ScopedRecord & { accountId: string; debit: number; credit: number; balance: number; source: string };
export type Filters = { branchId?: string; from?: string; to?: string };
export type PostingSource = 'sales' | 'purchase' | 'pos' | 'inventory' | 'inventory_cogs' | 'payroll';
export type PostingDefault = { source: PostingSource; debitAccountId: string; creditAccountId: string; taxAccountId?: string; note: string };
export type AccountingHandoff = { source: string; reference: string; sourceKey: string; branchId: string; amount: number; status: string; stock?: StockAccountingPreview };
export type VatReturnDraft = { id: string; tenantId: string; branchId: string; from: string; to: string; outputTax: number; inputTax: number; netTax: number; sourceCount: number; status: 'draft' | 'reviewed'; preparedAt: string; preparedBy: string };
export type WithholdingRecord = ScopedRecord & { invoiceId: string; taxRateId: string; taxCode: string; baseAmount: number; rate: number; amount: number; notes: string };
const postingDefaults = new Map<string, PostingDefault[]>();
const vatReturns: VatReturnDraft[] = [];
const withholdingRecords: WithholdingRecord[] = [];

const tenant = 'tenant-001';
let accounts: Account[] = [
  ['1000', 'Assets', 'asset'], ['1100', 'Cash on Hand', 'asset'], ['1200', 'Operating Bank', 'asset'],
  ['1300', 'Accounts Receivable', 'asset'], ['1400', 'Inventory', 'asset'], ['1500', 'Fixed Assets', 'asset'], ['2000', 'Liabilities', 'liability'],
  ['2100', 'Accounts Payable', 'liability'], ['2200', 'VAT Payable', 'liability'], ['3000', 'Owner Equity', 'equity'],
  ['2300', 'Customer Credits', 'liability'],
  ['4000', 'Sales Revenue', 'revenue'], ['5000', 'Cost of Sales', 'expense'], ['6100', 'Office Expenses', 'expense'],
].map(([code, name, type]) => ({ id: `acct-${code}`, tenantId: tenant, code, name, type: type as AccountType, active: true, cashKind: code === '1100' ? 'cash' as const : code === '1200' ? 'bank' as const : undefined, cashFlowCategory: code === '1500' ? 'investing' as const : code === '3000' ? 'financing' as const : undefined }));
let journals: Journal[] = [
  { id: 'jn-001', tenantId: tenant, branchId: 'branch-001', date: '2026-09-25', reference: 'JV-2026-0001', status: 'posted', notes: 'Opening bank funding', lines: [{ accountId: 'acct-1200', debit: 50000, credit: 0 }, { accountId: 'acct-3000', debit: 0, credit: 50000 }], attachments: [], history: [], source: 'manual' },
  { id: 'jn-002', tenantId: tenant, branchId: 'branch-001', date: '2026-09-26', reference: 'JV-2026-0002', status: 'pending_approval', notes: 'Office supplies', lines: [{ accountId: 'acct-6100', debit: 480, credit: 0 }, { accountId: 'acct-1200', debit: 0, credit: 480 }], attachments: [], history: [], source: 'manual' },
];
const expenses: Expense[] = [{ id: 'exp-001', tenantId: tenant, branchId: 'branch-001', date: '2026-09-26', reference: 'EXP-2026-0001', category: 'Office supplies', amount: 480, accountId: 'acct-6100', notes: 'Stationery and paper', status: 'submitted', history: [] }];
const bankLines: BankLine[] = [
  { id: 'bank-001', tenantId: tenant, branchId: 'branch-001', date: '2026-09-25', reference: 'STMT-001', accountId: 'acct-1200', description: 'Owner transfer', amount: 50000, status: 'unmatched' },
  { id: 'bank-002', tenantId: tenant, branchId: 'branch-001', date: '2026-09-27', reference: 'STMT-002', accountId: 'acct-1200', description: 'Supplier transfer', amount: -1250, status: 'unmatched' },
];
const openingBalances: OpeningBalance[] = [];
let referenceRecords: ReferenceRecord[] = [
  { id: 'cc-001', tenantId: tenant, branchId: 'branch-001', date: '2026-09-20', reference: 'CC-001', name: 'Head Office', status: 'active', category: 'cost-centers' },
  { id: 'budget-001', tenantId: tenant, branchId: 'branch-001', date: '2026-09-01', reference: 'BUD-001', name: 'Office expenses · September', status: 'active', category: 'budgets', amount: 5000, accountId: 'acct-6100', costCenterId: 'cc-001' },
  { id: 'asset-001', tenantId: tenant, branchId: 'branch-001', date: '2026-09-02', reference: 'FA-001', name: 'Office laptop', status: 'in_use', category: 'fixed-assets', amount: 1500, notes: 'Acquisition cost; depreciation policy pending.' },
  { id: 'memo-001', tenantId: tenant, branchId: 'branch-001', date: '2026-09-27', reference: 'CM-001', name: 'Customer credit adjustment', status: 'draft', category: 'credit-memos', amount: 120, notes: 'Accounting effect pending approval.' },
  { id: 'rec-001', tenantId: tenant, branchId: 'branch-001', date: '2026-09-28', reference: 'REC-001', name: 'Monthly office allocation', status: 'active', category: 'recurring', amount: 300, notes: 'Monthly recurring schedule; no automatic posting.' },
];
const auditEvents: AuditEvent[] = [];
const id = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const round = (amount: number) => Math.round(amount * 100) / 100;
const allowed = (scope: AccountingScope, branchId: string) => scope.permittedBranchIds.includes(branchId);
function assertScope(scope: AccountingScope, branchId: string) {
  if (!scope.tenantId || !allowed(scope, branchId)) throw new Error('Branch access is not permitted.');
}
function visible<T extends { tenantId: string; branchId: string; date?: string }>(rows: T[], scope: AccountingScope, filters: Filters = {}) {
  return rows.filter((row) => row.tenantId === scope.tenantId && allowed(scope, row.branchId) && (!filters.branchId || row.branchId === filters.branchId) && (!filters.from || !row.date || row.date >= filters.from) && (!filters.to || !row.date || row.date <= filters.to));
}
function audit(scope: AccountingScope, actor: Actor, action: string, reference: string, remarks?: string): AuditEvent {
  const event = { id: id('audit'), tenantId: scope.tenantId, branchId: scope.branchId, actorId: actor.id, actorName: actor.name, action, reference, at: new Date().toISOString(), remarks };
  auditEvents.unshift(event);
  auditEventService.record({ id: `tenant-${event.id}`, tenantId: event.tenantId, branchId: event.branchId, actorId: event.actorId, actorName: event.actorName, module: 'accounting', entityType: 'Accounting Record', entityId: reference, reference, action, description: `${actor.name} ${action.toLowerCase()} ${reference}.`, remarks, createdAt: event.at, relatedRoute: '/finance', sensitivity: 'sensitive' });
  return event;
}
function journalTotals(lines: JournalLine[]) {
  return { debit: round(lines.reduce((sum, line) => sum + line.debit, 0)), credit: round(lines.reduce((sum, line) => sum + line.credit, 0)) };
}
function validateLines(lines: JournalLine[], tenantId: string, scope?: AccountingScope) {
  if (lines.length < 2) throw new Error('Enter at least two journal lines.');
  for (const line of lines) {
    if (!accounts.some((account) => account.id === line.accountId && account.tenantId === tenantId && account.active)) throw new Error('Select an active account on every line.');
    if (line.costCenterId && !referenceRecords.some((center) => center.id === line.costCenterId && center.tenantId === tenantId && center.category === 'cost-centers' && center.status === 'active')) throw new Error('Select an active cost center.');
    if (line.debit < 0 || line.credit < 0 || (line.debit > 0 && line.credit > 0) || (line.debit === 0 && line.credit === 0)) throw new Error('Each line needs a positive debit or credit.');
  }

  // Prevent selecting the same account for both Debit and Credit lines within a single Journal Entry
  const debitAccountIds = new Set(lines.filter((l) => l.debit > 0 && l.accountId).map((l) => l.accountId));
  const duplicate = lines.find((l) => l.credit > 0 && l.accountId && debitAccountIds.has(l.accountId));
  if (duplicate) {
    throw new Error('The same account cannot be selected for both Debit and Credit lines within a single Journal Entry.');
  }

  const totals = journalTotals(lines);
  if (totals.debit === 0 || totals.debit !== totals.credit) throw new Error('Journal debits and credits must balance.');

  // Validate transfers do not exceed available account balance
  if (scope) {
    const creditSums = new Map<string, number>();
    for (const line of lines) {
      if (line.credit > 0 && line.accountId) {
        creditSums.set(line.accountId, (creditSums.get(line.accountId) ?? 0) + line.credit);
      }
    }
    for (const [accountId, totalCredit] of creditSums.entries()) {
      const account = accounts.find((a) => a.id === accountId && a.tenantId === tenantId);
      if (account) {
        const available = accountingService.availableBalance(scope, accountId);
        const isRestricted = Boolean(account.cashKind) || (account.type === 'asset' && available > 0);
        if (isRestricted && totalCredit > available) {
          throw new Error(`Insufficient balance: Transfer amount (${totalCredit.toFixed(2)}) exceeds available balance (${available.toFixed(2)}) for account ${account.name}.`);
        }
      }
    }
  }
}
const payableRows = (scope: AccountingScope, filters: Filters = {}) => visible(purchasingStore.invoices(), scope, filters).filter((invoice) => (!filters.from || invoice.invoiceDate >= filters.from) && (!filters.to || invoice.invoiceDate <= filters.to)).map((invoice) => {
  const paid = settlementStore.records().filter((item) => item.tenantId === scope.tenantId && item.kind === 'payment' && item.documentId === invoice.id).reduce((sum, item) => sum + (item.documentAmount ?? item.amount), invoice.paidAmount);
  return { id: invoice.id, branchId: invoice.branchId, reference: invoice.referenceNumber, party: invoice.supplierId, currency: invoice.currency, date: invoice.invoiceDate, dueDate: invoice.dueDate, total: invoice.totalAmount, paid: round(paid), outstanding: round(Math.max(0, invoice.totalAmount - paid)), status: invoice.status };
});
const postedInvoiceStatuses = ['posted', 'sent', 'partially_paid', 'paid', 'overdue'];
const receivableRows = (scope: AccountingScope, filters: Filters = {}) => visible(salesStore.invoices(), scope, filters).filter((invoice) => postedInvoiceStatuses.includes(invoice.status) && (!filters.from || invoice.invoiceDate >= filters.from) && (!filters.to || invoice.invoiceDate <= filters.to)).map((invoice) => {
  const paid = invoice.paidAmount;
  return { id: invoice.id, branchId: invoice.branchId, reference: invoice.referenceNumber, party: invoice.customerName ?? invoice.customerId, currency: invoice.currency, date: invoice.invoiceDate, dueDate: invoice.dueDate, total: invoice.totalAmount, paid: round(paid), outstanding: round(Math.max(0, invoice.outstandingAmount)), status: invoice.status };
});

export const accountingService = {
  postSalesInvoice(scope: AccountingScope, actor: Actor, invoiceId: string, permissions: readonly string[] = []) {
    if (!permissions.includes('*') && !permissions.includes('invoice.post')) throw new Error('You do not have permission to post sales invoices.');
    const invoiceIndex = salesStore.invoices().findIndex((row) => row.id === invoiceId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (invoiceIndex < 0) throw new Error('Sales invoice not found.');
    const invoice = salesStore.invoices()[invoiceIndex];
    if (invoice.status !== 'approved') throw new Error('Only an approved invoice can be posted to Accounts Receivable.');
    assertOpenAccountingPeriod(scope.tenantId, invoice.invoiceDate, 'post this sales invoice');
    if (journals.some((row) => row.tenantId === scope.tenantId && row.source === 'Sales invoice' && row.sourceReference === invoice.referenceNumber && row.status !== 'reversed')) throw new Error('This invoice already has an accounting journal.');
    const configured = this.postingDefaults(scope.tenantId).find((row) => row.source === 'sales');
    const tenantAccounts = this.accounts(scope.tenantId);
    const receivableAccount = tenantAccounts.find((row) => row.id === configured?.debitAccountId && row.active && row.type === 'asset' && !row.cashKind);
    const revenueAccount = tenantAccounts.find((row) => row.id === configured?.creditAccountId && row.active && row.type === 'revenue');
    const taxAccount = tenantAccounts.find((row) => row.id === configured?.taxAccountId && row.active && row.type === 'liability');
    if (!receivableAccount || !revenueAccount) throw new Error('Select active receivable and sales revenue accounts from this company\'s chart in Posting defaults before posting.');
    if (invoice.taxAmount > 0 && !taxAccount) throw new Error('Select an active output tax account from this company\'s chart in Posting defaults before posting taxed invoices.');
    const revenueAmount = round(invoice.totalAmount - invoice.taxAmount);
    const lines: JournalLine[] = [
      { accountId: receivableAccount.id, debit: invoice.totalAmount, credit: 0 },
      { accountId: revenueAccount.id, debit: 0, credit: revenueAmount },
      ...(invoice.taxAmount > 0 && taxAccount ? [{ accountId: taxAccount.id, debit: 0, credit: invoice.taxAmount }] : []),
    ];
    validateLines(lines, scope.tenantId);
    const now = new Date().toISOString();
    const journal: Journal = {
      id: id('sales-posting'), tenantId: invoice.tenantId, branchId: invoice.branchId,
      date: invoice.invoiceDate, reference: `AR-${invoice.referenceNumber}`,
      status: 'posted', notes: `Automatic posting for sales invoice ${invoice.referenceNumber}.`,
      lines, attachments: [], history: [], source: 'Sales invoice', sourceReference: invoice.referenceNumber,
    };
    journals.unshift(journal);
    salesStore.replaceInvoice(invoiceIndex, {
      ...invoice,
      status: 'posted',
      deliveryStatus: invoice.deliveryStatus ?? 'not_sent',
      collectionStatus: invoice.outstandingAmount > 0 ? 'open' : 'paid',
      auditEntries: [...invoice.auditEntries, {
        id: id('audit'), actorId: actor.id, actorName: actor.name, action: 'Posted to Accounts Receivable and General Ledger',
        entityType: 'Sales Document', entityId: invoice.id, reference: invoice.referenceNumber,
        timestamp: now, tenantId: invoice.tenantId, branchId: invoice.branchId,
      }],
      updatedAt: now,
    });
    audit({ ...scope, branchId: invoice.branchId }, actor, 'Sales invoice posted', invoice.referenceNumber, journal.reference);
    return { invoice: salesStore.invoices()[invoiceIndex], journal };
  },
  mispostedReceivableAccount(scope: AccountingScope, invoiceId: string): Account | undefined {
    const invoice = salesStore.invoices().find((row) => row.id === invoiceId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (!invoice) return undefined;
    const original = journals.find((row) => row.tenantId === scope.tenantId && row.branchId === invoice.branchId && row.source === 'Sales invoice' && row.sourceReference === invoice.referenceNumber && row.status === 'posted');
    const corrected = journals.some((row) => row.tenantId === scope.tenantId && row.branchId === invoice.branchId && row.source === 'Sales invoice receivable correction' && row.sourceReference === invoice.referenceNumber && row.status === 'posted');
    if (!original || corrected) return undefined;
    const debitAccountId = original.lines.find((line) => line.debit > 0)?.accountId;
    return accounts.find((row) => row.id === debitAccountId && row.tenantId === scope.tenantId && row.active && Boolean(row.cashKind));
  },
  correctInvoiceReceivable(scope: AccountingScope, actor: Actor, invoiceId: string, receivableAccountId: string, permissions: readonly string[] = []) {
    if (!permissions.includes('*') && (!permissions.includes('finance.journals.approve') || !permissions.includes('finance.journals.post'))) throw new Error('You do not have permission to approve and post an accounting correction.');
    const invoice = salesStore.invoices().find((row) => row.id === invoiceId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (!invoice || !postedInvoiceStatuses.includes(invoice.status)) throw new Error('A posted customer invoice is required.');
    const original = journals.find((row) => row.tenantId === scope.tenantId && row.branchId === invoice.branchId && row.source === 'Sales invoice' && row.sourceReference === invoice.referenceNumber && row.status === 'posted');
    if (!original || !this.mispostedReceivableAccount(scope, invoiceId)) throw new Error('This invoice has no uncorrected bank-account posting.');
    if (settlementStore.records().some((row) => row.tenantId === scope.tenantId && row.documentId === invoiceId && row.kind === 'receipt')) throw new Error('This invoice already has receipts. Review its ledger before correcting it.');
    const receivable = accounts.find((row) => row.id === receivableAccountId && row.tenantId === scope.tenantId && row.active && row.type === 'asset' && !row.cashKind);
    if (!receivable) throw new Error('Choose an active non-cash asset account from this company\'s chart for receivables.');
    const originalDebit = original.lines.find((line) => line.debit > 0);
    if (!originalDebit || originalDebit.debit !== invoice.totalAmount) throw new Error('The original invoice journal requires manual accounting review.');
    const date = new Date().toISOString().slice(0, 10);
    assertOpenAccountingPeriod(scope.tenantId, date, 'correct this invoice posting');
    const lines: JournalLine[] = [
      { accountId: receivable.id, debit: originalDebit.debit, credit: 0 },
      { accountId: originalDebit.accountId, debit: 0, credit: originalDebit.debit },
    ];
    validateLines(lines, scope.tenantId);
    const correction: Journal = {
      id: id('ar-correction'), tenantId: scope.tenantId, branchId: invoice.branchId,
      date, reference: `AR-CORR-${invoice.referenceNumber}`, status: 'posted',
      notes: `Reclassify the receivable for ${invoice.referenceNumber} from ${original.reference}.`,
      lines, attachments: [], history: [], source: 'Sales invoice receivable correction', sourceReference: invoice.referenceNumber,
    };
    journals.unshift(correction);
    audit({ ...scope, branchId: invoice.branchId }, actor, 'Invoice receivable corrected', invoice.referenceNumber, `${original.reference} → ${correction.reference}`);
    return correction;
  },
  postCreditNote(scope: AccountingScope, actor: Actor, creditNoteId: string, permissions: readonly string[] = []) {
    if (!permissions.includes('*') && !permissions.includes('creditNote.post')) throw new Error('You do not have permission to post customer credit notes.');
    const creditIndex = salesStore.creditNotes().findIndex((row) => row.id === creditNoteId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (creditIndex < 0) throw new Error('Customer credit note not found.');
    const credit = salesStore.creditNotes()[creditIndex];
    if (credit.status !== 'approved') throw new Error('Only an approved customer credit note can be posted.');
    assertOpenAccountingPeriod(scope.tenantId, credit.issueDate, 'post this customer credit note');
    if (journals.some((row) => row.tenantId === scope.tenantId && row.source === 'Customer credit note' && row.sourceReference === credit.referenceNumber && row.status !== 'reversed')) throw new Error('This credit note already has an accounting journal.');
    const invoiceIndex = credit.invoiceId ? salesStore.invoices().findIndex((row) => row.id === credit.invoiceId && row.tenantId === scope.tenantId && row.branchId === credit.branchId) : -1;
    const invoice = invoiceIndex >= 0 ? salesStore.invoices()[invoiceIndex] : undefined;
    const appliedAmount = round(Math.min(credit.amount, invoice?.outstandingAmount ?? 0));
    const unappliedAmount = round(credit.amount - appliedAmount);
    const receivableAccount = accounts.find((row) => row.tenantId === scope.tenantId && row.code === '1300' && row.active)?.id;
    const customerCreditAccount = accounts.find((row) => row.tenantId === scope.tenantId && row.code === '2300' && row.active)?.id;
    const revenueAccount = accounts.find((row) => row.tenantId === scope.tenantId && row.code === '4000' && row.active)?.id;
    const taxAccount = accounts.find((row) => row.tenantId === scope.tenantId && row.code === '2200' && row.active)?.id;
    const taxAmount = round(credit.items.reduce((sum, line) => sum + line.taxAmount, 0));
    const revenueAmount = round(credit.amount - taxAmount);
    if (!revenueAccount || (taxAmount > 0 && !taxAccount) || (appliedAmount > 0 && !receivableAccount) || (unappliedAmount > 0 && !customerCreditAccount)) throw new Error('Configure active Sales Revenue, Output Tax, Accounts Receivable and Customer Credits accounts before posting.');
    const lines: JournalLine[] = [
      { accountId: revenueAccount, debit: revenueAmount, credit: 0 },
      ...(taxAmount > 0 && taxAccount ? [{ accountId: taxAccount, debit: taxAmount, credit: 0 }] : []),
      ...(appliedAmount > 0 && receivableAccount ? [{ accountId: receivableAccount, debit: 0, credit: appliedAmount }] : []),
      ...(unappliedAmount > 0 && customerCreditAccount ? [{ accountId: customerCreditAccount, debit: 0, credit: unappliedAmount }] : []),
    ];
    validateLines(lines, scope.tenantId);
    const now = new Date().toISOString();
    const journal: Journal = { id: id('credit-posting'), tenantId: credit.tenantId, branchId: credit.branchId, date: credit.issueDate, reference: `AR-${credit.referenceNumber}`, status: 'posted', notes: `Automatic posting for customer credit note ${credit.referenceNumber}.`, lines, attachments: [], history: [], source: 'Customer credit note', sourceReference: credit.referenceNumber };
    journals.unshift(journal);
    if (invoice && invoiceIndex >= 0 && appliedAmount > 0) {
      const outstandingAmount = round(Math.max(0, invoice.outstandingAmount - appliedAmount));
      salesStore.replaceInvoice(invoiceIndex, { ...invoice, outstandingAmount, collectionStatus: outstandingAmount === 0 ? 'paid' : invoice.collectionStatus, status: outstandingAmount === 0 ? 'paid' : invoice.status, auditEntries: [...invoice.auditEntries, { id: id('audit'), actorId: actor.id, actorName: actor.name, action: 'Customer credit note applied', entityType: 'Sales Document', entityId: invoice.id, reference: invoice.referenceNumber, timestamp: now, remarks: `${credit.referenceNumber} · ${appliedAmount}`, tenantId: invoice.tenantId, branchId: invoice.branchId }], updatedAt: now });
    }
    salesStore.replaceCreditNote(creditIndex, { ...credit, status: 'posted', accountingStatus: 'posted', appliedAmount, unappliedAmount, postedAt: now, postedBy: actor.name, journalReference: journal.reference, approval: credit.approval, auditEntries: [...credit.auditEntries, { id: id('audit'), actorId: actor.id, actorName: actor.name, action: unappliedAmount > 0 ? 'Posted; unapplied customer credit created' : 'Posted and applied to invoice', entityType: 'Sales Document', entityId: credit.id, reference: credit.referenceNumber, timestamp: now, remarks: journal.reference, tenantId: credit.tenantId, branchId: credit.branchId }], updatedAt: now });
    audit({ ...scope, branchId: credit.branchId }, actor, 'Customer credit note posted', credit.referenceNumber, journal.reference);
    return { creditNote: salesStore.creditNotes()[creditIndex], journal };
  },
  refundCustomerCredit(scope: AccountingScope, actor: Actor, creditNoteId: string, accountId: string, permissions: readonly string[] = []) {
    if (!permissions.includes('*') && !permissions.includes('creditNote.refund')) throw new Error('You do not have permission to refund customer credits.');
    const creditIndex = salesStore.creditNotes().findIndex((row) => row.id === creditNoteId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (creditIndex < 0) throw new Error('Customer credit note not found.');
    const credit = salesStore.creditNotes()[creditIndex];
    if (credit.status !== 'posted' || credit.unappliedAmount <= 0) throw new Error('This credit note has no refundable customer credit.');
    const cashAccount = accounts.find((row) => row.id === accountId && row.tenantId === scope.tenantId && row.active && Boolean(row.cashKind));
    const customerCreditAccount = accounts.find((row) => row.tenantId === scope.tenantId && row.code === '2300' && row.active)?.id;
    if (!cashAccount || !customerCreditAccount) throw new Error('Select an active company cash or bank account.');
    const date = new Date().toISOString().slice(0, 10);
    assertOpenAccountingPeriod(scope.tenantId, date, 'refund this customer credit');
    const amount = credit.unappliedAmount;
    const lines: JournalLine[] = [{ accountId: customerCreditAccount, debit: amount, credit: 0 }, { accountId: cashAccount.id, debit: 0, credit: amount }];
    validateLines(lines, scope.tenantId);
    const reference = `REF-${credit.referenceNumber}`;
    journals.unshift({ id: id('credit-refund'), tenantId: credit.tenantId, branchId: credit.branchId, date, reference, status: 'posted', notes: `Refund of customer credit ${credit.referenceNumber}.`, lines, attachments: [], history: [], source: 'Customer credit refund', sourceReference: credit.referenceNumber });
    const now = new Date().toISOString();
    salesStore.replaceCreditNote(creditIndex, { ...credit, refundedAmount: round((credit.refundedAmount ?? 0) + amount), unappliedAmount: 0, auditEntries: [...credit.auditEntries, { id: id('audit'), actorId: actor.id, actorName: actor.name, action: 'Customer credit refunded', entityType: 'Sales Document', entityId: credit.id, reference: credit.referenceNumber, timestamp: now, remarks: `${reference} · ${amount}`, tenantId: credit.tenantId, branchId: credit.branchId }], updatedAt: now });
    audit({ ...scope, branchId: credit.branchId }, actor, 'Customer credit refunded', credit.referenceNumber, reference);
    return salesStore.creditNotes()[creditIndex];
  },
  reverseCreditNote(scope: AccountingScope, actor: Actor, creditNoteId: string, reason: string, permissions: readonly string[] = []) {
    if (!permissions.includes('*') && !permissions.includes('creditNote.void')) throw new Error('You do not have permission to reverse customer credit notes.');
    if (!reason.trim()) throw new Error('A reversal reason is required.');
    const creditIndex = salesStore.creditNotes().findIndex((row) => row.id === creditNoteId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (creditIndex < 0) throw new Error('Customer credit note not found.');
    const credit = salesStore.creditNotes()[creditIndex];
    if (credit.status !== 'posted') throw new Error('Only a posted customer credit note can be reversed.');
    if ((credit.refundedAmount ?? 0) > 0) throw new Error('Reverse the customer refund before reversing this credit note.');
    const source = journals.find((row) => row.tenantId === scope.tenantId && row.source === 'Customer credit note' && row.sourceReference === credit.referenceNumber && row.status === 'posted');
    if (!source) throw new Error('The posted credit-note journal is unavailable.');
    const date = new Date().toISOString().slice(0, 10);
    assertOpenAccountingPeriod(scope.tenantId, date, 'reverse this customer credit note');
    const reversal: Journal = { ...source, id: id('credit-reversal'), date, reference: `${source.reference}-REV`, status: 'posted', source: 'Customer credit note reversal', notes: `Reversal of ${credit.referenceNumber}: ${reason.trim()}`, lines: source.lines.map((line) => ({ ...line, debit: line.credit, credit: line.debit })), attachments: [], history: [] };
    journals.unshift(reversal);
    source.status = 'reversed';
    const invoiceIndex = credit.invoiceId ? salesStore.invoices().findIndex((row) => row.id === credit.invoiceId && row.tenantId === scope.tenantId && row.branchId === credit.branchId) : -1;
    if (invoiceIndex >= 0 && credit.appliedAmount > 0) {
      const invoice = salesStore.invoices()[invoiceIndex];
      const outstandingAmount = round(Math.min(invoice.totalAmount - invoice.paidAmount, invoice.outstandingAmount + credit.appliedAmount));
      salesStore.replaceInvoice(invoiceIndex, { ...invoice, outstandingAmount, status: invoice.paidAmount > 0 ? 'partially_paid' : 'posted', collectionStatus: invoice.paidAmount > 0 ? 'partially_paid' : 'open', updatedAt: new Date().toISOString() });
    }
    const now = new Date().toISOString();
    salesStore.replaceCreditNote(creditIndex, { ...credit, status: 'void', accountingStatus: 'reversed', appliedAmount: 0, unappliedAmount: 0, auditEntries: [...credit.auditEntries, { id: id('audit'), actorId: actor.id, actorName: actor.name, action: 'Posted customer credit note reversed', entityType: 'Sales Document', entityId: credit.id, reference: credit.referenceNumber, timestamp: now, remarks: reason.trim(), tenantId: credit.tenantId, branchId: credit.branchId }], updatedAt: now });
    audit({ ...scope, branchId: credit.branchId }, actor, 'Customer credit note reversed', credit.referenceNumber, reversal.reference);
    return { creditNote: salesStore.creditNotes()[creditIndex], journal: reversal };
  },
  vatReturns: (scope: AccountingScope, filters: Filters = {}) => vatReturns.filter((row) => row.tenantId === scope.tenantId && allowed(scope, row.branchId) && (!filters.branchId || row.branchId === filters.branchId) && (!filters.from || row.to >= filters.from) && (!filters.to || row.from <= filters.to)),
  prepareVatReturn(scope: AccountingScope, actor: Actor, input: { branchId: string; from: string; to: string }) {
    assertScope(scope, input.branchId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to) || Number.isNaN(Date.parse(input.from)) || Number.isNaN(Date.parse(input.to)) || input.from > input.to) throw new Error('Choose a valid return date range.');
    if (vatReturns.some((row) => row.tenantId === scope.tenantId && row.branchId === input.branchId && row.from === input.from && row.to === input.to)) throw new Error('A VAT return draft already exists for this branch and period.');
    const sources = this.taxPreview({ ...scope, branchId: input.branchId }, { branchId: input.branchId, from: input.from, to: input.to });
    const outputTax = round(sources.filter((row) => row.source === 'Sales invoice' || row.source === 'Customer credit note').reduce((sum, row) => sum + row.taxAmount, 0));
    const inputTax = round(sources.filter((row) => row.source === 'Purchase invoice').reduce((sum, row) => sum + row.taxAmount, 0));
    const row: VatReturnDraft = { id: id('vat'), tenantId: scope.tenantId, branchId: input.branchId, from: input.from, to: input.to, outputTax, inputTax, netTax: round(outputTax - inputTax), sourceCount: sources.length, status: 'draft', preparedAt: new Date().toISOString(), preparedBy: actor.name };
    vatReturns.unshift(row);
    audit({ ...scope, branchId: input.branchId }, actor, 'VAT return draft prepared', `${input.from}..${input.to}`);
    return row;
  },
  reviewVatReturn(scope: AccountingScope, actor: Actor, returnId: string) {
    const row = vatReturns.find((item) => item.id === returnId && item.tenantId === scope.tenantId && allowed(scope, item.branchId));
    if (!row || row.status !== 'draft') throw new Error('Only a visible draft return can be reviewed.');
    row.status = 'reviewed';
    audit({ ...scope, branchId: row.branchId }, actor, 'VAT return reviewed', `${row.from}..${row.to}`);
    return row;
  },
  withholdingRecords: (scope: AccountingScope, filters: Filters = {}) => visible(withholdingRecords, scope, filters),
  async addWithholding(scope: AccountingScope, actor: Actor, input: { branchId: string; invoiceId: string; date: string; reference: string; taxRateId: string; baseAmount: number; notes: string }) {
    assertScope(scope, input.branchId);
    const invoice = purchasingStore.invoices().find((row) => row.id === input.invoiceId && row.tenantId === scope.tenantId && row.branchId === input.branchId);
    const rate = (await getTenantTaxRates(scope.tenantId)).find((row) => row.id === input.taxRateId && row.type === 'withholding' && row.isActive && row.effectiveFrom <= input.date && (!row.effectiveTo || row.effectiveTo >= input.date));
    if (!invoice || !rate) throw new Error('Choose a visible purchase invoice and an active company WHT rate.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date)) || !input.reference.trim() || !Number.isFinite(input.baseAmount) || input.baseAmount <= 0 || input.baseAmount > invoice.totalAmount) throw new Error('Enter a valid date, reference and base amount within the invoice total.');
    if (withholdingRecords.some((row) => row.tenantId === scope.tenantId && row.reference === input.reference)) throw new Error('WHT reference already exists.');
    const row: WithholdingRecord = { id: id('wht'), tenantId: scope.tenantId, branchId: input.branchId, invoiceId: input.invoiceId, date: input.date, reference: input.reference.trim(), taxRateId: rate.id, taxCode: rate.code, baseAmount: round(input.baseAmount), rate: rate.percentage, amount: round(input.baseAmount * rate.percentage / 100), notes: input.notes.trim() };
    withholdingRecords.unshift(row);
    audit({ ...scope, branchId: input.branchId }, actor, 'WHT deduction prepared', row.reference);
    return row;
  },
  postingDefaults(tenantId: string): PostingDefault[] { return [...(postingDefaults.get(tenantId) ?? [])]; },
  savePostingDefault(scope: AccountingScope, actor: Actor, input: PostingDefault) {
    assertScope(scope, scope.branchId);
    if (!(['sales', 'purchase', 'pos', 'inventory', 'inventory_cogs', 'payroll'] as string[]).includes(input.source)) throw new Error('Unknown posting source.');
    if (input.debitAccountId === input.creditAccountId) throw new Error('Choose different debit and credit accounts.');
    for (const accountId of [input.debitAccountId, input.creditAccountId]) if (!accounts.some((account) => account.id === accountId && account.tenantId === scope.tenantId && account.active)) throw new Error('Choose active company accounts.');
    if (input.source === 'sales') {
      const receivable = accounts.find((account) => account.id === input.debitAccountId && account.tenantId === scope.tenantId && account.active && account.type === 'asset' && !account.cashKind);
      const revenue = accounts.find((account) => account.id === input.creditAccountId && account.tenantId === scope.tenantId && account.active && account.type === 'revenue');
      const tax = input.taxAccountId ? accounts.find((account) => account.id === input.taxAccountId && account.tenantId === scope.tenantId && account.active && account.type === 'liability') : undefined;
      if (!receivable || !revenue) throw new Error('Sales posting needs an active non-cash asset account for receivables and an active revenue account for sales.');
      if (input.taxAccountId && !tax) throw new Error('Choose an active company liability account for output tax.');
      if (input.taxAccountId && [input.debitAccountId, input.creditAccountId].includes(input.taxAccountId)) throw new Error('Choose a separate output tax account.');
    }
    const rows = postingDefaults.get(scope.tenantId) ?? [];
    postingDefaults.set(scope.tenantId, [...rows.filter((row) => row.source !== input.source), { ...input, note: input.note.trim() }]);
    audit(scope, actor, 'Posting default prepared', input.source);
  },
  cashFlow(scope: AccountingScope, filters: Filters = {}) {
    const cashAccounts = new Set(this.accounts(scope.tenantId).filter((row) => row.active && Boolean(row.cashKind)).map((row) => row.id));
    const lines = this.ledger(scope, filters).filter((row) => cashAccounts.has(row.accountId) && row.source !== 'Opening balance');
    const groups = { operating: 0, investing: 0, financing: 0, unclassified: 0 };
    const rows = lines.map((line) => {
      const journal = journals.find((row) => row.tenantId === scope.tenantId && row.reference === line.reference && row.branchId === line.branchId);
      const counterpart = journal?.lines.find((row) => !cashAccounts.has(row.accountId) && (row.debit > 0 || row.credit > 0));
      const account = accounts.find((row) => row.id === counterpart?.accountId && row.tenantId === scope.tenantId);
      const category = account?.cashFlowCategory ?? (account?.type === 'revenue' || account?.type === 'expense' ? 'operating' : 'unclassified');
      const amount = round(line.debit - line.credit);
      groups[category] = round(groups[category] + amount);
      return { ...line, category, amount };
    });
    return { rows, groups, net: round(rows.reduce((sum, row) => sum + row.amount, 0)) };
  },
  accounts: (tenantId: string) => accounts.filter((item) => item.tenantId === tenantId).sort((a, b) => a.code.localeCompare(b.code)),
  cashBankAccounts: (tenantId: string) => accounts.filter((item) => item.tenantId === tenantId && item.active && Boolean(item.cashKind)).sort((a, b) => a.code.localeCompare(b.code)),
  ensureSettlementBankAccount(tenantId: string, bankName: string, linkedAccountId?: string) {
    const linked = accounts.find((item) => item.id === linkedAccountId && item.tenantId === tenantId && item.type === 'asset');
    if (linked) {
      linked.active = true;
      linked.cashKind = 'bank';
      linked.cashFlowCategory = linked.cashFlowCategory ?? 'operating';
      return linked;
    }
    const existing = accounts.find((item) => item.tenantId === tenantId && item.type === 'asset' && item.cashKind === 'bank')
      ?? accounts.find((item) => item.tenantId === tenantId && item.type === 'asset' && item.code === '1200');
    if (existing) {
      existing.active = true;
      existing.cashKind = 'bank';
      existing.cashFlowCategory = existing.cashFlowCategory ?? 'operating';
      return existing;
    }
    const usedCodes = new Set(accounts.filter((item) => item.tenantId === tenantId).map((item) => item.code));
    let sequence = 1200;
    while (usedCodes.has(String(sequence))) sequence += 1;
    const item: Account = { id: id('acct-bank'), tenantId, code: String(sequence), name: `${bankName.trim()} - Main Bank`, type: 'asset', active: true, cashKind: 'bank', cashFlowCategory: 'operating' };
    accounts.unshift(item);
    return item;
  },
  saveAccount(scope: AccountingScope, actor: Actor, input: Omit<Account, 'id' | 'tenantId'> & { id?: string }) {
    assertScope(scope, scope.branchId);
    if (!input.code.trim() || !input.name.trim()) throw new Error('Account code and name are required.');
    if (accounts.some((item) => item.tenantId === scope.tenantId && item.code === input.code && item.id !== input.id)) throw new Error('Account code already exists.');
    if (input.parentId && !accounts.some((item) => item.id === input.parentId && item.tenantId === scope.tenantId)) throw new Error('Parent account is unavailable.');
    if (input.cashKind && input.type !== 'asset') throw new Error('Only asset accounts can be classified as cash or bank accounts.');
    const previous = accounts.find((item) => item.id === input.id && item.tenantId === scope.tenantId);
    if (previous?.active && !input.active) {
      const used = journals.some((row) => row.tenantId === scope.tenantId && row.lines.some((line) => line.accountId === previous.id))
        || openingBalances.some((row) => row.tenantId === scope.tenantId && row.accountId === previous.id)
        || settlementStore.records().some((row) => row.tenantId === scope.tenantId && row.accountId === previous.id)
        || expenses.some((row) => row.tenantId === scope.tenantId && row.accountId === previous.id)
        || bankLines.some((row) => row.tenantId === scope.tenantId && row.accountId === previous.id)
        || referenceRecords.some((row) => row.tenantId === scope.tenantId && row.accountId === previous.id)
        || [...(postingDefaults.get(scope.tenantId) ?? [])].some((row) => row.debitAccountId === previous.id || row.creditAccountId === previous.id || row.taxAccountId === previous.id);
      if (used) throw new Error('This account has transactions or posting mappings and cannot be deactivated.');
    }
    const item = { ...input, id: input.id ?? id('acct'), tenantId: scope.tenantId };
    accounts = [item, ...accounts.filter((existing) => existing.id !== item.id)];
    audit(scope, actor, input.id ? 'Account edited' : 'Account created', item.code);
    return item;
  },
  openingBalances: (scope: AccountingScope, filters: Filters = {}) => visible(openingBalances, scope, filters),
  saveOpeningBalance(scope: AccountingScope, actor: Actor, input: Omit<OpeningBalance, 'id' | 'tenantId' | 'history'> & { id?: string }) {
    assertScope(scope, input.branchId);
    assertOpenAccountingPeriod(scope.tenantId, input.date, input.id ? 'update an opening balance' : 'enter an opening balance');
    if (!accounts.some((item) => item.id === input.accountId && item.tenantId === scope.tenantId)) throw new Error('Please select an account.');
    if (!input.reference?.trim()) throw new Error('Please enter a reference.');
    if (!Number.isFinite(input.amount) || input.amount <= 0) throw new Error('Please enter a valid amount.');

    if (input.id) {
      const index = openingBalances.findIndex((row) => row.id === input.id && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
      if (index < 0) throw new Error('Opening balance not found in permitted branches.');
      const previous = openingBalances[index];
      const event = audit(scope, actor, 'Opening balance edited', input.reference);
      const item: OpeningBalance = {
        ...input,
        id: input.id,
        tenantId: scope.tenantId,
        history: [...(previous.history ?? []), event],
      };
      openingBalances[index] = item;
      return item;
    }

    const event = audit(scope, actor, 'Opening balance entered', input.reference);
    const item: OpeningBalance = { ...input, id: id('opening'), tenantId: scope.tenantId, history: [event] };
    openingBalances.unshift(item);
    return item;
  },
  addOpeningBalance(scope: AccountingScope, actor: Actor, input: Omit<OpeningBalance, 'id' | 'tenantId' | 'history'>) {
    return this.saveOpeningBalance(scope, actor, input);
  },
  deleteOpeningBalance(scope: AccountingScope, actor: Actor, id: string) {
    assertScope(scope, scope.branchId);
    const index = openingBalances.findIndex((row) => row.id === id && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (index < 0) throw new Error('Opening balance not found in permitted branches.');
    const item = openingBalances[index];
    assertOpenAccountingPeriod(scope.tenantId, item.date, 'delete an opening balance');
    audit(scope, actor, 'Opening balance deleted', item.reference);
    openingBalances.splice(index, 1);
    return item;
  },
  journals: (scope: AccountingScope, filters: Filters = {}) => visible(journals, scope, filters),
  availableBalance(scope: AccountingScope, accountId: string): number {
    const account = accounts.find((a) => a.id === accountId && a.tenantId === scope.tenantId);
    if (!account) return 0;
    const lines = this.ledger(scope).filter((row) => row.accountId === accountId);
    const net = lines.reduce((sum, row) => sum + row.debit - row.credit, 0);
    return round(net);
  },
  saveJournal(scope: AccountingScope, actor: Actor, input: Pick<Journal, 'branchId' | 'date' | 'reference' | 'notes' | 'lines' | 'attachments'> & { id?: string }) {
    assertScope(scope, input.branchId);
    if (!input.date || !input.reference.trim()) throw new Error('Date and reference are required.');
    assertOpenAccountingPeriod(scope.tenantId, input.date, 'save a journal');
    validateLines(input.lines, scope.tenantId, scope);
    const previous = journals.find((item) => item.id === input.id && item.tenantId === scope.tenantId && allowed(scope, item.branchId));
    if (input.id && (!previous || !['draft', 'rejected'].includes(previous.status))) throw new Error('Only draft or rejected journals can be edited.');
    const event = audit(scope, actor, input.id ? 'Journal edited' : 'Journal created', input.reference);
    const item: Journal = { ...input, id: input.id ?? id('jn'), tenantId: scope.tenantId, status: 'draft', history: [...(previous?.history ?? []), event], source: 'manual' };
    journals = [item, ...journals.filter((row) => row.id !== item.id)];
    return item;
  },
  prepareHandoffJournal(scope: AccountingScope, actor: Actor, source: string, sourceReference: string, input: Pick<Journal, 'date' | 'reference' | 'notes' | 'lines' | 'attachments'>) {
    const handoff = this.handoffs(scope).find((row) => row.source === source && (row.sourceKey ?? row.reference) === sourceReference);
    if (!handoff) throw new Error('Source record is unavailable in your permitted branches.');
    if (source === 'Stock movement') {
      const preview = stockAccountingService.previews(scope.tenantId, scope.permittedBranchIds).find((row) => row.movementId === sourceReference);
      if (!preview || preview.amount === null || preview.amount <= 0) throw new Error('A positive stock valuation is required before preparing this journal.');
    }
    if (journals.some((row) => row.tenantId === scope.tenantId && row.branchId === handoff.branchId && row.source === source && row.sourceReference === sourceReference && row.status !== 'reversed')) throw new Error('A journal has already been prepared for this source.');
    const journal = this.saveJournal({ ...scope, branchId: handoff.branchId }, actor, { ...input, branchId: handoff.branchId });
    journal.source = source;
    journal.sourceReference = sourceReference;
    audit({ ...scope, branchId: handoff.branchId }, actor, 'Source journal prepared', sourceReference, source);
    return journal;
  },
  changeJournalStatus(scope: AccountingScope, actor: Actor, journalId: string, status: JournalStatus, remarks = '') {
    const item = journals.find((row) => row.id === journalId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (!item) throw new Error('Journal not found.');
    const transitions: Record<JournalStatus, JournalStatus[]> = { draft: ['pending_approval'], pending_approval: ['approved', 'rejected'], approved: ['posted'], posted: ['reversed'], rejected: ['draft'], reversed: [] };
    if (!transitions[item.status].includes(status)) throw new Error('This journal status change is not allowed.');
    if (status === 'posted') { assertOpenAccountingPeriod(scope.tenantId, item.date, 'post this journal'); validateLines(item.lines, scope.tenantId); }
    if (status === 'reversed' && !remarks.trim()) throw new Error('Give a reason for reversal.');
    if (status === 'reversed') {
      const reversal: Journal = { ...item, id: id('reversal'), reference: `${item.reference}-REV`, date: new Date().toISOString().slice(0, 10), status: 'posted', source: 'reversal', notes: `Reversal of ${item.reference}: ${remarks}`, lines: item.lines.map((line) => ({ ...line, debit: line.credit, credit: line.debit })), attachments: [], history: [] };
      journals.unshift(reversal);
    }
    item.status = status;
    item.history.push(audit({ ...scope, branchId: item.branchId }, actor, `Journal ${status.replace('_', ' ')}`, item.reference, remarks));
    return item;
  },
  receivables: receivableRows,
  payables: payableRows,
  settlements: (scope: AccountingScope, filters: Filters = {}) => visible(settlementStore.records(), scope, filters),
  createSettlement(scope: AccountingScope, actor: Actor, input: Omit<Settlement, 'id' | 'tenantId' | 'reference'> & { reference?: string }) {
    assertScope(scope, input.branchId);
    assertOpenAccountingPeriod(scope.tenantId, input.date, 'record this settlement');
    const document = (input.kind === 'receipt' ? receivableRows(scope) : payableRows(scope)).find((row) => row.id === input.documentId && row.branchId === input.branchId);
    if (!document) throw new Error('Select a visible invoice.');
    if (input.kind === 'payment' && !['approved', 'partially_paid', 'overdue'].includes(document.status)) throw new Error('Only approved supplier invoices can be paid.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date))) throw new Error('Enter a valid payment date.');
    const documentAmount = input.documentAmount ?? input.amount;
    if (!Number.isFinite(input.amount) || input.amount <= 0 || !Number.isFinite(documentAmount) || documentAmount <= 0 || documentAmount > document.outstanding) throw new Error('Amount must be positive and cannot exceed the outstanding balance.');
    if (!accounts.some((row) => row.id === input.accountId && row.tenantId === scope.tenantId && row.type === 'asset' && row.active && Boolean(row.cashKind))) throw new Error('Select an active cash or bank account linked to Finance settings.');
    if (input.kind === 'payment') {
      const available = this.availableBalance(scope, input.accountId);
      if (input.amount > available) {
        throw new Error(`Insufficient balance: Transfer amount (${input.amount.toFixed(2)}) exceeds available balance (${available.toFixed(2)}).`);
      }
    }
    let receiptLines: JournalLine[] | undefined;
    if (input.kind === 'receipt') {
      if (!salesStore.invoices().some((row) => row.id === input.documentId && row.tenantId === scope.tenantId && row.branchId === input.branchId)) throw new Error('The customer invoice is unavailable.');
      const correctionJournal = journals.find((row) => row.tenantId === scope.tenantId && row.branchId === input.branchId && row.source === 'Sales invoice receivable correction' && row.sourceReference === document.reference && row.status === 'posted');
      const invoiceJournal = journals.find((row) => row.tenantId === scope.tenantId && row.branchId === input.branchId && row.source === 'Sales invoice' && row.sourceReference === document.reference && row.status === 'posted');
      const mappedAccountId = this.postingDefaults(scope.tenantId).find((row) => row.source === 'sales')?.debitAccountId;
      const receivableAccountId = correctionJournal?.lines.find((line) => line.debit > 0)?.accountId ?? invoiceJournal?.lines.find((line) => line.debit > 0)?.accountId ?? mappedAccountId;
      const receivableAccount = accounts.find((row) => row.id === receivableAccountId && row.tenantId === scope.tenantId && row.type === 'asset' && !row.cashKind && row.active);
      if (!receivableAccount && this.mispostedReceivableAccount(scope, input.documentId)) throw new Error('This invoice was posted to a cash or bank account. Correct its receivable posting before recording a receipt.');
      if (!receivableAccount) throw new Error('Select an active receivable account from this company\'s chart in Posting defaults before recording receipts.');
      receiptLines = [{ accountId: input.accountId, debit: input.amount, credit: 0 }, { accountId: receivableAccount.id, debit: 0, credit: input.amount }];
      validateLines(receiptLines, scope.tenantId);
    }
    const reference = tenantSettingsService.nextDocumentNumber(scope.tenantId, input.kind);
    const item = { ...input, reference, id: id(input.kind), tenantId: scope.tenantId };
    settlementStore.insert(item);
    if (input.kind === 'receipt') {
      const invoiceIndex = salesStore.invoices().findIndex((row) => row.id === input.documentId && row.tenantId === scope.tenantId && row.branchId === input.branchId);
      if (invoiceIndex < 0) throw new Error('The customer invoice is unavailable.');
      const invoice = salesStore.invoices()[invoiceIndex];
      const paidAmount = round(invoice.paidAmount + documentAmount);
      const outstandingAmount = round(Math.max(0, invoice.outstandingAmount - documentAmount));
      const now = new Date().toISOString();
      salesStore.replaceInvoice(invoiceIndex, {
        ...invoice,
        paidAmount,
        outstandingAmount,
        status: outstandingAmount === 0 ? 'paid' : 'partially_paid',
        collectionStatus: outstandingAmount === 0 ? 'paid' : 'partially_paid',
        auditEntries: [...invoice.auditEntries, {
          id: id('audit'), actorId: actor.id, actorName: actor.name,
          action: outstandingAmount === 0 ? 'Paid in full' : 'Partial customer receipt allocated',
          entityType: 'Sales Document', entityId: invoice.id, reference: invoice.referenceNumber,
          timestamp: now, remarks: reference, tenantId: invoice.tenantId, branchId: invoice.branchId,
        }],
        updatedAt: now,
      });
      journals.unshift({
        id: id('receipt-posting'), tenantId: scope.tenantId, branchId: input.branchId,
        date: input.date, reference: `GL-${reference}`, status: 'posted',
        notes: `Automatic customer receipt posting for ${invoice.referenceNumber}.`, lines: receiptLines!,
        attachments: [], history: [], source: 'Customer receipt', sourceReference: reference,
      });
    }
    audit(scope, actor, input.kind === 'receipt' ? 'Customer receipt recorded' : 'Supplier payment recorded', reference);
    return item;
  },
  expenses: (scope: AccountingScope, filters: Filters = {}) => visible(expenses, scope, filters),
  addExpense(scope: AccountingScope, actor: Actor, input: Omit<Expense, 'id' | 'tenantId' | 'history' | 'status'>) {
    assertScope(scope, input.branchId);
    assertOpenAccountingPeriod(scope.tenantId, input.date, 'submit this expense');
    if (!Number.isFinite(input.amount) || input.amount <= 0 || !input.category.trim() || !input.reference.trim()) throw new Error('Category, reference and a positive amount are required.');
    if (!accounts.some((row) => row.id === input.accountId && row.tenantId === scope.tenantId && row.type === 'expense')) throw new Error('Select an expense account.');
    if (input.costCenterId && !referenceRecords.some((row) => row.id === input.costCenterId && row.tenantId === scope.tenantId && row.branchId === input.branchId && row.category === 'cost-centers' && row.status === 'active')) throw new Error('Select an active cost center in this branch.');
    const event = audit(scope, actor, 'Expense submitted', input.reference);
    const item: Expense = { ...input, id: id('expense'), tenantId: scope.tenantId, status: 'submitted', history: [event] };
    expenses.unshift(item);
    return item;
  },
  changeExpenseStatus(scope: AccountingScope, actor: Actor, expenseId: string, status: Expense['status']) {
    const item = expenses.find((row) => row.id === expenseId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (!item || !({ submitted: ['approved', 'rejected'], approved: ['paid'], rejected: [], paid: [] } as Record<Expense['status'], Expense['status'][]>)[item.status].includes(status)) throw new Error('Expense status change is not allowed.');
    item.status = status;
    item.history.push(audit({ ...scope, branchId: item.branchId }, actor, `Expense ${status}`, item.reference));
    return item;
  },
  bankLines: (scope: AccountingScope, filters: Filters = {}) => visible(bankLines, scope, filters),
  matchBankLine(scope: AccountingScope, actor: Actor, lineId: string, settlementId: string) {
    const line = bankLines.find((row) => row.id === lineId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    const settlement = settlementStore.records().find((row) => row.id === settlementId && row.tenantId === scope.tenantId && row.branchId === line?.branchId);
    if (!line || line.status !== 'unmatched' || !settlement || settlement.accountId !== line.accountId || round(line.amount) !== round(settlement.kind === 'receipt' ? settlement.amount : -settlement.amount)) throw new Error('Match requires the same branch, bank account and amount.');
    if (bankLines.some((row) => row.matchedSettlementId === settlementId)) throw new Error('This ERP transaction is already matched.');
    line.matchedSettlementId = settlementId;
    line.status = 'matched';
    audit({ ...scope, branchId: line.branchId }, actor, 'Bank transaction matched', line.reference);
    return line;
  },
  finalizeBankLine(scope: AccountingScope, actor: Actor, lineId: string) {
    const line = bankLines.find((row) => row.id === lineId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
    if (!line || line.status !== 'matched') throw new Error('Match the transaction before finalizing.');
    line.status = 'finalized';
    audit({ ...scope, branchId: line.branchId }, actor, 'Bank transaction finalized', line.reference);
    return line;
  },
  ledger(scope: AccountingScope, filters: Filters = {}): LedgerRow[] {
    const rows: LedgerRow[] = [];
    for (const opening of visible(openingBalances, scope, filters)) rows.push({ ...opening, debit: opening.side === 'debit' ? opening.amount : 0, credit: opening.side === 'credit' ? opening.amount : 0, balance: 0, source: 'Opening balance' });
    for (const journal of visible(journals, scope, filters).filter((item) => item.status === 'posted' || item.status === 'reversed')) journal.lines.forEach((line, index) => rows.push({ id: `${journal.id}-${index}`, tenantId: journal.tenantId, branchId: journal.branchId, date: journal.date, reference: journal.reference, accountId: line.accountId, debit: line.debit, credit: line.credit, balance: 0, source: journal.source ?? 'Journal' }));
    const balances = new Map<string, number>();
    return rows.sort((a, b) => a.date.localeCompare(b.date)).map((row) => { const balance = round((balances.get(row.accountId) ?? 0) + row.debit - row.credit); balances.set(row.accountId, balance); return { ...row, balance }; });
  },
  trialBalance(scope: AccountingScope, filters: Filters = {}) {
    const lines = this.ledger(scope, filters);
    return this.accounts(scope.tenantId).map((account) => { const net = round(lines.filter((row) => row.accountId === account.id).reduce((sum, row) => sum + row.debit - row.credit, 0)); return { account, debit: Math.max(net, 0), credit: Math.max(-net, 0) }; });
  },
  dashboard(scope: AccountingScope, filters: Filters = {}) {
    const ar = receivableRows(scope, filters), ap = payableRows(scope, filters), trial = this.trialBalance(scope, filters);
    const total = (values: number[]) => round(values.reduce((sum, value) => sum + value, 0));
    return { receivables: total(ar.map((row) => row.outstanding)), payables: total(ap.map((row) => row.outstanding)), overdue: ar.filter((row) => row.outstanding > 0 && row.dueDate < new Date().toISOString().slice(0, 10)).length, cashBank: total(trial.filter((row) => Boolean(row.account.cashKind)).map((row) => row.debit - row.credit)), expenses: total(visible(expenses, scope, filters).map((row) => row.amount)), pendingApprovals: visible(journals, scope, filters).filter((row) => row.status === 'pending_approval').length + visible(expenses, scope, filters).filter((row) => row.status === 'submitted').length + visible(salesStore.creditNotes(), scope, filters).filter((row) => row.status === 'pending_approval').length };
  },
  referenceRecords: (scope: AccountingScope, category: string, filters: Filters = {}) => visible(referenceRecords, scope, filters).filter((row) => row.category === category),
  saveReferenceRecord(scope: AccountingScope, actor: Actor, input: Omit<ReferenceRecord, 'id' | 'tenantId'> & { id?: string }) {
    assertScope(scope, input.branchId);
    if (!input.name.trim() || !input.reference.trim()) throw new Error('Name and reference are required.');
    if (input.amount !== undefined && (!Number.isFinite(input.amount) || input.amount < 0)) throw new Error('Amount must be zero or greater.');
    const item = { ...input, id: input.id ?? id('record'), tenantId: scope.tenantId };
    referenceRecords = [item, ...referenceRecords.filter((row) => row.id !== item.id)];
    audit(scope, actor, input.id ? 'Record edited' : 'Record created', item.reference);
    return item;
  },
  audit: (scope: AccountingScope, filters: Filters = {}) => visible(auditEvents.map((event) => ({ ...event, date: event.at.slice(0, 10) })), scope, filters),
  handoffs(scope: AccountingScope): AccountingHandoff[] {
    const purchaseInvoices = visible(purchasingStore.invoices(), scope).map((row) => ({ source: 'Purchase invoice', reference: row.referenceNumber, branchId: row.branchId, amount: row.totalAmount, status: 'Pending mapping' }));
    const grns = visible(purchasingStore.receipts(), scope).map((row) => ({ source: 'GRN', reference: row.referenceNumber, branchId: row.branchId, amount: 0, status: 'Pending mapping' }));
    const inventory = stockAccountingService.previews(scope.tenantId, scope.permittedBranchIds).map((row) => ({ source: 'Stock movement', reference: row.reference, sourceKey: row.movementId, branchId: row.branchId, amount: row.amount ?? 0, status: row.review, stock: row }));
    const sales = visible(salesStore.invoices(), scope).filter((row) => postedInvoiceStatuses.includes(row.status) && !journals.some((journal) => journal.tenantId === row.tenantId && journal.branchId === row.branchId && journal.source === 'Sales invoice' && journal.sourceReference === row.referenceNumber && journal.status === 'posted')).map((row) => ({ source: 'Sales invoice', reference: row.referenceNumber, branchId: row.branchId, amount: row.totalAmount, status: 'Pending mapping' }));
    const pos = scope.permittedBranchIds.flatMap((branchId) => posSalesHandoff.accounting({ tenantId: scope.tenantId, branchId }).map((row) => ({ source: 'POS sale', reference: row.saleId, branchId, amount: row.salesAmount + row.taxAmount, status: 'Pending mapping' })));
    const payments = visible(settlementStore.records(), scope).filter((row) => !journals.some((journal) => journal.tenantId === row.tenantId && journal.branchId === row.branchId && journal.source === (row.kind === 'receipt' ? 'Customer receipt' : 'Supplier payment') && journal.sourceReference === row.reference && journal.status === 'posted')).map((row) => ({ source: row.kind === 'receipt' ? 'Customer receipt' : 'Supplier payment', reference: row.reference, branchId: row.branchId, amount: row.amount, status: 'Pending journal mapping' }));
    const approvedExpenses = visible(expenses, scope).filter((row) => row.status === 'approved' || row.status === 'paid').map((row) => ({ source: 'Expense', reference: row.reference, branchId: row.branchId, amount: row.amount, status: 'Pending journal mapping' }));
    const payroll = hrService.payrollHandoffs(scope).map((row) => ({ source: 'Payroll', reference: row.reference, branchId: row.branchId, amount: row.totalEmployerCost, status: 'Approved payroll financials awaiting journal review' }));
    const projectExpenses = projectService.expenseHandoffs(scope).map((row) => ({ source: 'Project expense', reference: row.id, branchId: row.branchId, amount: row.amount, status: 'Pending expense mapping' }));
    return [...sales, ...purchaseInvoices, ...grns, ...inventory, ...pos, ...payments, ...approvedExpenses, ...payroll, ...projectExpenses].map((row) => ({ ...row, sourceKey: 'sourceKey' in row ? String(row.sourceKey) : row.reference, stock: 'stock' in row ? row.stock as StockAccountingPreview : undefined }));
  },
  mappingPreviews(scope: AccountingScope, filters: Filters = {}) {
    const sourceType: Record<string, PostingSource> = { 'Sales invoice': 'sales', 'Purchase invoice': 'purchase', 'POS sale': 'pos', 'Stock movement': 'inventory', Payroll: 'payroll' };
    return this.handoffs(scope).filter((row) => !filters.branchId || row.branchId === filters.branchId).map((row) => {
      const source = row.stock?.effect === 'cogs' ? 'inventory_cogs' : sourceType[row.source];
      const mapping = source ? this.postingDefaults(scope.tenantId).find((item) => item.source === source) : undefined;
      const linkedJournal = journals.find((journal) => journal.tenantId === scope.tenantId && journal.branchId === row.branchId && journal.source === row.source && journal.sourceReference === row.sourceKey && journal.status !== 'reversed');
      let review = !source ? 'Outside posting defaults' : !mapping ? 'Choose draft accounts' : '';
      if (row.stock) review = row.stock.amount === null || row.stock.amount <= 0 ? row.stock.review : row.stock.effect === 'review' ? 'Choose accounting treatment' : mapping ? row.stock.review : 'Choose draft accounts';
      if (mapping && source === 'payroll') review = 'Gross pay and liabilities required';
      if (mapping && source === 'pos') review = 'Payment methods and tax split required';
      if (mapping && source === 'sales') { const invoice = salesStore.invoices().find((item) => item.tenantId === scope.tenantId && item.branchId === row.branchId && item.referenceNumber === row.reference); if (invoice?.taxAmount) review = 'Tax split required'; }
      if (mapping && source === 'purchase') { const invoice = purchasingStore.invoices().find((item) => item.tenantId === scope.tenantId && item.branchId === row.branchId && item.referenceNumber === row.reference); if (invoice?.taxAmount) review = 'Tax split required'; }
      return { ...row, debitAccount: mapping?.debitAccountId, creditAccount: mapping?.creditAccountId, review: linkedJournal ? `Journal ${linkedJournal.status.replace('_', ' ')}` : review || 'Draft pair ready for review', journalId: linkedJournal?.id };
    });
  },
  matching(scope: AccountingScope) {
    return visible(purchasingStore.invoices(), scope).map((invoice) => {
      const order = purchasingStore.orders().find((row) => row.id === invoice.purchaseOrderId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
      const receipt = purchasingStore.receipts().find((row) => row.id === invoice.grnId && row.tenantId === scope.tenantId && allowed(scope, row.branchId));
      const received = receipt?.items.reduce((sum, row) => sum + row.acceptedQuantity, 0) ?? 0;
      const invoiced = invoice.items.reduce((sum, row) => sum + row.quantity, 0);
      return { reference: invoice.referenceNumber, order: order?.referenceNumber ?? 'Missing', grn: receipt?.referenceNumber ?? 'Missing', received, invoiced, status: !order || !receipt ? 'Missing document' : received === invoiced ? 'Matched' : 'Quantity mismatch' };
    });
  },
  taxPreview(scope: AccountingScope, filters: Filters = {}) {
    const sales = visible(salesStore.invoices(), scope, filters).filter((row) => postedInvoiceStatuses.includes(row.status) && (!filters.from || row.invoiceDate >= filters.from) && (!filters.to || row.invoiceDate <= filters.to)).map((row) => ({ id: row.id, date: row.invoiceDate, reference: row.referenceNumber, source: 'Sales invoice', taxAmount: row.taxAmount }));
    const credits = visible(salesStore.creditNotes(), scope, filters).filter((row) => row.accountingStatus === 'posted' && (!filters.from || row.issueDate >= filters.from) && (!filters.to || row.issueDate <= filters.to)).map((row) => ({ id: row.id, date: row.issueDate, reference: row.referenceNumber, source: 'Customer credit note', taxAmount: -round(row.items.reduce((sum, line) => sum + line.taxAmount, 0)) }));
    const purchases = visible(purchasingStore.invoices(), scope, filters).filter((row) => (!filters.from || row.invoiceDate >= filters.from) && (!filters.to || row.invoiceDate <= filters.to)).map((row) => ({ id: row.id, date: row.invoiceDate, reference: row.referenceNumber, source: 'Purchase invoice', taxAmount: row.taxAmount }));
    return [...sales, ...credits, ...purchases];
  },
};

registerPeriodCloseHandler('general-ledger', {
  validate(tenantId, period) {
    const unposted = journals.filter(row => row.tenantId === tenantId && row.date >= period.startDate && row.date <= period.endDate && !['posted', 'reversed'].includes(row.status));
    const pendingExpenses = expenses.filter(row => row.tenantId === tenantId && row.date >= period.startDate && row.date <= period.endDate && ['submitted', 'approved'].includes(row.status));
    const postedSource = (source: string, sourceReference: string) => journals.some(row => row.tenantId === tenantId && row.source === source && row.sourceReference === sourceReference && ['posted', 'reversed'].includes(row.status));
    const unmappedSales = salesStore.invoices().filter(row => row.tenantId === tenantId && row.invoiceDate >= period.startDate && row.invoiceDate <= period.endDate && !['draft', 'rejected', 'void'].includes(row.status) && !postedSource('Sales invoice', row.referenceNumber));
    const unmappedPurchases = purchasingStore.invoices().filter(row => row.tenantId === tenantId && row.invoiceDate >= period.startDate && row.invoiceDate <= period.endDate && !['draft', 'rejected', 'cancelled'].includes(row.status) && !postedSource('Purchase invoice', row.referenceNumber));
    const unmappedSettlements = settlementStore.records().filter(row => row.tenantId === tenantId && row.date >= period.startDate && row.date <= period.endDate && !postedSource(row.kind === 'receipt' ? 'Customer receipt' : 'Supplier payment', row.reference));
    const pendingCredits = salesStore.creditNotes().filter(row => row.tenantId === tenantId && row.issueDate >= period.startDate && row.issueDate <= period.endDate && !['posted', 'void'].includes(row.status));
    const problems: string[] = [];
    if (unposted.length) problems.push(`${unposted.length} journal(s) are not posted or reversed.`);
    if (pendingExpenses.length) problems.push(`${pendingExpenses.length} expense(s) are not paid or rejected.`);
    if (unmappedSales.length) problems.push(`${unmappedSales.length} sales invoice(s) have no posted accounting journal.`);
    if (unmappedPurchases.length) problems.push(`${unmappedPurchases.length} purchase invoice(s) have no posted accounting journal.`);
    if (unmappedSettlements.length) problems.push(`${unmappedSettlements.length} settlement(s) have no posted accounting journal.`);
    if (pendingCredits.length) problems.push(`${pendingCredits.length} customer credit note(s) are not posted or void.`);
    return problems;
  },
  close(tenantId, period, yearEnd, fiscalRange) {
    const tenantAccounts = accounts.filter(row => row.tenantId === tenantId);
    const fiscalJournals = journals.filter(row => row.tenantId === tenantId && ['posted', 'reversed'].includes(row.status) && row.date >= fiscalRange.startDate && row.date <= period.endDate);
    const balances: Record<string, number> = {};
    for (const journal of fiscalJournals) {
      for (const line of journal.lines) balances[line.accountId] = round((balances[line.accountId] ?? 0) + line.debit - line.credit);
    }
    const netIncome = round(tenantAccounts.filter(row => row.type === 'revenue').reduce((sum, row) => sum - (balances[row.id] ?? 0), 0) - tenantAccounts.filter(row => row.type === 'expense').reduce((sum, row) => sum + (balances[row.id] ?? 0), 0));
    let rolloverReference: string | undefined;
    if (yearEnd) {
      rolloverReference = `YE-CLOSE-${period.endDate.slice(0, 4)}`;
      for (const branchId of new Set(fiscalJournals.map(row => row.branchId))) {
        const reference = `${rolloverReference}-${branchId}`;
        if (journals.some(row => row.tenantId === tenantId && row.reference === reference)) continue;
        const branchBalances: Record<string, number> = {};
        for (const journal of fiscalJournals.filter(row => row.branchId === branchId)) for (const line of journal.lines) branchBalances[line.accountId] = round((branchBalances[line.accountId] ?? 0) + line.debit - line.credit);
        const branchNetIncome = round(tenantAccounts.filter(row => row.type === 'revenue').reduce((sum, row) => sum - (branchBalances[row.id] ?? 0), 0) - tenantAccounts.filter(row => row.type === 'expense').reduce((sum, row) => sum + (branchBalances[row.id] ?? 0), 0));
        const lines: JournalLine[] = [];
        for (const account of tenantAccounts.filter(row => row.type === 'revenue' || row.type === 'expense')) {
          const balance = round(branchBalances[account.id] ?? 0);
          if (balance > 0) lines.push({ accountId: account.id, debit: 0, credit: balance });
          if (balance < 0) lines.push({ accountId: account.id, debit: -balance, credit: 0 });
        }
        const equity = tenantAccounts.find(row => row.type === 'equity' && row.active);
        if (lines.length && !equity) throw new Error('An active equity account is required for year-end rollover.');
        if (lines.length && equity) lines.push({ accountId: equity.id, debit: branchNetIncome < 0 ? -branchNetIncome : 0, credit: branchNetIncome > 0 ? branchNetIncome : 0 });
        if (lines.length) journals.unshift({ id: id('year-end'), tenantId, branchId, date: period.endDate, reference, status: 'posted', notes: `Automatic year-end rollover for ${fiscalRange.startDate} to ${fiscalRange.endDate}.`, lines, attachments: [], history: [], source: 'year_end_rollover' });
      }
    }
    return { checks: ['All journals are posted or reversed.', 'All expenses are paid or rejected.', 'Trial balance snapshot prepared.'], balances, netIncome, rolloverReference };
  },
  reopen(tenantId, period, snapshot) {
    if (!snapshot?.rolloverReference) return;
    const closingJournals = journals.filter(row => row.tenantId === tenantId && row.source === 'year_end_rollover' && row.reference.startsWith(`${snapshot.rolloverReference}-`));
    for (const closing of closingJournals) {
      const reference = `${closing.reference}-REV`;
      if (journals.some(row => row.tenantId === tenantId && row.reference === reference)) continue;
      journals.unshift({ ...closing, id: id('year-end-reversal'), reference, date: period.endDate, status: 'posted', source: 'year_end_reversal', notes: `Automatic reversal after unlocking ${period.name}.`, lines: closing.lines.map(line => ({ ...line, debit: line.credit, credit: line.debit })), attachments: [], history: [] });
    }
  },
});

// Backend persistence registration (see src/core/persistence).
registerMap('accounting.postingDefaults', postingDefaults);
registerList('accounting.vatReturns', () => vatReturns, (rows) => replaceArray(vatReturns, rows));
registerList('accounting.withholding', () => withholdingRecords, (rows) => replaceArray(withholdingRecords, rows));
registerList('accounting.accounts', () => accounts, (rows) => { accounts = rows.map((account) => ({ ...account, cashKind: account.cashKind ?? (account.code === '1100' ? 'cash' as const : account.code === '1200' ? 'bank' as const : undefined) })); });
registerList('accounting.journals', () => journals, (rows) => { journals = rows; });
registerList('accounting.expenses', () => expenses, (rows) => replaceArray(expenses, rows));
registerList('accounting.bankLines', () => bankLines, (rows) => replaceArray(bankLines, rows));
registerList('accounting.openingBalances', () => openingBalances, (rows) => replaceArray(openingBalances, rows));
registerList('accounting.referenceRecords', () => referenceRecords, (rows) => { referenceRecords = rows; });
registerList('accounting.audit', () => auditEvents, (rows) => replaceArray(auditEvents, rows));
