import vyroIcon from '@/assets/vyro-icon.png';
import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '@/core/auth/auth-context';
import {
  Boxes,
  Briefcase,
  Calculator,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Users,
} from 'lucide-react';

const ERP_MODULES = [
  {
    icon: ShoppingBag,
    title: 'POS & Sales',
    description: 'Multi-till billing, orders & invoicing',
  },
  {
    icon: Boxes,
    title: 'Inventory & Purchasing',
    description: 'Live stock control, POs & suppliers',
  },
  {
    icon: Calculator,
    title: 'Accounting & Ledger',
    description: 'Automated journals & financial periods',
  },
  {
    icon: Briefcase,
    title: 'CRM & Projects',
    description: 'Leads, pipelines & project delivery',
  },
  {
    icon: Users,
    title: 'HR & People',
    description: 'Staff records, attendance & payroll',
  },
  {
    icon: RefreshCw,
    title: 'Branch Sync & Audit',
    description: 'Offline-ready sync, RBAC & audit logs',
  },
] as const;

export function AuthLayout() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50" role="status">
        <div className="spinner" />
        <span className="sr-only">Restoring session</span>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={user?.isSuperAdmin ? '/super-admin/dashboard' : '/dashboard'} replace />;
  }

  const year = new Date().getFullYear();

  return (
    <div className="grid min-h-dvh w-full grid-rows-[auto_1fr] bg-white lg:h-dvh lg:grid-cols-[minmax(0,1.22fr)_minmax(0,1fr)] lg:grid-rows-1 lg:overflow-hidden">
      {/* Left brand & ERP capabilities panel */}
      <aside className="relative flex flex-col justify-between overflow-hidden bg-[#151026] px-5 py-4 text-white sm:px-8 sm:py-5 lg:px-12 lg:py-8 xl:px-14 xl:py-10">
        {/* Ambient enterprise gradients */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -left-24 size-[28rem] rounded-full bg-[#7045c2]/30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -bottom-28 size-[26rem] rounded-full bg-[#492885]/35 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.11]"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.45) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />

        {/* Brand header (matches app Sidebar identity) */}
        <div className="relative flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 p-0.5 ring-1 ring-white/20 shadow-sm">
              <img src={vyroIcon} alt="VYRO" width={32} height={32} className="size-8 rounded-lg" />
            </div>
            <div>
              <div className="text-base font-bold leading-none tracking-tight text-white">VYRO</div>
              <div className="mt-0.5 text-[11px] font-medium text-purple-200/80">
                Enterprise Management
              </div>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-purple-100 backdrop-blur-sm">
            <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            Unified Cloud ERP
          </span>
        </div>

        {/* Desktop-only ERP headline & 6-module feature grid */}
        <div className="relative my-auto hidden py-4 lg:block">
          <div className="max-w-xl">
            <h2 className="text-[1.85rem] font-bold leading-[1.15] tracking-[-0.03em] text-white xl:text-[2.1rem]">
              Sales, stock, accounts and people,{' '}
              <span className="bg-gradient-to-r from-[#d2bbf7] to-[#9b72e1] bg-clip-text text-transparent">
                kept in one set of books.
              </span>
            </h2>
            <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-slate-300/85">
              Every branch and every till works from the same real-time records across your entire organization.
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 xl:mt-7 xl:gap-3.5">
            {ERP_MODULES.map(({ icon: Icon, title, description }) => (
              <div
                key={title}
                className="group flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.045] p-3.5 backdrop-blur-sm transition-colors hover:border-purple-300/25 hover:bg-white/[0.07]"
              >
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#7045c2]/25 text-purple-200 ring-1 ring-purple-300/20">
                  <Icon size={16} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold leading-snug text-white">{title}</h3>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-slate-300/80">{description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Desktop footer */}
        <div className="relative hidden items-center justify-between gap-4 border-t border-white/10 pt-4 text-xs text-slate-400/85 lg:flex">
          <span>&copy; {year} VYRO Enterprise Management</span>
          <span className="inline-flex items-center gap-1.5 text-slate-300/85">
            <ShieldCheck size={14} className="text-emerald-400" aria-hidden="true" />
            Role-based access · Real-time sync
          </span>
        </div>
      </aside>

      {/* Right full-height form panel */}
      <main className="relative flex flex-col justify-between overflow-y-auto bg-[#fcfbfe] px-5 py-6 sm:px-10 sm:py-8 lg:overflow-hidden lg:px-14 lg:py-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-[#f0e9ff]/75 blur-3xl"
        />

        <div className="relative mx-auto my-auto w-full max-w-[400px]">
          <Outlet />
        </div>

        <div className="relative mx-auto mt-6 flex w-full max-w-[400px] items-center justify-between text-[11px] text-slate-400">
          <span className="lg:hidden">&copy; {year} VYRO</span>
          <span className="ml-auto hidden items-center gap-1.5 lg:inline-flex">
            <ShieldCheck size={13} className="text-[#7045c2]" aria-hidden="true" />
            Encrypted enterprise session
          </span>
        </div>
      </main>
    </div>
  );
}