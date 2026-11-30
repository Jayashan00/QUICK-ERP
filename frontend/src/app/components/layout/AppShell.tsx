import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

import { APP_CONSTANTS } from '@/shared/constants/appConstants';
import { cn } from '@/shared/utils/cn';
import type { NavigationItemConfig, NavigationSectionConfig } from '@/app/config/navigationConfig';
import { filterNavigationSections } from '@/core/permissions';
import { usePermissions } from '@/core/permissions/permission-context';
import { useTenant } from '@/core/tenant/tenant-context';
import type { TenantModule } from '@/core/tenant/tenantEntitlements';

import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { OfflineBanner } from '@/features/sync';
import { useTenantRoute } from '@/core/routing';
import { useAuth } from '@/core/auth/auth-context';

interface AppShellProps {
  children: ReactNode;
  navigationSections: NavigationSectionConfig[];
  area?: 'tenant' | 'super-admin';
}

function getInitialCollapsedState() {
  try {
    return localStorage.getItem(APP_CONSTANTS.STORAGE_KEYS.SIDEBAR_COLLAPSED) === 'true';
  } catch {
    return false;
  }
}

export function AppShell({ children, navigationSections, area = 'tenant' }: AppShellProps) {
  const location = useLocation();
  const { hasPermission } = usePermissions();
  const { user } = useAuth();
  const { currentTenant } = useTenant();
  const { toTenantPath } = useTenantRoute();
  const [collapsed, setCollapsed] = useState(getInitialCollapsedState);
  const [mobileOpen, setMobileOpen] = useState(false);
  const permittedSections = useMemo(
    () => filterNavigationSections(
      navigationSections,
      hasPermission,
      area === 'tenant' && currentTenant
        ? (module: TenantModule) => currentTenant.entitlements.enabledModules.includes(module)
        : undefined,
      area === 'tenant' && user?.roleId === 'role-001' && !user.isSuperAdmin,
    ),
    [area, currentTenant, navigationSections, hasPermission, user],
  );
  const routedSections = useMemo(() => {
    if (area !== 'tenant') return permittedSections;
    const routeItem = (item: NavigationItemConfig): NavigationItemConfig => ({
      ...item,
      path: item.path ? toTenantPath(item.path) : undefined,
      children: item.children?.map(routeItem),
    });
    return permittedSections.map((section) => ({ ...section, items: section.items.map(routeItem) }));
  }, [area, permittedSections, toTenantPath]);

  const toggleSidebar = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(APP_CONSTANTS.STORAGE_KEYS.SIDEBAR_COLLAPSED, String(next));
      } catch {
        // The shell still works if storage is unavailable.
      }
      return next;
    });
  }, []);

  const toggleMobileNav = useCallback(() => setMobileOpen((open) => !open), []);
  const closeMobileNav = useCallback(() => setMobileOpen(false), []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const closeDrawerAtDesktopWidth = () => {
      if (window.innerWidth >= 1024) setMobileOpen(false);
    };

    window.addEventListener('resize', closeDrawerAtDesktopWidth);
    return () => window.removeEventListener('resize', closeDrawerAtDesktopWidth);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };

    document.addEventListener('keydown', handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleEscape);
    };
  }, [mobileOpen]);

  return (
    <div className="glass-ambient-bg min-h-screen">
      <Sidebar
        sections={routedSections}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        area={area}
        onCloseMobile={closeMobileNav}
      />

      <div
        className={cn(
          'flex min-h-screen min-w-0 flex-col transition-[margin] duration-200 ease-out print:ml-0',
          collapsed ? 'lg:ml-16' : 'lg:ml-64',
        )}
      >
        <Header
          area={area}
          collapsed={collapsed}
          mobileOpen={mobileOpen}
          onToggleCollapsed={toggleSidebar}
          onToggleMobileNav={toggleMobileNav}
        />
        {area === 'tenant' && <OfflineBanner />}
        <main className="min-w-0 flex-1 overflow-x-hidden bg-transparent px-4 py-5 sm:px-6 sm:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
