import { useEffect, type ReactNode } from 'react';
import { useTenant } from '@/core/tenant/tenant-context';
import { useBranch } from '@/core/branch/branch-context';
import { useGeneralSettings, useLocalizationSettings } from '@/features/settings/finance/hooks/useTenantSettings';
import { setDisplayPreferences } from './formatters';

export function DisplayPreferencesProvider({ children }: { children: ReactNode }) {
  const { tenantId } = useTenant();
  const { currentBranch } = useBranch();
  const general = useGeneralSettings();
  const localization = useLocalizationSettings();

  // Clear the previous tenant's preferences immediately during account switches.
  setDisplayPreferences(tenantId ? general.settings : undefined, localization.settings, currentBranch?.timezone);
  useEffect(() => () => setDisplayPreferences(), []);
  return <>{children}</>;
}
