import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTenant } from '@/core/tenant/tenant-context';
import { useBranch } from '@/core/branch/branch-context';
import { usePermission } from '@/core/permissions/permission-context';
import { TENANT_PERMISSIONS as PERMISSIONS } from '@/core/permissions';
import { useStockWorkflowMutations } from '@/features/inventory/hooks/useStockWorkflows';
import type { ImportFieldMapping, ImportPreviewRow } from '@/shared/types/import-record';
import { productKeys } from '../queries/productKeys';
import { productHandoffKeys } from '../queries/productHandoffKeys';
import { productImportService } from '../services/productImportService';

export function useProductImport() {
  const { tenantId } = useTenant(); const client = useQueryClient();
  const { branches } = useBranch();
  const permittedBranchIds = branches.map((branch) => branch.id);
  const canAdjustStock = usePermission(PERMISSIONS.INVENTORY.STOCK_ADJUST);
  const canApproveStock = usePermission(PERMISSIONS.INVENTORY.STOCK_APPROVE);
  const stockMutations = useStockWorkflowMutations();
  const requireTenant = () => { if (!tenantId) throw new Error('Tenant context is unavailable.'); return tenantId; };
  const preview = useMutation({ mutationFn: ({ file, mapping }: { file: File; mapping: ImportFieldMapping }) => productImportService.preview(requireTenant(), file, mapping, permittedBranchIds, canAdjustStock && canApproveStock) });
  const execute = useMutation({ mutationFn: (rows: ImportPreviewRow[]) => productImportService.importRows(requireTenant(), rows, canAdjustStock && canApproveStock ? stockMutations.recordOpeningStock : undefined, permittedBranchIds), onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: productKeys.all }), client.invalidateQueries({ queryKey: productHandoffKeys.all })]) });
  return { tenantId, permittedBranchIds, prepareFile: productImportService.prepareFile, previewFile: (file: File, mapping: ImportFieldMapping) => preview.mutateAsync({ file, mapping }), importRows: execute.mutateAsync };
}
