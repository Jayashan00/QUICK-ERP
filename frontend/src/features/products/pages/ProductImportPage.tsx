import { ArrowLeft, Download, FileSpreadsheet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/shared/components/common/Button';
import { Card } from '@/shared/components/common/Card';
import { ImportWizard } from '@/shared/components/import';
import { PageContainer } from '@/shared/components/layout/PageContainer';
import { PageHeader } from '@/shared/components/layout/PageHeader';
import { appToast } from '@/shared/utils/toast';
import { useProductImport } from '../hooks/useProductImport';
import { buildProductImportTemplateWorkbook, productImportColumns } from '../services/productImportService';

export function ProductImportPage() {
  const navigate = useNavigate();
  const importer = useProductImport();

  const downloadTemplate = async () => {
    if (!importer.tenantId) { appToast.error('Tenant context is unavailable.'); return; }
    try {
      const workbook = await buildProductImportTemplateWorkbook(importer.tenantId, importer.permittedBranchIds);
      const url = URL.createObjectURL(new Blob([workbook], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'quick-erp-product-service-import-template.xlsx';
      anchor.click();
      URL.revokeObjectURL(url);
      appToast.success('Product import template downloaded with current tenant references.');
    } catch (error) {
      appToast.error(error instanceof Error ? error.message : 'Unable to build the import template.');
    }
  };

  return (
    <PageContainer>
      <div className="mb-4">
        <Button
          variant="secondary"
          size="sm"
          className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white"
          leftIcon={<ArrowLeft size={16} />}
          onClick={() => navigate('/products')}
        >
          Back to Products
        </Button>
      </div>
      <PageHeader
        title="Import Products or Services"
        description="Validate and review tenant products, services, and optional opening stock before importing."
        actions={
          <Button
            variant="secondary"
            className="rounded-xl border-white/80 bg-white/80 shadow-xs backdrop-blur-md hover:bg-white"
            leftIcon={<Download size={16} />}
            onClick={() => void downloadTemplate()}
          >
            Download Template
          </Button>
        }
      />
      <Card className="glass-card mb-6 rounded-2xl p-6">
        <div className="flex items-start gap-3.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
            <FileSpreadsheet size={18} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Import guidance</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-600">
              <li>Download a fresh Excel template after adding or changing categories, brands, units of measure, or stock locations. The Tenant References sheet uses the current active records each time you download.</li>
              <li>Replace or remove the example product and service rows. Use a reference code, exact name, or ID in the Products sheet.</li>
              <li>For opening stock, enter quantity, branch, warehouse, and location. Batch, expiry, and serial fields apply when their tracking options are enabled. Stock adjustment and approval permissions are required.</li>
              <li>Services do not use brand, barcode, UOM, or stock fields. Product and service codes are generated automatically.</li>
              <li>CSV, XLSX and XLS files are accepted. The first row must contain column headers.</li>
            </ul>
          </div>
        </div>
      </Card>
      <ImportWizard
        title="Product and Service Import Wizard"
        columns={productImportColumns}
        prepareFile={importer.prepareFile}
        previewFile={importer.previewFile}
        importRows={importer.importRows}
      />
    </PageContainer>
  );
}
