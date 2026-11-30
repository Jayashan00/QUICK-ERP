import vyroIcon from '@/assets/vyro-icon.png';
import { X } from 'lucide-react';

import type { NavigationSectionConfig } from '@/app/config/navigationConfig';
import { NavigationMenu } from '@/app/components/navigation/NavigationMenu';
import { IconButton } from '@/shared/components/common/IconButton';
import { cn } from '@/shared/utils/cn';

interface SidebarProps {
  sections: NavigationSectionConfig[];
  collapsed: boolean;
  mobileOpen: boolean;
  area: 'tenant' | 'super-admin';
  onCloseMobile: () => void;
}

export function Sidebar({
  sections,
  collapsed,
  mobileOpen,
  area,
  onCloseMobile,
}: SidebarProps) {
  return (
    <>
      <aside
        className={cn(
          'glass-sidebar fixed inset-y-0 left-0 z-50 flex w-72 flex-col transition-[width,transform] duration-200 ease-out lg:z-40 lg:translate-x-0 print:hidden',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          collapsed ? 'lg:w-16' : 'lg:w-64',
        )}
        aria-label={area === 'super-admin' ? 'Super Admin sidebar' : 'ERP sidebar'}
      >
        <div className="flex h-16 shrink-0 items-center border-b border-white/10 px-4">
          <div className={cn('flex min-w-0 flex-1 items-center gap-3', collapsed && 'lg:justify-center')}>
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 p-0.5 ring-1 ring-white/20 shadow-sm">
              <img src={vyroIcon} alt="" width={32} height={32} className="size-8 shrink-0 rounded-lg" />
            </div>
            <div className={cn('min-w-0', collapsed && 'lg:hidden')}>
              <div className="truncate text-base font-bold tracking-tight text-white">VYRO</div>
              <div className="truncate text-[11px] font-medium text-purple-200/80">
                {area === 'super-admin' ? 'Platform Admin' : 'Enterprise Management'}
              </div>
            </div>
          </div>

          <IconButton
            className="text-purple-100 hover:bg-white/10 hover:text-white lg:hidden"
            label="Close navigation"
            icon={<X size={20} />}
            onClick={onCloseMobile}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4">
          <NavigationMenu sections={sections} collapsed={collapsed} onNavigate={onCloseMobile} />
        </div>
      </aside>

      <button
        type="button"
        aria-label="Close navigation overlay"
        className={cn(
          'fixed inset-0 z-40 bg-slate-950/50 transition-opacity lg:hidden',
          mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onCloseMobile}
      />
    </>
  );
}
