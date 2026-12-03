import { formatDateTime } from '@/shared/utils/formatters';
import { ModuleDashboardPage } from '@/features/dashboard/components/ModuleDashboard';
import { useState, type ReactNode } from 'react';
import { Building2, Calculator, CheckCircle2, Download, Eye, FileSpreadsheet, FileText, Landmark, Mail, Pencil, Plus, Printer, Receipt, Users, Wallet } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/core/auth/auth-context';
import { useBranch } from '@/core/branch/branch-context';
import { useTenant } from '@/core/tenant/tenant-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { TENANT_PERMISSIONS as P } from '@/core/permissions';
import { departmentService } from '@/features/settings/organization/services/departmentService';
import { designationService } from '@/features/settings/organization/services/designationService';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { useCompany } from '@/features/settings/company';
import { Button } from '@/shared/components/common/Button';
import { Card } from '@/shared/components/common/Card';
import { Modal } from '@/shared/components/common/Modal';
import { ConfirmDialog } from '@/shared/components/feedback/ConfirmDialog';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { DocumentManager } from '@/shared/components/documents/DocumentManager';
import { documentService } from '@/features/documents/documentService';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { Select } from '@/shared/components/forms/Select';
import { DatePicker } from '@/shared/components/forms/DatePicker';
import { downloadCsv } from '@/shared/utils/fileExport';
import { appToast } from '@/shared/utils/toast';
import { EmployeeForm, OperationForm, type EmployeeValues, type OperationKind, type OperationValues } from './HrForms';
import { hrService, type HrScope, type HrActor, type BiometricRow } from './hrService';
import { PayrollCommissionPanel, PayrollAccountingPanel } from './PayrollCommissionPanel';
import { PayslipDocumentModal, printPayslipHtml, type PayslipItem } from './components/PayslipDocumentModal';
import type { Employee } from './types/employee';

const labels: Record<string, string> = { dashboard: 'HR dashboard', employees: 'Employees', profile: 'Employee profile', documents: 'Employee documents', shifts: 'Shifts', roster: 'Roster', attendance: 'Attendance', biometric: 'Biometric import', corrections: 'Attendance corrections', leave: 'Leave management', holidays: 'Holidays', overtime: 'Overtime', payitems: 'Allowances & deductions', revisions: 'Salary revisions', loans: 'Employee loans', payroll: 'Payroll', payslips: 'Payslips', audit: 'HR audit history' };
type Row = { key: string; cells: ReactNode[] };
function Table({ headers, rows, empty = 'No records for these filters.' }: { headers: string[]; rows: Row[]; empty?: string }) { const [searchParams, setSearchParams] = useSearchParams(); const recordId = searchParams.get('record'); const visibleRows = recordId ? rows.filter(row => row.key === recordId) : rows; return <div className="glass-card overflow-hidden rounded-2xl"><div className="overflow-x-auto">{recordId && <Button variant="ghost" size="sm" onClick={() => { const next = new URLSearchParams(searchParams); next.delete('record'); setSearchParams(next); }}>Show all records</Button>}<table className="data-table"><thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead><tbody>{visibleRows.map((row) => <tr key={row.key}>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table>{!visibleRows.length && <p className="p-8 text-center text-sm text-slate-500">{empty}</p>}</div></div>; }
function Metric({ title, value }: { title: string; value: string }) { return <Card className="glass-card rounded-2xl p-5"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value}</p></Card>; }
function Status({ value }: { value: string }) {
  const positive = ['active', 'approved', 'present', 'paid', 'valid'].includes(value);
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
        positive ? 'bg-emerald-50 text-emerald-700' : 'bg-purple-50 text-[#6d28d9]'
      }`}
    >
      {value.replace(/_/g, ' ')}
    </span>
  );
}

function HrPageWorkspace({ section }: { section: string }) {
  const { id: employeeId } = useParams();
  const { tenantId, currentTenant } = useTenant(); const { branchId, branches } = useBranch(); const { user } = useAuth(); const { hasPermission, permissions } = usePermissions(); const { formatMoney } = useTenantCurrency(); const { company } = useCompany(); const client = useQueryClient();
  const [branchFilter, setBranchFilter] = useState(''); const [departmentFilter, setDepartmentFilter] = useState('');
  const [rosterView, setRosterView] = useState<'day' | 'week'>('week'); const [rosterDate, setRosterDate] = useState(new Date().toISOString().slice(0, 10));
  const [modal, setModal] = useState<OperationKind | 'employee' | null>(null); const [editing, setEditing] = useState<Employee | undefined>();
  const [viewingPayslip, setViewingPayslip] = useState<PayslipItem | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; action: () => unknown } | null>(null);
  const [biometricText, setBiometricText] = useState('employeeCode,date,checkIn,checkOut\nEMP-0001,2026-09-27,09:00,17:00');
  const [preview, setPreview] = useState<BiometricRow[]>([]);
  const scope: HrScope = { tenantId: tenantId ?? '', branchId: branchId ?? '', permittedBranchIds: branches.map((row) => row.id) };
  const actor: HrActor = { id: user?.id ?? 'unknown', name: user?.name ?? 'Unknown user' };
  const organization = useQuery({ queryKey: ['hr-organization', tenantId], queryFn: async () => ({ departments: await departmentService.getAllDepartments(tenantId!), designations: await designationService.getAllDesignations(tenantId!) }), enabled: Boolean(tenantId) });
  const query = useQuery({ queryKey: ['hr', section, tenantId, branchId, branchFilter, departmentFilter], queryFn: async () => { await new Promise((resolve) => setTimeout(resolve, 120)); return true; }, enabled: Boolean(tenantId && branchId) });
  const departments = organization.data?.departments ?? []; const designations = organization.data?.designations ?? [];
  const companyName = company?.name.trim() || currentTenant?.name || 'Company';
  const companyLogoUrl = company?.logoUrl?.trim() || undefined;
  const refresh = () => client.invalidateQueries({ queryKey: ['hr'] });
  const run = async (action: () => unknown | Promise<unknown>, success = 'Saved.') => { try { await action(); await refresh(); setModal(null); setConfirm(null); appToast.success(success); } catch (error) { appToast.error(error instanceof Error ? error.message : 'Unable to save HR record.'); } };
  const can = (permission: string) => hasPermission(permission);
  const workers = hrService.employees(scope, branchFilter || undefined).filter((row) => !departmentFilter || row.departmentId === departmentFilter);
  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? id;
  const workerName = (id: string) => { const row = hrService.employees(scope).find((item) => item.id === id); return row ? `${row.firstName} ${row.lastName}` : id; };
  const action = (title: string, operation: () => unknown) => setConfirm({ title, action: operation });
  const currentBranch = branchFilter || scope.branchId;
  const saveEmployee = (value: EmployeeValues) => run(() => hrService.saveEmployee(scope, actor, { ...value, id: editing?.id, salary: Number(value.salary), exitDate: value.exitDate || undefined, emergencyContactName: value.emergencyContactName || undefined, emergencyContactPhone: value.emergencyContactPhone || undefined, address: value.address || undefined, notes: value.notes || undefined }), 'Employee saved.');
  const saveOperation = (kind: OperationKind, value: OperationValues) => run(() => {
    switch (kind) {
      case 'shift': return hrService.saveShift(scope, actor, { branchId: currentBranch, name: value.name, start: value.start, end: value.end, breakMinutes: Number(value.breakMinutes), active: true });
      case 'roster': return hrService.assignShift(scope, actor, { branchId: currentBranch, employeeId: value.employeeId, date: value.date, shiftId: value.shiftId });
      case 'attendance': return hrService.recordAttendance(scope, actor, { branchId: hrService.employee(scope, value.employeeId).branchId, employeeId: value.employeeId, date: value.date, shiftId: value.shiftId || undefined, checkIn: value.checkIn, checkOut: value.checkOut, source: 'manual' });
      case 'correction': return hrService.requestCorrection(scope, actor, { attendanceId: value.attendanceId, requestedIn: value.requestedIn, requestedOut: value.requestedOut, reason: value.reason });
      case 'leave': return hrService.requestLeave(scope, actor, { employeeId: value.employeeId, typeId: value.typeId, startDate: value.startDate, endDate: value.endDate, reason: value.reason, attachment: value.attachment || undefined });
      case 'holiday': return hrService.addHoliday(scope, actor, { date: value.date, name: value.name, type: value.type as 'public' | 'company', branchId: branchFilter || undefined, active: true });
      case 'overtime': return hrService.requestOvertime(scope, actor, { employeeId: value.employeeId, date: value.date, hours: Number(value.hours) });
      case 'payitem': return hrService.addPayItem(scope, actor, { employeeId: value.employeeId, kind: value.kind as 'allowance' | 'deduction', name: value.name, amount: Number(value.amount) });
      case 'revision': return hrService.requestRevision(scope, actor, { employeeId: value.employeeId, effectiveDate: value.effectiveDate, amount: Number(value.amount) });
      case 'loan': return hrService.requestLoan(scope, actor, { employeeId: value.employeeId, type: value.type, amount: Number(value.amount), installments: Number(value.installments) });
      case 'payroll': return hrService.preparePayroll(scope, actor, value.period, currentBranch);
    }
  }, 'HR record saved.');
  const operation = (kind: OperationKind, text: string, permission: string) => can(permission) ? <Button onClick={() => setModal(kind)}>{text}</Button> : null;
  let body: ReactNode;

  if (section === 'employees') {
    const activeWorkers = workers.filter((w) => w.status === 'active').length;
    const uniqueDepartments = new Set(workers.map((w) => w.departmentId).filter(Boolean)).size;
    body = (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
              <Users size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Total Employees</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{workers.length}</p>
              <p className="mt-1 text-xs text-slate-500">In selected scope</p>
            </div>
          </div>
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
              <CheckCircle2 size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Active</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{activeWorkers}</p>
              <p className="mt-1 text-xs text-slate-500">Currently employed</p>
            </div>
          </div>
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
              <Building2 size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Departments</span>
              <p className="mt-1 text-2xl font-bold text-slate-900">{uniqueDepartments}</p>
              <p className="mt-1 text-xs text-slate-500">Represented teams</p>
            </div>
          </div>
        </div>
        <div className="flex justify-end">
          {can(P.HR.EMPLOYEES_CREATE) && (
            <Button
              variant="primary"
              className="rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-md shadow-purple-500/20 hover:from-[#7c3aed] hover:to-[#5b21b6]"
              leftIcon={<Plus size={16} />}
              onClick={() => { setEditing(undefined); setModal('employee'); }}
            >
              Add employee
            </Button>
          )}
        </div>
        <Table
          headers={['Code', 'Name', 'Role', 'Branch', 'Department', 'Designation', 'Status', 'Actions']}
          rows={workers.map((row) => ({
            key: row.id,
            cells: [
              <span className="inline-flex whitespace-nowrap rounded-lg bg-purple-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]">{row.employeeCode}</span>,
              <Link className="flex items-center gap-2.5 font-semibold text-slate-900 hover:text-[#6d28d9]" to={`/hr/employees/${row.id}`}>
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#7c3aed] text-[11px] font-bold text-white">
                  {row.firstName.charAt(0).toUpperCase()}
                </span>
                <span>{row.firstName} {row.lastName}</span>
              </Link>,
              row.roleName ?? 'Employee',
              branchName(row.branchId),
              row.departmentName,
              row.designationName,
              <Status value={row.status} />,
              can(P.HR.EMPLOYEES_EDIT) && !row.userId ? (
                <button
                  type="button"
                  title="Edit employee"
                  aria-label={`Edit ${row.firstName} ${row.lastName}`}
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-purple-200 hover:bg-purple-50 hover:text-[#6d28d9]"
                  onClick={() => { setEditing(row); setModal('employee'); }}
                >
                  <Pencil size={14} />
                </button>
              ) : row.userId ? (
                <span className="text-xs text-slate-500">Managed in Team &amp; Access</span>
              ) : '—',
            ],
          }))}
        />
      </div>
    );
  } else if (section === 'profile') {
    let worker: Employee | undefined; try { worker = hrService.employee(scope, employeeId ?? ''); } catch { /* unavailable */ }
    if (!worker) body = <ErrorState title="Employee unavailable" message="This employee is not in a permitted branch." />;
    else { const attendance = hrService.attendance(scope).filter((row) => row.employeeId === worker.id); const leave = hrService.leaves(scope).filter((row) => row.employeeId === worker.id); const payslips = hrService.payslips(scope).filter((row) => row.employeeId === worker.id); const history = hrService.audit(scope, worker.id); body = <div className="space-y-5"><div className="flex flex-wrap justify-between gap-3"><Link className="text-sm text-blue-700" to="/hr/employees">← Employees</Link>{can(P.HR.EMPLOYEES_EDIT) && <Button onClick={() => { setEditing(worker); setModal('employee'); }}>Edit employee</Button>}</div><div className="grid gap-4 lg:grid-cols-2"><Card><h2 className="font-semibold">Overview and job</h2><dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2"><dt>Code</dt><dd>{worker.employeeCode}</dd><dt>Name</dt><dd>{worker.firstName} {worker.lastName}</dd><dt>Department</dt><dd>{worker.departmentName}</dd><dt>Designation</dt><dd>{worker.designationName}</dd><dt>Branch</dt><dd>{worker.branchId}</dd><dt>Employment</dt><dd>{worker.employmentType}</dd><dt>Joined</dt><dd>{worker.dateOfJoining}</dd><dt>Status</dt><dd>{worker.status}</dd></dl></Card><Card><h2 className="font-semibold">Contact and emergency</h2><p className="mt-3 text-sm">{worker.email} · {worker.phone}</p><p className="mt-2 text-sm">{worker.address || 'No address recorded.'}</p><p className="mt-2 text-sm">Emergency: {worker.emergencyContactName || '—'} {worker.emergencyContactPhone || ''}</p><p className="mt-3 text-sm">Notes: {worker.notes || '—'}</p></Card></div><div className="grid gap-4 sm:grid-cols-3"><Metric title="Attendance records" value={String(attendance.length)} /><Metric title="Leave requests" value={String(leave.length)} />{can(P.HR.PAYROLL_VIEW) && <Metric title="Payslips" value={String(payslips.length)} />}</div><DocumentManager documents={hrService.documents(scope, worker.id)} canUpload={can(P.HR.DOCUMENTS_CREATE) && can(P.DOCUMENTS.UPLOAD)} canDownload={can(P.DOCUMENTS.DOWNLOAD)} onUpload={(file, metadata) => run(() => hrService.addDocument(scope, actor, worker.id, file, metadata.category, metadata.expiryDate || undefined, permissions), 'Document uploaded.')} onDownload={(document) => { try { const file = documentService.download(scope, permissions, actor, document.id); const link = window.document.createElement('a'); link.href = file.url; link.download = file.name; link.click(); } catch (error) { appToast.error(error instanceof Error ? error.message : 'Download unavailable.'); } }} /><Card><h2 className="mb-3 font-semibold">Activity</h2><Table headers={['Time', 'Action', 'Actor', 'Note']} rows={history.map((row) => ({ key: row.id, cells: [formatDateTime(row.at), row.action, row.actor, row.note || '—'] }))} /></Card></div>; }
  } else if (section === 'shifts') {
    const rows = hrService.shifts(scope, branchFilter || undefined);
    body = <><div className="mb-4 flex justify-end">{operation('shift', 'Add shift', P.HR.SHIFTS_CREATE)}</div><Table headers={['Name', 'Branch', 'Start', 'End', 'Break', 'Status', 'Action']} rows={rows.map((row) => ({ key: row.id, cells: [row.name, row.branchId, row.start, row.end, `${row.breakMinutes} min`, <Status value={row.active ? 'active' : 'inactive'} />, can(P.HR.SHIFTS_EDIT) ? <Button size="sm" variant="ghost" onClick={() => void run(() => hrService.saveShift(scope, actor, { ...row, active: !row.active }), 'Shift updated.')}>{row.active ? 'Deactivate' : 'Activate'}</Button> : '—'] }))} /></>;
  } else if (section === 'roster') {
    const rows = hrService.rosters(scope, branchFilter || undefined).filter((row) => { const difference = (Date.parse(`${row.date}T00:00:00Z`) - Date.parse(`${rosterDate}T00:00:00Z`)) / 86400000; return rosterView === 'day' ? difference === 0 : difference >= 0 && difference < 7; });
    body = <><div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div className="flex flex-wrap items-end gap-2"><label className="text-xs font-medium">Starting date<DatePicker className="mt-1" value={rosterDate} onChange={(event) => setRosterDate(event.target.value)} /></label><label className="text-xs font-medium">View<Select className="mt-1" value={rosterView} onChange={(event) => setRosterView(event.target.value as 'day' | 'week')} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: '7 days' }]} /></label></div>{operation('roster', 'Assign shift', P.HR.SHIFTS_EDIT)}</div><Table headers={['Date', 'Employee', 'Shift', 'Branch']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, workerName(row.employeeId), hrService.shifts(scope).find((shift) => shift.id === row.shiftId)?.name ?? row.shiftId, row.branchId] }))} /></>;
  } else if (section === 'attendance') {
    const rows = hrService.attendance(scope, branchFilter || undefined);
    const month = new Date().toISOString().slice(0, 7);
    const monthly = rows.filter((row) => row.date.startsWith(month));
    body = <><div className="mb-4 grid gap-3 sm:grid-cols-4"><Metric title="Present this month" value={String(monthly.filter((row) => ['present', 'late', 'early_leave'].includes(row.status)).length)} /><Metric title="Absent" value={String(monthly.filter((row) => row.status === 'absent').length)} /><Metric title="Late" value={String(monthly.filter((row) => row.status === 'late').length)} /><Metric title="Overtime hours" value={String(monthly.reduce((sum, row) => sum + row.overtimeHours, 0))} /></div><div className="mb-4 flex flex-wrap justify-end gap-2"><Link to="/hr/biometric"><Button variant="secondary">Biometric import</Button></Link>{operation('attendance', 'Manual entry', P.HR.ATTENDANCE_EDIT)}</div><Table headers={['Date', 'Employee', 'In', 'Out', 'Status', 'Overtime', 'Source']} rows={rows.map((row) => ({ key: row.id, cells: [row.date, workerName(row.employeeId), row.checkIn || '—', row.checkOut || '—', <Status value={row.status} />, row.overtimeHours, row.source] }))} /></>;
  } else if (section === 'biometric') {
    body = <><Card className="mb-4"><p className="text-sm text-slate-600">CSV mock import only. Device integration is not connected. Required columns: employeeCode,date,checkIn,checkOut.</p><label className="mt-3 block text-sm font-medium">CSV attendance data<textarea className="mt-2 min-h-32 w-full rounded-lg border border-slate-300 p-3 font-mono text-sm" value={biometricText} onChange={(event) => setBiometricText(event.target.value)} /></label><div className="mt-3 flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setPreview(hrService.biometricPreview(scope, biometricText))}>Preview & validate</Button>{can(P.HR.ATTENDANCE_EDIT) && <Button disabled={!preview.some((row) => row.status === 'valid')} onClick={() => void run(() => { const count = hrService.importBiometric(scope, actor, preview); setPreview([]); return count; }, 'Valid attendance rows imported.')}>Import valid rows</Button>}</div></Card><Table headers={['Row', 'Employee code', 'Date', 'In', 'Out', 'State', 'Exception']} rows={preview.map((row) => ({ key: String(row.row), cells: [row.row, row.employeeCode, row.date, row.checkIn, row.checkOut, <Status value={row.status} />, row.error || '—'] }))} /></>;
  } else if (section === 'corrections') {
    const rows = hrService.corrections(scope, branchFilter || undefined);
    body = <><div className="mb-4 flex justify-end">{operation('correction', 'Request correction', P.HR.ATTENDANCE_EDIT)}</div><Table headers={['Employee', 'Original', 'Requested', 'Reason', 'Status', 'Actions']} rows={rows.map((row) => { const original = hrService.attendance(scope).find((item) => item.id === row.attendanceId); return { key: row.id, cells: [workerName(row.employeeId), `${original?.checkIn ?? '—'}–${original?.checkOut ?? '—'}`, `${row.requestedIn}–${row.requestedOut}`, row.reason, <Status value={row.status} />, row.status === 'pending' && can(P.HR.ATTENDANCE_APPROVE) ? <div className="flex gap-2"><Button size="sm" onClick={() => action('Approve correction', () => hrService.decideCorrection(scope, actor, row.id, 'approved', 'Approved by HR'))}>Approve</Button><Button size="sm" variant="secondary" onClick={() => action('Reject correction', () => hrService.decideCorrection(scope, actor, row.id, 'rejected', 'Rejected by HR'))}>Reject</Button></div> : '—'] }; })} /></>;
  } else if (section === 'leave') {
    const rows = hrService.leaves(scope, branchFilter || undefined);
    body = <><div className="mb-4 flex justify-end">{operation('leave', 'Request leave', P.HR.LEAVE_CREATE)}</div><Table headers={['Employee', 'Type', 'Dates', 'Days', 'Reason', 'Status', 'Actions']} rows={rows.map((row) => ({ key: row.id, cells: [workerName(row.employeeId), hrService.leaveTypes(scope.tenantId).find((type) => type.id === row.typeId)?.name ?? row.typeId, `${row.startDate} to ${row.endDate}`, row.days, row.reason, <Status value={row.status} />, row.status === 'pending' && can(P.HR.LEAVE_APPROVE) ? <div className="flex gap-2"><Button size="sm" onClick={() => action('Approve leave', () => hrService.decideLeave(scope, actor, row.id, 'approved'))}>Approve</Button><Button size="sm" variant="secondary" onClick={() => action('Reject leave', () => hrService.decideLeave(scope, actor, row.id, 'rejected'))}>Reject</Button></div> : row.status === 'approved' && can(P.HR.LEAVE_EDIT) ? <Button size="sm" variant="ghost" onClick={() => action('Cancel leave', () => hrService.decideLeave(scope, actor, row.id, 'cancelled'))}>Cancel</Button> : '—'] }))} /><Card className="mt-4"><h2 className="font-semibold">Leave balances</h2><Table headers={['Employee', ...hrService.leaveTypes(scope.tenantId).map((type) => type.name)]} rows={workers.map((worker) => ({ key: worker.id, cells: [workerName(worker.id), ...hrService.leaveTypes(scope.tenantId).map((type) => hrService.leaveBalance(scope, worker.id, type.id))] }))} /></Card></>;
  } else if (section === 'holidays') {
    body = <><div className="mb-4 flex justify-end">{operation('holiday', 'Add holiday', P.HR.LEAVE_EDIT)}</div><Table headers={['Date', 'Holiday', 'Type', 'Applies to', 'Status']} rows={hrService.holidays(scope, branchFilter || undefined).map((row) => ({ key: row.id, cells: [row.date, row.name, row.type, row.branchId ?? 'All branches', <Status value={row.active ? 'active' : 'inactive'} />] }))} /></>;
  } else if (section === 'overtime') {
    body = <><div className="mb-4 flex justify-end">{operation('overtime', 'Request overtime', P.HR.OVERTIME_CREATE)}</div><Table headers={['Date', 'Employee', 'Hours', 'Status', 'Actions']} rows={hrService.overtime(scope, branchFilter || undefined).map((row) => ({ key: row.id, cells: [row.date, workerName(row.employeeId), row.hours, <Status value={row.status} />, row.status === 'pending' && can(P.HR.OVERTIME_APPROVE) ? <div className="flex gap-2"><Button size="sm" onClick={() => action('Approve overtime', () => hrService.decideOvertime(scope, actor, row.id, 'approved'))}>Approve</Button><Button size="sm" variant="secondary" onClick={() => action('Reject overtime', () => hrService.decideOvertime(scope, actor, row.id, 'rejected'))}>Reject</Button></div> : '—'] }))} /></>;
  } else if (section === 'payitems') {
    body = <><div className="mb-4 flex justify-end">{operation('payitem', 'Add pay item', P.HR.PAYROLL_EDIT)}</div><Table headers={['Employee', 'Type', 'Name', 'Amount', 'Status']} rows={hrService.payItems(scope, branchFilter || undefined).map((row) => ({ key: row.id, cells: [workerName(row.employeeId), row.kind, row.name, formatMoney(row.amount), <Status value={row.active ? 'active' : 'inactive'} />] }))} /></>;
  } else if (section === 'revisions') {
    body = <><div className="mb-4 flex justify-end">{operation('revision', 'Request revision', P.HR.PAYROLL_EDIT)}</div><Table headers={['Employee', 'Effective date', 'New salary', 'Status', 'Actions']} rows={hrService.revisions(scope, branchFilter || undefined).map((row) => ({ key: row.id, cells: [workerName(row.employeeId), row.effectiveDate, formatMoney(row.amount), <Status value={row.status} />, row.status === 'pending' && can(P.HR.PAYROLL_APPROVE) ? <div className="flex gap-2"><Button size="sm" onClick={() => action('Approve revision', () => hrService.decideRevision(scope, actor, row.id, 'approved'))}>Approve</Button><Button size="sm" variant="secondary" onClick={() => action('Reject revision', () => hrService.decideRevision(scope, actor, row.id, 'rejected'))}>Reject</Button></div> : '—'] }))} /></>;
  } else if (section === 'loans') {
    body = <><div className="mb-4 flex justify-end">{operation('loan', 'Request loan', P.HR.PAYROLL_EDIT)}</div><Table headers={['Employee', 'Type', 'Amount', 'Installments', 'Outstanding', 'Status', 'Actions']} rows={hrService.loans(scope, branchFilter || undefined).map((row) => ({ key: row.id, cells: [workerName(row.employeeId), row.type, formatMoney(row.amount), row.installments, formatMoney(row.outstanding), <Status value={row.status} />, row.status === 'pending' && can(P.HR.PAYROLL_APPROVE) ? <div className="flex gap-2"><Button size="sm" onClick={() => action('Approve loan', () => hrService.decideLoan(scope, actor, row.id, 'approved'))}>Approve</Button><Button size="sm" variant="secondary" onClick={() => action('Reject loan', () => hrService.decideLoan(scope, actor, row.id, 'rejected'))}>Reject</Button></div> : '—'] }))} /></>;
  } else if (section === 'payroll') {
    const payrolls = hrService.payrolls(scope, branchFilter || undefined);
    const totalNetPay = payrolls.reduce((sum, batch) => sum + batch.lines.reduce((lineSum, line) => lineSum + line.net, 0), 0);
    const handoffCount = hrService.payrollHandoffs(scope).length;
    const inputReviewLines = payrolls.flatMap((batch) => batch.lines.map((line) => ({ batch, line })));
    body = (
      <>
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Payroll Batches</p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">{payrolls.length}</p>
            </div>
          </div>
          <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Total Net Pay</p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">{formatMoney(totalNetPay)}</p>
            </div>
          </div>
          <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Approved Handoffs</p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">{handoffCount}</p>
            </div>
          </div>
        </div>

        <div className="mb-4 flex justify-end">{operation('payroll', 'Prepare payroll', P.HR.PAYROLL_PROCESS)}</div>

        <Table
          headers={['Period', 'Branch', 'Employees', 'Gross', 'Net', 'Status', 'Actions']}
          rows={payrolls.map((row) => ({
            key: row.id,
            cells: [
              <span className="inline-flex rounded-lg bg-[#f3e8ff] px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9]">{row.period}</span>,
              <span className="font-medium text-slate-800">{branchName(row.branchId)}</span>,
              <span className="font-medium text-slate-700">{row.lines.length}</span>,
              <span className="tabular-nums text-slate-700">{formatMoney(row.lines.reduce((sum, line) => sum + line.gross, 0))}</span>,
              <span className="font-semibold tabular-nums text-slate-900">{formatMoney(row.lines.reduce((sum, line) => sum + line.net, 0))}</span>,
              <Status value={row.status} />,
              row.status === 'draft' && can(P.HR.PAYROLL_PROCESS) ? (
                <Button size="sm" onClick={() => action('Submit payroll for review', () => hrService.changePayrollStatus(scope, actor, row.id, 'review'))}>Review</Button>
              ) : row.status === 'review' && can(P.HR.PAYROLL_APPROVE) ? (
                <Button size="sm" onClick={() => action('Approve payroll', () => hrService.changePayrollStatus(scope, actor, row.id, 'approved'))}>Approve</Button>
              ) : (
                '—'
              ),
            ],
          }))}
        />

        <div className="glass-card mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Landmark className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Accounting handoff</h2>
              <p className="text-sm text-slate-500">
                <span className="font-semibold text-slate-800">{handoffCount}</span> approved payroll batch(es) await accounting mapping. No journals are posted automatically.
              </p>
            </div>
          </div>
          <span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
            {handoffCount} pending mapping
          </span>
        </div>

        <div className="glass-card mt-5 overflow-hidden rounded-2xl">
          <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f3e8ff] text-[#6d28d9]">
              <Calculator className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Payroll input review</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                EPF and ETF use base pay plus allowances and commission. Overtime is excluded. Employee EPF (8%) reduces net pay; employer EPF (12%) and ETF (3%) are company costs.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  {['Period', 'Employee', 'Base', 'Allowances', 'Overtime', 'Commission', 'EPF/ETF base', 'Employee EPF 8%', 'Employer EPF 12%', 'Employer ETF 3%', 'Other deductions', 'Loan recovery', 'Net'].map((header) => (
                    <th key={header} scope="col" className="whitespace-nowrap">{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {inputReviewLines.map(({ batch, line }) => (
                  <tr key={`${batch.id}-${line.employeeId}`}>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex rounded-lg bg-[#f3e8ff] px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9]">{batch.period}</span>
                    </td>
                    <td className="whitespace-nowrap font-semibold text-slate-900">{workerName(line.employeeId)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.base)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.allowance)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.overtime)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.commission)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.contributionBase)}</td>
                    <td className="whitespace-nowrap tabular-nums text-rose-600">{formatMoney(line.employeeEpf)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.employerEpf)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.employerEtf)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.deduction)}</td>
                    <td className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(line.loanRecovery)}</td>
                    <td className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{formatMoney(line.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!inputReviewLines.length && <p className="p-8 text-center text-sm text-slate-500">No records for these filters.</p>}
          </div>
        </div>
      </>
    );
  } else if (section === 'payslips') {
    const rows = hrService.payslips(scope, branchFilter || undefined, departmentFilter || undefined);
    const totalGross = rows.reduce((sum, row) => sum + row.gross, 0);
    const totalNet = rows.reduce((sum, row) => sum + row.net, 0);
    const handleShareEmail = (slip: PayslipItem, worker?: Employee) => {
      try {
        const emp = worker || hrService.employees(scope).find((e) => e.id === slip.employeeId);
        hrService.sendPayslipEmail(scope, actor, slip.id);
        appToast.success(`Payslip for ${emp?.firstName ?? ''} ${emp?.lastName ?? ''} sent to ${emp?.email ?? 'employee email'}.`);
        refresh();
      } catch (err) {
        appToast.error(err instanceof Error ? err.message : 'Failed to send payslip email.');
      }
    };
    body = (
      <>
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Payslips Generated</p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">{rows.length}</p>
            </div>
          </div>
          <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Total Gross Pay</p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">{formatMoney(totalGross)}</p>
            </div>
          </div>
          <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Total Net Pay</p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">{formatMoney(totalNet)}</p>
            </div>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">
            Generated employee payslips with full salary, allowances, deductions, statutory contributions and net salary.
          </p>
          <div className="flex gap-2">
            {can(P.HR.PAYSLIPS_EXPORT) && (
              <Button
                variant="secondary"
                className="inline-flex items-center gap-1.5 rounded-xl border-slate-200 bg-white font-semibold text-slate-700 shadow-xs hover:border-[#c4b5fd] hover:text-[#6d28d9]"
                onClick={() =>
                  downloadCsv(
                    'payslips.csv',
                    [
                      { header: 'Employee', value: (row: typeof rows[number]) => workerName(row.employeeId) },
                      { header: 'Code', value: (row: typeof rows[number]) => hrService.employees(scope).find((e) => e.id === row.employeeId)?.employeeCode ?? '' },
                      { header: 'Period', value: (row: typeof rows[number]) => row.period },
                      { header: 'Base Salary', value: (row: typeof rows[number]) => row.base },
                      { header: 'Allowances', value: (row: typeof rows[number]) => row.allowance },
                      { header: 'Gross', value: (row: typeof rows[number]) => row.gross },
                      { header: 'EPF/ETF base', value: (row: typeof rows[number]) => row.contributionBase },
                      { header: 'Employee EPF 8%', value: (row: typeof rows[number]) => row.employeeEpf },
                      { header: 'Employer EPF 12%', value: (row: typeof rows[number]) => row.employerEpf },
                      { header: 'Employer ETF 3%', value: (row: typeof rows[number]) => row.employerEtf },
                      { header: 'Other deductions', value: (row: typeof rows[number]) => row.deduction },
                      { header: 'Loan recovery', value: (row: typeof rows[number]) => row.loanRecovery },
                      { header: 'Net', value: (row: typeof rows[number]) => row.net },
                    ],
                    rows
                  )
                }
              >
                <Download className="h-4 w-4" />
                Export CSV
              </Button>
            )}
          </div>
        </div>
        <Table
          headers={[
            'Employee',
            'Code',
            'Period',
            'Base Salary',
            'Allowances',
            'Gross',
            'Employee EPF 8%',
            'Deductions',
            'Net Salary',
            'Status',
            'Actions',
          ]}
          rows={rows.map((row) => {
            const worker = hrService.employees(scope).find((e) => e.id === row.employeeId);
            const displayName = workerName(row.employeeId);
            const initial = displayName.charAt(0).toUpperCase();
            return {
              key: row.id,
              cells: [
                <div className="flex items-center gap-3 whitespace-nowrap">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f3e8ff] text-xs font-bold text-[#6d28d9]">
                    {initial}
                  </div>
                  <div>
                    <div className="font-semibold text-slate-900">{displayName}</div>
                    <div className="text-xs text-slate-500">{worker?.email || '—'}</div>
                  </div>
                </div>,
                <span className="inline-flex whitespace-nowrap rounded-lg bg-[#f3e8ff] px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9]">
                  {worker?.employeeCode ?? '—'}
                </span>,
                <span className="inline-flex whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-700">
                  {row.period}
                </span>,
                <span className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(row.base)}</span>,
                <span className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(row.allowance)}</span>,
                <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{formatMoney(row.gross)}</span>,
                <span className="whitespace-nowrap tabular-nums text-rose-600">{formatMoney(row.employeeEpf)}</span>,
                <span className="whitespace-nowrap tabular-nums text-slate-700">{formatMoney(row.deduction + row.loanRecovery)}</span>,
                <span className="whitespace-nowrap font-bold tabular-nums text-[#6d28d9]">{formatMoney(row.net)}</span>,
                <Status value={row.status} />,
                <div className="flex items-center gap-1 whitespace-nowrap">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-8 px-2.5"
                    onClick={() => setViewingPayslip(row)}
                    title="View payslip"
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-8 px-2.5"
                    onClick={() =>
                      printPayslipHtml({
                        payslip: row,
                        employee: worker,
                        companyName,
                        companyLogoUrl,
                        formatMoney,
                      })
                    }
                    title="Print payslip"
                  >
                    <Printer className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2.5 text-[#6d28d9] hover:bg-[#f3e8ff]"
                    onClick={() => handleShareEmail(row, worker)}
                    title={`Send payslip to ${worker?.email || 'employee'}`}
                  >
                    <Mail className="h-3.5 w-3.5" />
                  </Button>
                </div>,
              ],
            };
          })}
        />
        <PayslipDocumentModal
          isOpen={Boolean(viewingPayslip)}
          onClose={() => setViewingPayslip(null)}
          payslip={viewingPayslip}
          employee={viewingPayslip ? hrService.employees(scope).find((e) => e.id === viewingPayslip.employeeId) : undefined}
          companyName={companyName}
          companyLogoUrl={companyLogoUrl}
          formatMoney={formatMoney}
          onShareEmail={(slip, worker) => handleShareEmail(slip, worker)}
        />
      </>
    );
  } else if (section === 'audit') {
    body = <Table headers={['Time', 'Employee', 'Action', 'Reference', 'Actor', 'Note']} rows={hrService.audit(scope).map((row) => ({ key: row.id, cells: [formatDateTime(row.at), row.employeeId ? workerName(row.employeeId) : '—', row.action, row.reference, row.actor, row.note || '—'] }))} />;
  } else {
    body = <Card>HR view unavailable.</Card>;
  }

  return <PageContainer><PageHeader title={labels[section] ?? 'HR Core'} description="Company HR records in permitted branches. Payroll uses Sri Lankan EPF and ETF rates." /><div className="glass-card mb-6 grid gap-4 rounded-2xl p-4 sm:grid-cols-2"><label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Branch<Select className="mt-1.5" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)} options={[{ value: '', label: 'All permitted branches' }, ...branches.map((row) => ({ value: row.id, label: row.name }))]} /></label><label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Department<Select className="mt-1.5" value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)} options={[{ value: '', label: 'All departments' }, ...departments.map((row) => ({ value: row.id, label: row.name }))]} /></label></div>{query.isLoading || organization.isLoading ? <Card role="status">Loading HR data…</Card> : query.isError || organization.isError ? <ErrorState title="Unable to load HR data" message="Try again." onRetry={() => { void query.refetch(); void organization.refetch(); }} /> : body}{section === 'payroll' && <><PayrollCommissionPanel scope={scope} actor={actor} branchId={currentBranch} canPrepare={can(P.HR.PAYROLL_PROCESS)} canApprove={can(P.HR.PAYROLL_APPROVE)} money={formatMoney} /><PayrollAccountingPanel scope={scope} branchId={branchFilter || undefined} money={formatMoney} branchName={branchName} /></>}<Modal isOpen={Boolean(modal)} title={modal === 'employee' ? editing ? 'Edit employee' : 'Add employee' : `New ${modal ?? 'HR record'}`} onClose={() => setModal(null)} maxWidth="820px">{modal === 'employee' && <EmployeeForm initial={editing} branches={branches} departments={departments} designations={designations} employees={hrService.employees(scope)} onSave={saveEmployee} onCancel={() => setModal(null)} />}{modal && modal !== 'employee' && <OperationForm kind={modal} employees={modal === 'roster' ? workers.filter((row) => row.branchId === currentBranch) : workers} shifts={hrService.shifts(scope, currentBranch)} rosters={hrService.rosters(scope, currentBranch)} leaveTypes={hrService.leaveTypes(scope.tenantId)} attendance={hrService.attendance(scope, currentBranch)} onSave={(value) => saveOperation(modal, value)} onCancel={() => setModal(null)} />}</Modal><ConfirmDialog isOpen={Boolean(confirm)} title={confirm?.title ?? ''} message={`${confirm?.title ?? 'Confirm this action'}?`} onCancel={() => setConfirm(null)} onConfirm={() => { if (confirm) void run(confirm.action, 'HR status updated.'); }} /></PageContainer>;
}

export function HrPage(props: { section: string }) {
  return props.section === 'dashboard' ? <ModuleDashboardPage module="hr" showWorkflow={false} /> : <HrPageWorkspace {...props} />;
}
