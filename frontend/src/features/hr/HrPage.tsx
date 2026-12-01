import { formatDateTime } from '@/shared/utils/formatters';
import { ModuleDashboardPage } from '@/features/dashboard/components/ModuleDashboard';
import { useState, type ReactNode } from 'react';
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
function Table({ headers, rows, empty = 'No records for these filters.' }: { headers: string[]; rows: Row[]; empty?: string }) { const [searchParams, setSearchParams] = useSearchParams(); const recordId = searchParams.get('record'); const visibleRows = recordId ? rows.filter(row => row.key === recordId) : rows; return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">{recordId && <Button variant="ghost" size="sm" onClick={() => { const next = new URLSearchParams(searchParams); next.delete('record'); setSearchParams(next); }}>Show all records</Button>}<table className="min-w-full divide-y divide-slate-200 text-left text-sm"><thead className="bg-slate-50"><tr>{headers.map((header) => <th key={header} scope="col" className="whitespace-nowrap px-4 py-3 font-semibold text-slate-700">{header}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{visibleRows.map((row) => <tr key={row.key}>{row.cells.map((cell, index) => <td key={index} className="whitespace-nowrap px-4 py-3 text-slate-700">{cell}</td>)}</tr>)}</tbody></table>{!visibleRows.length && <p className="p-8 text-center text-sm text-slate-500">{empty}</p>}</div>; }
function Metric({ title, value }: { title: string; value: string }) { return <Card><p className="text-sm text-slate-500">{title}</p><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></Card>; }
function Status({ value }: { value: string }) { return <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium capitalize text-slate-700">{value.replace(/_/g, ' ')}</span>; }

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
    body = <><div className="mb-4 flex justify-end">{can(P.HR.EMPLOYEES_CREATE) && <Button onClick={() => { setEditing(undefined); setModal('employee'); }}>Add employee</Button>}</div><Table headers={['Code', 'Name', 'Role', 'Branch', 'Department', 'Designation', 'Status', 'Actions']} rows={workers.map((row) => ({ key: row.id, cells: [row.employeeCode, <Link className="font-medium text-blue-700" to={`/hr/employees/${row.id}`}>{row.firstName} {row.lastName}</Link>, row.roleName ?? 'Employee', row.branchId, row.departmentName, row.designationName, <Status value={row.status} />, can(P.HR.EMPLOYEES_EDIT) && !row.userId ? <Button variant="ghost" size="sm" onClick={() => { setEditing(row); setModal('employee'); }}>Edit</Button> : row.userId ? 'Managed in Team & Access' : '—'] }))} /></>;
  } else if (section === 'profile') {
    let worker: Employee | undefined; try { worker = hrService.employee(scope, employeeId ?? ''); } catch { /* unavailable */ }
    if (!worker) body = <ErrorState title="Employee unavailable" message="This employee is not in a permitted branch." />;
    else { const attendance = hrService.attendance(scope).filter((row) => row.employeeId === worker.id); const leave = hrService.leaves(scope).filter((row) => row.employeeId === worker.id); const payslips = hrService.payslips(scope).filter((row) => row.employeeId === worker.id); const history = hrService.audit(scope, worker.id); body = <div className="space-y-5"><div className="flex flex-wrap justify-between gap-3"><Link className="text-sm text-blue-700" to="/hr/employees">← Employees</Link>{can(P.HR.EMPLOYEES_EDIT) && <Button onClick={() => { setEditing(worker); setModal('employee'); }}>Edit employee</Button>}</div><div className="grid gap-4 lg:grid-cols-2"><Card><h2 className="font-semibold">Overview and job</h2><dl className="mt-3 grid grid-cols-2 gap-3 text-sm"><dt>Code</dt><dd>{worker.employeeCode}</dd><dt>Name</dt><dd>{worker.firstName} {worker.lastName}</dd><dt>Department</dt><dd>{worker.departmentName}</dd><dt>Designation</dt><dd>{worker.designationName}</dd><dt>Branch</dt><dd>{worker.branchId}</dd><dt>Employment</dt><dd>{worker.employmentType}</dd><dt>Joined</dt><dd>{worker.dateOfJoining}</dd><dt>Status</dt><dd>{worker.status}</dd></dl></Card><Card><h2 className="font-semibold">Contact and emergency</h2><p className="mt-3 text-sm">{worker.email} · {worker.phone}</p><p className="mt-2 text-sm">{worker.address || 'No address recorded.'}</p><p className="mt-2 text-sm">Emergency: {worker.emergencyContactName || '—'} {worker.emergencyContactPhone || ''}</p><p className="mt-3 text-sm">Notes: {worker.notes || '—'}</p></Card></div><div className="grid gap-4 sm:grid-cols-3"><Metric title="Attendance records" value={String(attendance.length)} /><Metric title="Leave requests" value={String(leave.length)} />{can(P.HR.PAYROLL_VIEW) && <Metric title="Payslips" value={String(payslips.length)} />}</div><DocumentManager documents={hrService.documents(scope, worker.id)} canUpload={can(P.HR.DOCUMENTS_CREATE) && can(P.DOCUMENTS.UPLOAD)} canDownload={can(P.DOCUMENTS.DOWNLOAD)} onUpload={(file, metadata) => run(() => hrService.addDocument(scope, actor, worker.id, file, metadata.category, metadata.expiryDate || undefined, permissions), 'Document uploaded.')} onDownload={(document) => { try { const file = documentService.download(scope, permissions, actor, document.id); const link = window.document.createElement('a'); link.href = file.url; link.download = file.name; link.click(); } catch (error) { appToast.error(error instanceof Error ? error.message : 'Download unavailable.'); } }} /><Card><h2 className="mb-3 font-semibold">Activity</h2><Table headers={['Time', 'Action', 'Actor', 'Note']} rows={history.map((row) => ({ key: row.id, cells: [formatDateTime(row.at), row.action, row.actor, row.note || '—'] }))} /></Card></div>; }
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
    body = <><div className="mb-4 flex justify-end">{operation('payroll', 'Prepare payroll', P.HR.PAYROLL_PROCESS)}</div><Table headers={['Period', 'Branch', 'Employees', 'Gross', 'Net', 'Status', 'Actions']} rows={hrService.payrolls(scope, branchFilter || undefined).map((row) => ({ key: row.id, cells: [row.period, row.branchId, row.lines.length, formatMoney(row.lines.reduce((sum, line) => sum + line.gross, 0)), formatMoney(row.lines.reduce((sum, line) => sum + line.net, 0)), <Status value={row.status} />, row.status === 'draft' && can(P.HR.PAYROLL_PROCESS) ? <Button size="sm" onClick={() => action('Submit payroll for review', () => hrService.changePayrollStatus(scope, actor, row.id, 'review'))}>Review</Button> : row.status === 'review' && can(P.HR.PAYROLL_APPROVE) ? <Button size="sm" onClick={() => action('Approve payroll', () => hrService.changePayrollStatus(scope, actor, row.id, 'approved'))}>Approve</Button> : '—'] }))} /><Card className="mt-4"><h2 className="font-semibold">Accounting handoff</h2><p className="mt-2 text-sm">{hrService.payrollHandoffs(scope).length} approved payroll batch(es) await accounting mapping. No journals are posted automatically.</p></Card></>;
    body = <>{body}<Card className="mt-4"><h2 className="mb-3 font-semibold">Payroll input review</h2><p className="mb-3 text-sm text-slate-600">EPF and ETF use base pay plus allowances and commission. Overtime is excluded. Employee EPF (8%) reduces net pay; employer EPF (12%) and ETF (3%) are company costs.</p><Table headers={['Period', 'Employee', 'Base', 'Allowances', 'Overtime', 'Commission', 'EPF/ETF base', 'Employee EPF 8%', 'Employer EPF 12%', 'Employer ETF 3%', 'Other deductions', 'Loan recovery', 'Net']} rows={hrService.payrolls(scope, branchFilter || undefined).flatMap((batch) => batch.lines.map((line) => ({ key: `${batch.id}-${line.employeeId}`, cells: [batch.period, workerName(line.employeeId), formatMoney(line.base), formatMoney(line.allowance), formatMoney(line.overtime), formatMoney(line.commission), formatMoney(line.contributionBase), formatMoney(line.employeeEpf), formatMoney(line.employerEpf), formatMoney(line.employerEtf), formatMoney(line.deduction), formatMoney(line.loanRecovery), formatMoney(line.net)] })))} /></Card></>;
  } else if (section === 'payslips') {
    const rows = hrService.payslips(scope, branchFilter || undefined, departmentFilter || undefined);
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
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">
            Generated employee payslips with full salary, allowances, deductions, statutory contributions and net salary.
          </p>
          <div className="flex gap-2">
            {can(P.HR.PAYSLIPS_EXPORT) && (
              <Button
                variant="secondary"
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
            return {
              key: row.id,
              cells: [
                <div>
                  <div className="font-medium text-slate-900">{workerName(row.employeeId)}</div>
                  <div className="text-xs text-slate-500">{worker?.email || '—'}</div>
                </div>,
                worker?.employeeCode ?? '—',
                row.period,
                formatMoney(row.base),
                formatMoney(row.allowance),
                <span className="font-medium text-slate-900">{formatMoney(row.gross)}</span>,
                formatMoney(row.employeeEpf),
                formatMoney(row.deduction + row.loanRecovery),
                <span className="font-bold text-blue-700">{formatMoney(row.net)}</span>,
                <Status value={row.status} />,
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setViewingPayslip(row)}
                  >
                    View
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      printPayslipHtml({
                        payslip: row,
                        employee: worker,
                        companyName,
                        companyLogoUrl,
                        formatMoney,
                      })
                    }
                  >
                    Print
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleShareEmail(row, worker)}
                    title={`Send payslip to ${worker?.email || 'employee'}`}
                  >
                    Share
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

  return <PageContainer><PageHeader title={labels[section] ?? 'HR Core'} description="Company HR records in permitted branches. Payroll uses Sri Lankan EPF and ETF rates." /><div className="mb-5 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2"><label className="text-xs font-medium text-slate-600">Branch<Select className="mt-1" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)} options={[{ value: '', label: 'All permitted branches' }, ...branches.map((row) => ({ value: row.id, label: row.name }))]} /></label><label className="text-xs font-medium text-slate-600">Department<Select className="mt-1" value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)} options={[{ value: '', label: 'All departments' }, ...departments.map((row) => ({ value: row.id, label: row.name }))]} /></label></div>{query.isLoading || organization.isLoading ? <Card role="status">Loading HR data…</Card> : query.isError || organization.isError ? <ErrorState title="Unable to load HR data" message="Try again." onRetry={() => { void query.refetch(); void organization.refetch(); }} /> : body}{section === 'payroll' && <><PayrollCommissionPanel scope={scope} actor={actor} branchId={currentBranch} canPrepare={can(P.HR.PAYROLL_PROCESS)} canApprove={can(P.HR.PAYROLL_APPROVE)} money={formatMoney} /><PayrollAccountingPanel scope={scope} branchId={branchFilter || undefined} money={formatMoney} /></>}<Modal isOpen={Boolean(modal)} title={modal === 'employee' ? editing ? 'Edit employee' : 'Add employee' : `New ${modal ?? 'HR record'}`} onClose={() => setModal(null)} maxWidth="820px">{modal === 'employee' && <EmployeeForm initial={editing} branches={branches} departments={departments} designations={designations} employees={hrService.employees(scope)} onSave={saveEmployee} onCancel={() => setModal(null)} />}{modal && modal !== 'employee' && <OperationForm kind={modal} employees={modal === 'roster' ? workers.filter((row) => row.branchId === currentBranch) : workers} shifts={hrService.shifts(scope, currentBranch)} rosters={hrService.rosters(scope, currentBranch)} leaveTypes={hrService.leaveTypes(scope.tenantId)} attendance={hrService.attendance(scope, currentBranch)} onSave={(value) => saveOperation(modal, value)} onCancel={() => setModal(null)} />}</Modal><ConfirmDialog isOpen={Boolean(confirm)} title={confirm?.title ?? ''} message={`${confirm?.title ?? 'Confirm this action'}?`} onCancel={() => setConfirm(null)} onConfirm={() => { if (confirm) void run(confirm.action, 'HR status updated.'); }} /></PageContainer>;
}

export function HrPage(props: { section: string }) {
  return props.section === 'dashboard' ? <ModuleDashboardPage module="hr" showWorkflow={false} /> : <HrPageWorkspace {...props} />;
}
