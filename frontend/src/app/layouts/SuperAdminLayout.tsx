import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { AppShell } from '@/app/components/layout/AppShell';
import { Breadcrumbs } from '@/shared/components/layout/Breadcrumbs';
import { SUPER_ADMIN_NAVIGATION_SECTIONS } from '@/app/config/navigationConfig';
import { useAuth } from '@/core/auth/auth-context';
import { PermissionDenied } from '@/shared/components/feedback/PermissionDenied';
import { AiAssistantDrawer } from '@/features/ai-assistant';

export function SuperAdminLayout() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="glass-ambient-bg flex min-h-screen items-center justify-center">
        <div className="spinner" />
      </div>
    );
  }

  if (!isAuthenticated) return <Navigate to="/login" state={{ from: location.pathname }} replace />;

  if (!user?.isSuperAdmin) {
    return <PermissionDenied message="You don't have permission to access the platform administration area." />;
  }

  return (
    <AppShell navigationSections={SUPER_ADMIN_NAVIGATION_SECTIONS} area="super-admin">
      <Breadcrumbs />
      <Outlet />
      <AiAssistantDrawer />
    </AppShell>
  );
}
