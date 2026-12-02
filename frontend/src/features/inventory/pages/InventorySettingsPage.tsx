import { useEffect, useState } from "react";
import { Save, Settings2 } from "lucide-react";
import { PERMISSIONS } from "@/core/permissions";
import { usePermission } from "@/core/permissions/permission-context";
import { useBranch } from "@/core/branch/branch-context";
import { Button } from "@/shared/components/common/Button";
import { Card } from "@/shared/components/common/Card";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { LoadingSpinner } from "@/shared/components/feedback/LoadingSpinner";
import { Switch } from "@/shared/components/forms/Switch";
import { PageHeader } from "@/shared/components/layout/PageHeader";
import { appToast } from "@/shared/utils/toast";
import { getErrorMessage } from "@/shared/utils/errors";
import { useInventorySettings } from "../hooks/useInventorySettings";
import type { InventorySettings } from "../types/inventorySettings";

export function InventorySettingsPage() {
  const data = useInventorySettings();
  if (data.isLoading)
    return <div className="flex h-64 items-center justify-center"><LoadingSpinner /></div>;
  if (data.error || !data.settings)
    return <ErrorState title="Inventory settings unavailable" message={data.error ?? "No settings were found."} onRetry={() => void data.refetch()} />;
  return <InventorySettingsForm settings={data.settings} data={data} />;
}

function InventorySettingsForm({
  settings,
  data,
}: {
  settings: InventorySettings;
  data: ReturnType<typeof useInventorySettings>;
}) {
  const { currentBranch } = useBranch();
  const canEdit = usePermission(PERMISSIONS.INVENTORY.SETTINGS_MANAGE);
  const [approvalRequired, setApprovalRequired] = useState(settings.requireCountApproval);

  useEffect(() => {
    setApprovalRequired(settings.requireCountApproval);
  }, [settings.branchId, settings.requireCountApproval]);

  const save = async () => {
    try {
      await data.saveCountApproval(approvalRequired);
      appToast.success("Stock count approval setting saved.");
    } catch (error) {
      appToast.error(getErrorMessage(error, "Unable to save inventory settings."));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Settings"
        description={`Configure stock count approval for ${currentBranch?.name ?? "the active branch"}.`}
        actions={<div className="flex items-center gap-2 text-sm text-slate-500"><Settings2 size={16} /> Branch-scoped settings</div>}
      />
      <Card>
        <h2 className="text-base font-semibold text-slate-900">Stock count approval</h2>
        <p className="mt-1 text-sm text-slate-500">
          When enabled, completed stock counts wait for review before their quantity changes are applied.
        </p>
        <div className="mt-5">
          <Switch
            disabled={!canEdit}
            checked={approvalRequired}
            onChange={(event) => setApprovalRequired(event.target.checked)}
            label="Require approval for stock counts"
          />
        </div>
        {canEdit && (
          <div className="mt-6 flex justify-end">
            <Button
              type="button"
              leftIcon={<Save size={16} />}
              isLoading={data.isSavingCountApproval}
              disabled={approvalRequired === settings.requireCountApproval}
              onClick={() => void save()}
            >
              Save Inventory Settings
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
