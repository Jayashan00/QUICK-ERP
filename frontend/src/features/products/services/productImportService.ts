import { getTenantTaxRates, isSalesTaxApplicable } from '@/features/settings/finance/tax';
import type { ImportColumnDefinition, ImportFieldMapping, ImportPreviewRow, ImportRowError, ImportSummary } from '@/shared/types/import-record';
import * as XLSX from 'xlsx';
import { branchService } from '@/core/branch/branchService';
import { openingStockSchema, type OpeningStockFormValues } from '@/features/inventory/schemas/inventorySchemas';
import { warehouseService } from '@/features/inventory/services/warehouseService';
import { stockLocationService } from '@/features/inventory/services/stockLocationService';
import { productFormSchema, type ProductFormValues } from '../schemas/productSchema';
import { categoryService } from './categoryService';
import { brandService } from './brandService';
import { uomService } from './uomService';
import { masterDataStore } from './masterDataStore';
import { productService } from './productService';
import { productStore } from './productStore';
import { productVariantStore } from './productVariantStore';

type RawRow = Record<string, string>;

export const productImportColumns: ImportColumnDefinition[] = [
  { key: 'type', label: 'Type (goods or service)', required: true },
  { key: 'name', label: 'Product or Service Name', required: true },
  { key: 'shortName', label: 'Short Name' },
  { key: 'status', label: 'Status', required: true },
  { key: 'category', label: 'Category ID / Code / Name', required: true },
  { key: 'brand', label: 'Brand ID / Code / Name' },
  { key: 'internalCode', label: 'Internal Code' },
  { key: 'barcodeType', label: 'Barcode Format' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'description', label: 'Description' },
  { key: 'costPrice', label: 'Purchase / Cost Price' },
  { key: 'sellingPrice', label: 'Selling or Service Price', required: true },
  { key: 'taxCode', label: 'Sales Tax Code' },
  { key: 'pricesIncludeTax', label: 'Price Includes Tax' },
  { key: 'isSellable', label: 'Available for Sales' },
  { key: 'isPurchasable', label: 'Available for Purchasing' },
  { key: 'uom', label: 'UOM ID / Code / Name' },
  { key: 'trackInventory', label: 'Track Inventory' },
  { key: 'allowNegativeStock', label: 'Allow Negative Stock' },
  { key: 'minStockLevel', label: 'Minimum Stock' },
  { key: 'reorderLevel', label: 'Low Stock Level' },
  { key: 'maxStockLevel', label: 'Maximum Stock' },
  { key: 'trackByBatch', label: 'Track by Batch' },
  { key: 'trackBySerialNumber', label: 'Track by Serial Number' },
  { key: 'trackExpiry', label: 'Track Expiry' },
  { key: 'openingQuantity', label: 'Opening Stock Quantity' },
  { key: 'openingBranch', label: 'Opening Stock Branch' },
  { key: 'openingWarehouse', label: 'Opening Stock Warehouse' },
  { key: 'openingLocation', label: 'Opening Stock Location' },
  { key: 'openingBatch', label: 'Opening Batch Reference' },
  { key: 'openingExpiry', label: 'Opening Expiry Date (YYYY-MM-DD)' },
  { key: 'openingSerials', label: 'Opening Serial Numbers (semicolon separated)' },
  { key: 'openingNotes', label: 'Opening Stock Notes' },
];

const sourceColumns = productImportColumns.map((column) => column.key);

const templateRows: RawRow[] = [
  {
    type: 'goods', name: 'Sample Product', shortName: 'Sample item', status: 'draft', category: 'ELEC', brand: 'NORTH', internalCode: 'INTERNAL-001',
    barcodeType: 'CODE128', barcode: 'SAMPLE-PROD-001', description: 'Replace this example with a product.', costPrice: '1000', sellingPrice: '1500',
    taxCode: 'VAT18', pricesIncludeTax: 'false', isSellable: 'true', isPurchasable: 'true', uom: 'UNIT', trackInventory: 'true',
    allowNegativeStock: 'false', minStockLevel: '5', reorderLevel: '10', maxStockLevel: '100', trackByBatch: 'false', trackBySerialNumber: 'false', trackExpiry: 'false',
  },
  {
    type: 'service', name: 'Sample Service', shortName: 'Sample service', status: 'draft', category: 'SRV', brand: '', internalCode: 'SERVICE-001',
    barcodeType: '', barcode: '', description: 'Replace this example with a service.', costPrice: '', sellingPrice: '5000', taxCode: '', pricesIncludeTax: '',
    isSellable: 'true', isPurchasable: '', uom: '', trackInventory: '', allowNegativeStock: '', minStockLevel: '', reorderLevel: '', maxStockLevel: '',
    trackByBatch: '', trackBySerialNumber: '', trackExpiry: '',
  },
];

function escapeCsv(value: string) {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function buildProductImportTemplateCsv() {
  return [sourceColumns, ...templateRows.map((row) => sourceColumns.map((column) => row[column] ?? ''))]
    .map((row) => row.map(escapeCsv).join(','))
    .join('\r\n');
}

export async function buildProductImportTemplateWorkbook(tenantId: string, permittedBranchIds: string[]) {
  requireTenant(tenantId);
  const [categories, brands, uoms, branches, warehouses, locations] = await Promise.all([
    categoryService.getOptions(tenantId), brandService.getOptions(tenantId), uomService.getOptions(tenantId),
    branchService.getAllBranches(tenantId), warehouseService.options(tenantId, permittedBranchIds),
    stockLocationService.options(tenantId, permittedBranchIds),
  ]);
  const activeBranches = branches.filter((branch) => branch.isActive && permittedBranchIds.includes(branch.id));
  const workbook = XLSX.utils.book_new();
  const sampleRows = templateRows.map((row) => ({ ...row }));
  sampleRows[0].category = categories[0]?.code ?? '';
  sampleRows[0].brand = brands[0]?.code ?? '';
  sampleRows[0].uom = uoms[0]?.code ?? '';
  sampleRows[1].category = categories.find((item) => /service/i.test(item.name))?.code ?? categories[0]?.code ?? '';
  const sheet = XLSX.utils.aoa_to_sheet([sourceColumns, ...sampleRows.map((row) => sourceColumns.map((column) => row[column] ?? ''))]);
  sheet['!cols'] = sourceColumns.map((column) => ({ wch: Math.max(17, Math.min(38, column.length + 3)) }));
  XLSX.utils.book_append_sheet(workbook, sheet, 'Products');
  const references = [
    ['Category', ...categories.map((item) => `${item.code} | ${item.name}`)],
    ['Brand', ...brands.map((item) => `${item.code} | ${item.name}`)],
    ['Unit of Measure', ...uoms.map((item) => `${item.code} | ${item.name}`)],
    ['Branch', ...activeBranches.map((item) => `${item.id} | ${item.name}`)],
    ['Warehouse', ...warehouses.map((item) => `${item.id} | ${item.name} | ${item.branchId}`)],
    ['Stock Location', ...locations.map((item) => `${item.id} | ${item.name} | ${item.warehouseId}`)],
  ];
  const referenceSheet = XLSX.utils.aoa_to_sheet(Array.from({ length: Math.max(...references.map((column) => column.length)) }, (_, row) => references.map((column) => column[row] ?? '')));
  referenceSheet['!cols'] = references.map(() => ({ wch: 48 }));
  XLSX.utils.book_append_sheet(workbook, referenceSheet, 'Tenant References');
  const guide = XLSX.utils.aoa_to_sheet([
    ['Field', 'How to fill it'],
    ['Category / Brand / UOM', 'Use the code, exact name, or ID from Tenant References.'],
    ['Opening Stock', 'Optional for tracked goods. Enter a positive quantity and branch, warehouse, and location. Requires stock adjustment and approval permissions.'],
    ['Opening references', 'Use the ID from Tenant References for branch, warehouse, and location.'],
    ['Serial numbers', 'Separate serial numbers with semicolons; provide one per opening unit when serial tracking is enabled.'],
    ['Example rows', 'Replace or remove the example product and service before importing.'],
  ]);
  guide['!cols'] = [{ wch: 26 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(workbook, guide, 'Guide');
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
}

function requireTenant(tenantId: string) {
  if (!tenantId.trim()) throw new Error('Tenant context is required.');
  return tenantId;
}

function parseCsvLine(line: string) {
  const values: string[] = []; let value = ''; let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') { value += '"'; index += 1; }
    else if (character === '"') quoted = !quoted;
    else if (character === ',' && !quoted) { values.push(value.trim()); value = ''; }
    else value += character;
  }
  values.push(value.trim()); return values;
}

async function readRows(file: File): Promise<{ headers: string[]; rows: RawRow[] }> {
  const extension = file.name.split('.').pop()?.toLocaleLowerCase();
  if (extension === 'csv') {
    const lines = (await file.text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) throw new Error('The CSV file must include a header and at least one data row.');
    const headers = parseCsvLine(lines[0]);
    return { headers, rows: lines.slice(1).map((line) => {
      const values = parseCsvLine(line);
      return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
    }) };
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  } catch {
    throw new Error('The Excel workbook could not be read. Upload a valid XLSX or XLS file.');
  }
  const firstSheetName = workbook.SheetNames[0];
  const worksheet = firstSheetName ? workbook.Sheets[firstSheetName] : undefined;
  if (!worksheet) throw new Error('The Excel workbook must contain at least one worksheet.');
  const matrix = XLSX.utils.sheet_to_json<Array<string | number | boolean>>(worksheet, { header: 1, defval: '', raw: true });
  const nonEmptyRows = matrix.filter((row) => row.some((value) => String(value).trim()));
  if (nonEmptyRows.length < 2) throw new Error('The first worksheet must include a header and at least one data row.');
  const headers = nonEmptyRows[0].map((value) => String(value).trim());
  if (headers.some((header) => !header)) throw new Error('Every imported Excel column must have a header in the first row.');
  return {
    headers,
    rows: nonEmptyRows.slice(1).map((row) => Object.fromEntries(headers.map((header, index) => [header, String(row[index] ?? '').trim()]))),
  };
}

function resolveReference<T extends { id: string; code: string; name: string; tenantId: string; isActive: boolean }>(records: T[], tenantId: string, value: string) {
  const normalized = value.trim().toLocaleLowerCase();
  if (!normalized) return undefined;
  return records.find((item) => item.tenantId === tenantId && item.isActive && [item.id, item.code, item.name].some((candidate) => candidate.toLocaleLowerCase() === normalized));
}

function mapped(raw: RawRow, mapping: ImportFieldMapping) {
  return Object.fromEntries(Object.entries(mapping).map(([target, source]) => [target, source ? raw[source] ?? '' : ''])) as Record<string, string>;
}

function normalized(value: string | undefined) {
  return (value ?? '').trim().toLocaleLowerCase();
}

function parseBoolean(value: string | undefined, fallback: boolean) {
  const candidate = normalized(value);
  if (!candidate) return fallback;
  return ['true', 'yes', '1'].includes(candidate);
}

function isBooleanValue(value: string | undefined) {
  const candidate = normalized(value);
  return !candidate || ['true', 'false', 'yes', 'no', '1', '0'].includes(candidate);
}

function optionalNumber(value: string | undefined) {
  return value?.trim() ? Number(value) : undefined;
}

function barcodeType(value: string, barcode: string): ProductFormValues['barcodeType'] {
  const candidate = value.trim().toUpperCase().replace(/[- ]/g, '_');
  if (candidate === 'EAN_13') return 'EAN13';
  if (candidate === 'UPC' || candidate === 'UPCA') return 'UPC_A';
  if (candidate === 'CODE_128') return 'CODE128';
  if (['EAN13', 'UPC_A', 'CODE128', 'OTHER'].includes(candidate)) return candidate as ProductFormValues['barcodeType'];
  if (/^\d{13}$/.test(barcode)) return 'EAN13';
  if (/^\d{12}$/.test(barcode)) return 'UPC_A';
  return barcode ? 'CODE128' : undefined;
}

function toProductValues(tenantId: string, values: Record<string, string>): ProductFormValues {
  const category = resolveReference(masterDataStore.categories, tenantId, values.category ?? '');
  const uom = resolveReference(masterDataStore.uoms, tenantId, values.uom ?? '');
  const brand = resolveReference(masterDataStore.brands, tenantId, values.brand ?? '');
  const type = normalized(values.type) as ProductFormValues['type'];
  const isService = type === 'service';
  const inventory = !isService && parseBoolean(values.trackInventory, true);
  const barcode = isService ? '' : (values.barcode ?? '').trim();
  return {
    name: (values.name ?? '').trim(), shortName: (values.shortName ?? '').trim(), sku: 'IMPORT-PREVIEW', internalCode: (values.internalCode ?? '').trim(),
    barcode, barcodeType: isService ? undefined : barcodeType(values.barcodeType ?? '', barcode), qrValue: '', brandId: isService ? '' : brand?.id ?? '', brand: '',
    description: (values.description ?? '').trim(), type, status: normalized(values.status) as ProductFormValues['status'], categoryId: category?.id ?? '',
    uomId: isService ? '' : uom?.id ?? '', purchaseUomId: '', sellingPrice: Number(values.sellingPrice), costPrice: isService ? 0 : Number(values.costPrice),
    priceTiers: [], taxCode: isService ? '' : (values.taxCode ?? '').trim(), pricesIncludeTax: !isService && parseBoolean(values.pricesIncludeTax, false),
    isSellable: parseBoolean(values.isSellable, true), isPurchasable: !isService && parseBoolean(values.isPurchasable, true), trackInventory: inventory,
    trackByBatch: inventory && parseBoolean(values.trackByBatch, false), trackBySerialNumber: inventory && parseBoolean(values.trackBySerialNumber, false),
    trackExpiry: inventory && parseBoolean(values.trackExpiry, false), allowNegativeStock: inventory && parseBoolean(values.allowNegativeStock, false),
    minStockLevel: inventory ? optionalNumber(values.minStockLevel) : undefined, reorderLevel: inventory ? optionalNumber(values.reorderLevel) : undefined,
    maxStockLevel: inventory ? optionalNumber(values.maxStockLevel) : undefined,
  };
}

function addError(errors: ImportRowError[], field: string, message: string) {
  if (!errors.some((error) => error.field === field && error.message === message)) errors.push({ field, message });
}

function hasOpeningStock(values: Record<string, string>) {
  return ['openingQuantity', 'openingBranch', 'openingWarehouse', 'openingLocation', 'openingBatch', 'openingExpiry', 'openingSerials', 'openingNotes']
    .some((field) => Boolean(values[field]?.trim()));
}

function openingValues(values: Record<string, string>, references: Awaited<ReturnType<typeof loadOpeningReferences>>) {
  const branch = references.branches.find((item) => [item.id, item.name].some((candidate) => normalized(candidate) === normalized(values.openingBranch)));
  const warehouse = references.warehouses.find((item) => [item.id, item.code, item.name].some((candidate) => normalized(candidate) === normalized(values.openingWarehouse)));
  const location = references.locations.find((item) => [item.id, item.code, item.name].some((candidate) => normalized(candidate) === normalized(values.openingLocation)));
  const stock: OpeningStockFormValues = {
    branchId: branch?.id ?? '', warehouseId: warehouse?.id ?? '', locationId: location?.id ?? '',
    quantity: Number(values.openingQuantity), batchReference: values.openingBatch?.trim() || undefined,
    expiryDate: values.openingExpiry?.trim() || undefined,
    serialReferences: (values.openingSerials ?? '').split(/[;\n]+/).map((item) => item.trim()).filter(Boolean),
    notes: values.openingNotes?.trim() || undefined,
  };
  return { stock, branch, warehouse, location };
}

async function loadOpeningReferences(tenantId: string, permittedBranchIds: string[]) {
  const [branches, warehouses, locations] = await Promise.all([
    branchService.getAllBranches(tenantId), warehouseService.options(tenantId, permittedBranchIds),
    stockLocationService.options(tenantId, permittedBranchIds),
  ]);
  return {
    branches: branches.filter((item) => item.isActive && permittedBranchIds.includes(item.id)), warehouses, locations,
  };
}

function validateOpeningStock(values: Record<string, string>, product: ProductFormValues, references: Awaited<ReturnType<typeof loadOpeningReferences>>, canRecord: boolean, errors: ImportRowError[]) {
  if (!hasOpeningStock(values)) return;
  if (!canRecord) addError(errors, 'openingQuantity', 'Stock adjustment and approval permissions are required for opening stock.');
  if (product.type === 'service' || !product.trackInventory) addError(errors, 'openingQuantity', 'Opening stock requires an inventory-tracked product.');
  if (!values.openingQuantity?.trim()) addError(errors, 'openingQuantity', 'Opening quantity is required.');
  const { stock, branch, warehouse, location } = openingValues(values, references);
  const parsed = openingStockSchema.safeParse(stock);
  if (!parsed.success) parsed.error.issues.forEach((issue) => addError(errors, `opening.${String(issue.path[0] ?? 'quantity')}`, issue.message));
  if (!branch) addError(errors, 'openingBranch', 'Select an active permitted branch from Tenant References.');
  if (!warehouse || warehouse.branchId !== branch?.id) addError(errors, 'openingWarehouse', 'Select an active warehouse in the opening branch.');
  if (!location || location.warehouseId !== warehouse?.id || location.branchId !== branch?.id) addError(errors, 'openingLocation', 'Select an active location in the opening warehouse.');
  if (product.trackByBatch && !stock.batchReference) addError(errors, 'openingBatch', 'Batch reference is required for this product.');
  if (product.trackExpiry && !stock.expiryDate) addError(errors, 'openingExpiry', 'Expiry date is required for this product.');
  if (stock.expiryDate && (!/^\d{4}-\d{2}-\d{2}$/.test(stock.expiryDate) || stock.expiryDate < new Date().toISOString().slice(0, 10))) addError(errors, 'openingExpiry', 'Enter a valid current or future date in YYYY-MM-DD format.');
  if (product.trackBySerialNumber && (!Number.isInteger(stock.quantity) || stock.serialReferences.length !== stock.quantity)) addError(errors, 'openingSerials', 'Enter one serial number per opening unit.');
  if (new Set(stock.serialReferences).size !== stock.serialReferences.length) addError(errors, 'openingSerials', 'Serial numbers must be unique.');
}

export const productImportService = {
  async prepareFile(file: File) {
    if (file.size > 5 * 1024 * 1024) throw new Error('Import files must be 5 MB or smaller.');
    const extension = file.name.split('.').pop()?.toLocaleLowerCase();
    if (!extension || !['csv', 'xlsx', 'xls'].includes(extension)) throw new Error('Select a CSV, XLSX or XLS file.');
    const result = await readRows(file); return { sourceColumns: result.headers };
  },

  async preview(tenantId: string, file: File, mapping: ImportFieldMapping, permittedBranchIds: string[] = [], canRecordOpeningStock = false): Promise<ImportPreviewRow[]> {
    requireTenant(tenantId);
    const { rows } = await readRows(file);
    const taxes = await getTenantTaxRates(tenantId);
    const references = await loadOpeningReferences(tenantId, permittedBranchIds);
    const seenBarcode = new Set<string>();
    return rows.map((raw, index) => {
      const values = mapped(raw, mapping); const errors: ImportRowError[] = [];
      const type = normalized(values.type); const isService = type === 'service'; const barcode = isService ? '' : normalized(values.barcode);
      if (!['goods', 'service'].includes(type)) addError(errors, 'type', 'Type must be goods or service.');
      if (!values.sellingPrice?.trim()) addError(errors, 'sellingPrice', 'Selling or service price is required.');
      if (!isService && !values.costPrice?.trim()) addError(errors, 'costPrice', 'Purchase / cost price is required for products.');
      if (!resolveReference(masterDataStore.categories, tenantId, values.category ?? '')) addError(errors, 'category', 'Category ID, code or name is invalid.');
      if (!isService && !resolveReference(masterDataStore.uoms, tenantId, values.uom ?? '')) addError(errors, 'uom', 'UOM ID, code or name is invalid.');
      if (!isService && values.brand?.trim() && !resolveReference(masterDataStore.brands, tenantId, values.brand)) addError(errors, 'brand', 'Brand ID, code or name is invalid.');
      if (!isService && values.taxCode?.trim() && !taxes.some((tax) => tax.code.toLocaleLowerCase() === values.taxCode.trim().toLocaleLowerCase() && isSalesTaxApplicable(tax))) addError(errors, 'taxCode', 'Sales tax code is invalid or unavailable.');
      if (!isService && values.barcodeType?.trim() && !['ean13', 'ean-13', 'ean_13', 'upc', 'upca', 'upc-a', 'upc_a', 'code128', 'code-128', 'code_128', 'other'].includes(normalized(values.barcodeType))) addError(errors, 'barcodeType', 'Barcode format must be EAN13, UPC_A, CODE128 or OTHER.');
      ['pricesIncludeTax', 'isSellable', 'isPurchasable', 'trackInventory', 'allowNegativeStock', 'trackByBatch', 'trackBySerialNumber', 'trackExpiry'].forEach((field) => {
        if (!isBooleanValue(values[field])) addError(errors, field, 'Use true/false, yes/no or 1/0.');
      });
      const product = toProductValues(tenantId, values);
      const parsed = productFormSchema.safeParse(product);
      if (!parsed.success) parsed.error.issues.forEach((issue) => addError(errors, String(issue.path[0] ?? 'row'), issue.message));
      validateOpeningStock(values, product, references, canRecordOpeningStock, errors);
      if (barcode && (productStore.all().some((item) => item.tenantId === tenantId && item.barcode?.toLocaleLowerCase() === barcode) || productVariantStore.all().some((item) => item.tenantId === tenantId && item.barcode?.toLocaleLowerCase() === barcode))) addError(errors, 'barcode', 'Barcode already exists in this tenant.');
      const duplicateInFile = Boolean(barcode && seenBarcode.has(barcode));
      if (barcode) seenBarcode.add(barcode);
      if (duplicateInFile) return { rowNumber: index + 2, values, status: 'skipped' as const, errors: [{ field: 'row', message: 'Duplicate barcode within this file.' }] };
      return { rowNumber: index + 2, values, status: errors.length ? 'failed' as const : 'valid' as const, errors };
    });
  },

  async importRows(tenantId: string, rows: ImportPreviewRow[], recordOpeningStock?: (productId: string, stock: OpeningStockFormValues) => Promise<unknown>, permittedBranchIds: string[] = []): Promise<ImportSummary> {
    requireTenant(tenantId);
    const references = await loadOpeningReferences(tenantId, permittedBranchIds);
    let imported = 0; let failed = rows.filter((row) => row.status === 'failed').length; const skipped = rows.filter((row) => row.status === 'skipped').length;
    for (const row of rows.filter((item) => item.status === 'valid')) {
      try {
        const product = toProductValues(tenantId, row.values);
        const errors: ImportRowError[] = [];
        validateOpeningStock(row.values, product, references, Boolean(recordOpeningStock), errors);
        if (errors.length) throw new Error(errors.map((error) => error.message).join(' '));
        const created = await productService.create(tenantId, product);
        if (hasOpeningStock(row.values)) {
          try { await recordOpeningStock!(created.id, openingValues(row.values, references).stock); }
          catch (error) { await productService.remove(tenantId, created.id); throw error; }
        }
        imported += 1;
      }
      catch { failed += 1; }
    }
    return { totalRows: rows.length, validRows: imported, skippedRows: skipped, failedRows: failed };
  },
};
