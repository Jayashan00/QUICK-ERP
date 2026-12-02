import {
  Archive,
  Boxes,
  CircleDollarSign,
  Layers,
  Package,
  PackageCheck,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { useTaxRates } from '@/features/settings/finance/tax';
import { Card } from '@/shared/components/common/Card';
import { StatusBadge } from '@/shared/components/common/StatusBadge';
import type { ProductListItem } from '../types/product';

interface ProductOverviewProps {
  product: ProductListItem;
  branchName?: string;
}

function DetailItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-slate-900">{value}</dd>
    </div>
  );
}

export function ProductOverview({ product, branchName }: ProductOverviewProps) {
  const isService = product.type === 'service';
  const currency = useTenantCurrency();
  const taxes = useTaxRates();
  const selectedTax = taxes.taxes.find((tax) => tax.code === product.taxCode);
  const taxLabel = !product.taxCode
    ? 'No tax / Tax exempt'
    : taxes.isLoading
      ? 'Loading Tax/VAT record…'
      : selectedTax
        ? `${selectedTax.name} (${selectedTax.percentage}%)`
        : `${product.taxCode} (unavailable)`;
  const margin =
    product.sellingPrice > 0
      ? ((product.sellingPrice - product.costPrice) / product.sellingPrice) * 100
      : 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${isService ? '' : 'xl:grid-cols-4'}`}>
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <CircleDollarSign size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              {isService ? 'Service Price' : 'Selling Price'}
            </span>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {currency.formatMoney(product.sellingPrice)}
            </p>
          </div>
        </div>

        {!isService && (
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
              <ShoppingCart size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Purchase / Cost Price
              </span>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {currency.formatMoney(product.costPrice)}
              </p>
            </div>
          </div>
        )}

        {!isService && (
          <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#00b85c] text-white shadow-sm">
              <PackageCheck size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Gross Margin
              </span>
              <p className="mt-1 text-xl font-bold text-slate-900">{margin.toFixed(1)}%</p>
            </div>
          </div>
        )}

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
            <Archive size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Lifecycle Status
            </span>
            <div className="mt-2">
              <StatusBadge status={product.status} />
            </div>
          </div>
        </div>
      </div>

      {/* Overview & Branch Stock */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className={`glass-card rounded-2xl p-6 ${isService ? 'xl:col-span-3' : 'xl:col-span-2'}`}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Package size={18} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {isService ? 'Service Overview' : 'Product Overview'}
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {isService
                    ? 'Tenant-level service information used in sales.'
                    : 'Tenant-level master data used across sales and purchasing.'}
                </p>
              </div>
            </div>
            {!isService && product.primaryImage && (
              <img
                src={product.primaryImage.previewUrl ?? product.primaryImage.url}
                alt={`${product.name} primary`}
                className="h-20 w-20 shrink-0 rounded-xl border border-slate-200/80 object-cover sm:h-24 sm:w-24"
              />
            )}
          </div>
          <dl className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem
              label="SKU"
              value={
                <span className="inline-block max-w-full break-all rounded-lg bg-purple-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#6d28d9]">
                  {product.sku}
                </span>
              }
            />
            {!isService && <DetailItem label="Barcode" value={product.barcode ?? 'Not assigned'} />}
            {!isService && (
              <DetailItem
                label="Barcode format"
                value={product.barcodeType?.replace('_', '-') ?? 'Not assigned'}
              />
            )}
            {!isService && (
              <DetailItem label="QR value" value={product.qrValue ?? 'Uses SKU by default'} />
            )}
            <DetailItem label="Internal code" value={product.internalCode ?? 'Not assigned'} />
            <DetailItem label="Category" value={product.categoryName} />
            <DetailItem label="Type" value={isService ? 'Service' : 'Product'} />
            {!isService && (
              <DetailItem
                label="Unit of measure"
                value={`${product.uomName} (${product.uomCode})`}
              />
            )}
            {!isService && <DetailItem label="Brand" value={product.brand ?? 'Not assigned'} />}
            {!isService && <DetailItem label="Tax" value={taxLabel} />}
            {!isService && (
              <DetailItem
                label="Tax treatment"
                value={
                  product.taxCode
                    ? product.pricesIncludeTax
                      ? 'Price includes tax'
                      : 'Tax added separately'
                    : 'No tax applied'
                }
              />
            )}
            <DetailItem label="Sales" value={product.isSellable ? 'Enabled' : 'Not available'} />
            {!isService && (
              <DetailItem
                label="Purchasing"
                value={product.isPurchasable ? 'Enabled' : 'Not available'}
              />
            )}
            {!isService && (
              <DetailItem
                label="Inventory tracking"
                value={product.trackInventory ? 'Enabled' : 'Not tracked'}
              />
            )}
          </dl>
          {product.description && (
            <p className="mt-5 border-t border-slate-200/70 pt-5 text-sm leading-6 text-slate-600">
              {product.description}
            </p>
          )}
        </Card>

        {!isService && (
          <Card className="glass-card rounded-2xl p-6">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                <Boxes size={18} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-slate-900">Branch Stock Summary</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {branchName ?? 'Currently selected branch'}
                </p>
              </div>
            </div>
            {product.trackInventory ? (
              <dl className="mt-6 space-y-4">
                <DetailItem label="On hand" value={product.stock.quantityOnHand} />
                <DetailItem label="Reserved" value={product.stock.quantityReserved} />
                <DetailItem label="Available" value={product.stock.quantityAvailable} />
                <DetailItem
                  label="Stock status"
                  value={<StatusBadge status={product.stock.status} />}
                />
              </dl>
            ) : (
              <p className="mt-5 rounded-xl border border-slate-200/60 bg-white/60 p-3.5 text-sm text-slate-600">
                Inventory is not tracked for this product.
              </p>
            )}
            <p className="mt-5 border-t border-slate-200/70 pt-4 text-xs leading-5 text-slate-500">
              Detailed movements, valuation and warehouse balances will be managed in Inventory.
            </p>
          </Card>
        )}
      </div>

      {/* Wholesale / Price Tiers */}
      {!isService && (
        <Card className="glass-card rounded-2xl p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <Layers size={18} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Wholesale / Price Tiers</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Tenant-level quantity pricing; discounts and supplier pricing are managed separately.
              </p>
            </div>
          </div>
          {product.priceTiers.length ? (
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200/80 bg-white/60">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Tier</th>
                    <th className="px-4 py-3 text-right">Minimum quantity</th>
                    <th className="px-4 py-3 text-right">Unit price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {product.priceTiers.map((tier) => (
                    <tr key={tier.id}>
                      <td className="px-4 py-3 font-medium text-slate-900">{tier.name}</td>
                      <td className="px-4 py-3 text-right text-slate-700">{tier.minimumQuantity}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">
                        {currency.formatMoney(tier.price)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 rounded-xl border border-slate-200/60 bg-white/60 p-4 text-sm text-slate-600">
              No wholesale price tiers configured.
            </p>
          )}
        </Card>
      )}

      {/* Inventory Controls */}
      {product.trackInventory && (
        <Card className="glass-card rounded-2xl p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
              <ShieldCheck size={18} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Inventory Controls</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Product-level thresholds for future alerts and replenishment. These are not current branch quantities.
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {product.trackByBatch && (
              <StatusBadge status="batch_tracking" tone="success" label="Batch tracking" />
            )}
            {product.trackBySerialNumber && (
              <StatusBadge status="serial_tracking" tone="primary" label="Serial number tracking" />
            )}
            {product.trackExpiry && (
              <StatusBadge status="expiry_tracking" tone="warning" label="Expiry tracking" />
            )}
            {!product.trackByBatch && !product.trackBySerialNumber && !product.trackExpiry && (
              <StatusBadge status="standard_tracking" label="Standard quantity tracking" />
            )}
          </div>
          <dl className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-3">
            <DetailItem label="Minimum stock" value={product.minStockLevel ?? 'Not set'} />
            <DetailItem label="Low stock level" value={product.reorderLevel ?? 'Not set'} />
            <DetailItem label="Maximum stock" value={product.maxStockLevel ?? 'Not set'} />
          </dl>
        </Card>
      )}
    </div>
  );
}
