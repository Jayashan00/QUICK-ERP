import { formatDateTime } from '@/shared/utils/formatters';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Store } from 'lucide-react';
import { useAuth } from '@/core/auth/auth-context';
import { useBranch } from '@/core/branch/branch-context';
import { useTenant } from '@/core/tenant/tenant-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { productStore } from '@/features/products/services/productStore';
import { productRelationshipStore } from '@/features/products/services/productRelationshipStore';
import { inventoryStore } from '@/features/inventory/services/inventoryStore';
import { tenantSettingsService } from '@/features/settings/finance/services/tenantSettingsService';
import { customerService } from '@/features/customers/services/customerService';
import { appToast } from '@/shared/utils/toast';
import { money, posService, type Checkout, type PosSale } from '../posService';
import { priceCart } from '../posPricing';
import { flashSaleService } from '@/features/sales/services/flashSaleService';
import { posSettingsService } from '../posSettings';
import { posDisplay } from '../posDisplay';
import { SyncStatusBadge, useSync } from '@/features/sync';
import { persistenceBridge } from '@/core/persistence/persistenceBridge';
import { POS_STORED_CURRENCY, usePosCurrency } from '../posCurrency';

type CartItem = Checkout['lines'][number];
const inputClass = 'min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs outline-none transition focus-visible:border-[#6d28d9] focus-visible:ring-2 focus-visible:ring-purple-200';
const primary = 'min-h-11 rounded-xl bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] px-5 py-2.5 font-semibold text-white shadow-md shadow-purple-500/20 transition hover:from-[#7c3aed] hover:to-[#5b21b6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d28d9] disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'min-h-11 min-w-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-purple-300 hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d28d9]';
function BundleTracking({ bundleId, tenantId, tracking, onChange }: { bundleId: string; tenantId: string; tracking: CartItem['componentTracking']; onChange: (items: NonNullable<CartItem['componentTracking']>) => void }) {
  const bundle = productRelationshipStore.bundles().find(b => b.id === bundleId && b.tenantId === tenantId);
  return <div className="mt-2 space-y-2 border-t pt-2">{bundle?.components.map(component => { const product = productStore.all().find(p => p.id === component.productId && p.tenantId === tenantId); if (!product?.trackByBatch && !product?.trackBySerialNumber) return null; const current = tracking?.find(item => item.productId === component.productId); const update = (value: { batchReference?: string; serialReferences?: string[] }) => onChange([...(tracking ?? []).filter(item => item.productId !== component.productId), { productId: component.productId, ...current, ...value }]); return <div key={component.productId} className="text-xs"><strong>{product.name}</strong>{product.trackByBatch && <input className={`${inputClass} mt-1`} aria-label={`${product.name} bundle batch`} placeholder="Component batch" value={current?.batchReference ?? ''} onChange={e => update({ batchReference: e.target.value })}/>}{product.trackBySerialNumber && <input className={`${inputClass} mt-1`} aria-label={`${product.name} bundle serials`} placeholder="Component serials, comma separated" value={current?.serialReferences?.join(', ') ?? ''} onChange={e => update({ serialReferences: e.target.value.split(',').map(value => value.trim()).filter(Boolean) })}/>}</div>; })}</div>;
}

export function PosTerminalPage() {
  const { user } = useAuth(); const { branches } = useBranch(); const { tenantId } = useTenant(); const { hasPermission } = usePermissions();
  const sync = useSync();
  const [branchId, setBranchId] = useState(user?.defaultBranchId ?? '');
  const branch = user?.branchIds.includes(branchId) ? branchId : user?.branchIds[0] ?? '';
  const scope = useMemo(() => ({ tenantId: tenantId ?? '', branchId: branch }), [tenantId, branch]);
  const posCurrency = usePosCurrency(scope.tenantId, scope.branchId);
  const fmt = posCurrency.formatMoney;
  const stored = (value: number) => posCurrency.toStoredValue(value) ?? value;
  const [revision, refresh] = useState(0); void revision;
  useEffect(() => { const timer = window.setInterval(() => refresh(value => value + 1), 15000); return () => window.clearInterval(timer); }, []);
  const [search, setSearch] = useState(''); const scanRef = useRef<HTMLInputElement>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [discount, setDiscount] = useState(''); const [couponCode, setCouponCode] = useState('');
  const [giftCardCode, setGiftCardCode] = useState(''); const [giftAmount, setGiftAmount] = useState(''); const [loyaltyAmount, setLoyaltyAmount] = useState('');
  const [payments, setPayments] = useState<Record<Checkout['payments'][number]['method'], string>>({ cash: '', card: '', credit: '', other: '' });
  const [openingCash, setOpeningCash] = useState(''); const [locationId, setLocationId] = useState(''); const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<PosSale | null>(null);
  const taxes = useQuery({ queryKey: ['pos', 'taxes', tenantId], queryFn: () => tenantSettingsService.getTaxes(tenantId!), enabled: Boolean(tenantId) });
  const customers = useQuery({ queryKey: ['pos', 'customers', scope], queryFn: () => customerService.getCustomers(scope, { pageSize: 500 }), enabled: Boolean(scope.tenantId && scope.branchId) });
  const settings = posSettingsService.get(scope.tenantId, scope.branchId);
  const warehouses = inventoryStore.warehouses().filter(w => w.tenantId === scope.tenantId && w.branchId === branch && w.isActive);
  const locations = inventoryStore.locations().filter(l => l.tenantId === scope.tenantId && l.branchId === branch && warehouses.some(w => w.id === l.warehouseId));
  const location = locations.find(l => l.id === locationId) ?? locations.find(l => l.id === settings.locationId) ?? locations[0];
  const products = productStore.all().filter(p => p.tenantId === scope.tenantId && p.status === 'active' && p.isSellable && p.type !== 'service');
  const shown = products.filter(p => `${p.name} ${p.sku} ${p.barcode ?? ''} ${(p.alternateBarcodes ?? []).join(' ')}`.toLowerCase().includes(search.toLowerCase())).slice(0, 12);
  const lines = cart.flatMap(item => { const product = products.find(p => p.id === item.productId); if (!product) return []; const bundle = productRelationshipStore.bundles().find(b => b.tenantId === scope.tenantId && b.productId === product.id && b.status === 'active' && b.type === 'fixed'); return [{ ...item, product, bundle }]; });
  let quote: ReturnType<typeof priceCart> | null = null; let quoteError = '';
  try { quote = priceCart({ scope, lines: lines.map(l => ({ product: l.product, quantity: l.quantity, bundlePrice: l.bundle?.sellingPrice })), discount: stored(Number(discount) || 0), couponCode, giftAmount: stored(Number(giftAmount) || 0), loyaltyAmount: stored(Number(loyaltyAmount) || 0), giftBalance: posService.giftBalance(scope.tenantId, giftCardCode), loyaltyBalance: posService.loyaltyBalance(scope.tenantId, customerId), taxes: taxes.data ?? [] }); }
  catch (error) { quoteError = error instanceof Error ? error.message : 'Pricing failed.'; }
  const paid = money(Object.values(payments).reduce((sum, value) => sum + (Number(value) || 0), 0));
  const paidStored = stored(paid);
  const currencyReady = posCurrency.currencyCode === POS_STORED_CURRENCY || posCurrency.toStoredValue(1) !== null;
  const shift = user ? posService.activeShift(scope, user.id) : undefined;
  const add = (productId: string) => { setCart(old => { const found = old.find(l => l.productId === productId); return found ? old.map(l => l.productId === productId ? { ...l, quantity: l.quantity + 1 } : l) : [...old, { productId, quantity: 1 }]; }); setSearch(''); scanRef.current?.focus(); };
  const perform = (action: () => void) => { try { action(); refresh(n => n + 1); appToast.success('Saved.'); } catch (error) { appToast.error(error instanceof Error ? error.message : 'Unable to save.'); } };
  const checkout = async () => {
    if (!user || !location) return; setBusy(true);
    try {
      if (!hasPermission('pos.sell')) throw new Error('You do not have permission to complete POS sales.');
      if (!currencyReady) throw new Error(`The ${posCurrency.currencyCode} exchange rate is unavailable. Keep POS in ${POS_STORED_CURRENCY} or try again when rates are available.`);
      const sale = await posService.checkout(scope, user.branchIds, user.id, user.name, { customerId: customerId || undefined, discount: stored(Number(discount) || 0), couponCode, giftCardCode, giftAmount: stored(Number(giftAmount) || 0), loyaltyAmount: stored(Number(loyaltyAmount) || 0), lines: cart, payments: (Object.entries(payments) as [Checkout['payments'][number]['method'], string][]).filter(([, amount]) => Number(amount) > 0).map(([method, amount]) => ({ method, amount: stored(Number(amount) || 0) })) }, location.warehouseId, location.id);
      if (sync.isOnline) await persistenceBridge.sync({ requireSaved: true });
      else sync.enqueue({ branchId: scope.branchId, module: 'pos', entityType: 'pos_sale', entityId: sale.id, referenceNumber: `POS-${sale.id.slice(0, 8).toUpperCase()}`, actionType: 'pos.sale.create', requiredPermission: 'pos.sell', payload: { sale, warehouseId: location.warehouseId, locationId: location.id } });
      setReceipt(sale); setCart([]); setDiscount(''); setCouponCode(''); setGiftCardCode(''); setGiftAmount(''); setLoyaltyAmount(''); setPayments({ cash: '', card: '', credit: '', other: '' }); refresh(n => n + 1); appToast.success(sync.isOnline ? 'Sale completed.' : 'Sale completed locally and queued for sync.');
      if (settings.autoPrint) window.print();
    } catch (error) { appToast.error(error instanceof Error ? error.message : 'Checkout failed.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { const handle = (event: KeyboardEvent) => { if (event.key === 'F2') { event.preventDefault(); scanRef.current?.focus(); } }; window.addEventListener('keydown', handle); return () => window.removeEventListener('keydown', handle); }, []);
  useEffect(() => { const shownValue = (value: number) => posCurrency.toDisplayValue(value) ?? value; posDisplay.publish(scope, { items: receipt && cart.length === 0 ? receipt.lines.map(line => ({ name: line.name, quantity: line.quantity, total: shownValue(money(line.unitPrice * line.quantity)) })) : lines.map((line, index) => ({ name: line.product.name, quantity: line.quantity, total: shownValue(quote?.lines[index]?.lineTotal ?? 0) })), total: shownValue(receipt && cart.length === 0 ? receipt.total : quote?.total ?? 0), status: receipt && cart.length === 0 ? 'paid' : 'cart' }); });
  if (!hasPermission('pos.view')) return <main className="p-6">You do not have access to POS.</main>;
  return <main className="min-h-full space-y-6 p-4 text-slate-900 lg:p-6">
    {!currencyReady && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">The {posCurrency.currencyCode} daily exchange rate is unavailable. POS checkout is disabled to prevent incorrect amounts.</div>}
    <header className="glass-card flex flex-wrap items-center justify-between gap-4 rounded-2xl px-4 py-4 sm:px-6">
      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
          <Store size={20} aria-hidden="true" />
        </span>
        <div>
          <p className="mb-0.5 text-[11px] font-bold uppercase tracking-widest text-[#6d28d9]">Point of sale</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">POS Terminal</h1>
          <p className="mt-0.5 text-sm text-slate-500">Search or scan products to start a sale. Press F2 to focus search.</p>
        </div>
      </div>
      <label className="flex w-full items-center justify-between gap-2.5 text-sm font-medium text-slate-600 sm:w-auto sm:justify-start">
        <span>Branch</span>
        <select
          className="min-h-10 rounded-xl border border-slate-200/90 bg-white/90 px-3.5 py-2 text-sm font-semibold text-slate-900 shadow-2xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6d28d9]"
          value={branch}
          onChange={e => { setBranchId(e.target.value); setCart([]); setReceipt(null); }}
        >
          {user?.branchIds.map(id => (
            <option key={id} value={id}>
              {branches.find(b => b.id === id)?.name ?? id}
            </option>
          ))}
        </select>
      </label>
    </header>
    {!shift ? <section className="glass-card mx-auto max-w-xl overflow-hidden rounded-2xl"><div className="border-b border-slate-200/70 bg-white/50 px-6 py-5 sm:px-8"><span className="inline-flex rounded-full bg-purple-100 px-3 py-1 text-xs font-semibold text-[#6d28d9]">Step 1 of 2</span><h2 className="mt-3 text-xl font-bold tracking-tight text-slate-900">Open your shift</h2><p className="mt-1 text-sm text-slate-600">Count the cash in your drawer before you start selling.</p></div><div className="px-6 py-6 sm:px-8"><label className="block max-w-sm text-sm font-semibold text-slate-700" htmlFor="pos-opening-cash">Opening cash ({posCurrency.currencyCode})</label><p className="mt-1 text-xs text-slate-500">Enter the amount currently in the drawer.</p><input id="pos-opening-cash" className={`${inputClass} mt-3 max-w-sm`} type="number" min="0" step="0.01" placeholder="0.00" value={openingCash} onChange={e => setOpeningCash(e.target.value)}/><div className="mt-6 flex justify-end border-t border-slate-200/70 pt-5"><button className={primary} disabled={!hasPermission('pos.shift.open') || !user || !currencyReady} onClick={() => user && perform(() => posService.openShift(scope, user.branchIds, user.id, user.name, stored(Number(openingCash) || 0)))}>Open shift</button></div></div></section>
    : !shift.drawerConfirmed ? <section className="glass-card mx-auto max-w-xl overflow-hidden rounded-2xl"><div className="border-b border-slate-200/70 bg-white/50 px-6 py-5 sm:px-8"><span className="inline-flex rounded-full bg-purple-100 px-3 py-1 text-xs font-semibold text-[#6d28d9]">Step 2 of 2</span><h2 className="mt-3 text-xl font-bold tracking-tight text-slate-900">Confirm cash drawer</h2><p className="mt-1 text-sm text-slate-600">Check the opening balance before using the terminal.</p></div><div className="px-6 py-6 sm:px-8"><div className="max-w-sm rounded-xl border border-purple-200/80 bg-purple-50/70 px-4 py-3"><p className="text-xs font-semibold uppercase tracking-wider text-[#6d28d9]">Opening balance</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{fmt(shift.openingCash)}</p></div><div className="mt-6 flex justify-end border-t border-slate-200/70 pt-5"><button className={primary} onClick={() => perform(() => posService.confirmDrawer(shift))}>Confirm drawer</button></div></div></section>
    : <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_440px]"><section className="glass-card min-w-0 rounded-2xl p-4 sm:p-5 lg:p-6"><div className="mb-4"><h2 className="text-lg font-semibold">Products</h2><p className="text-sm text-slate-500">Tap a product to add it to the sale.</p></div><label className="text-sm font-medium" htmlFor="pos-scan">Search or scan a product</label><input ref={scanRef} id="pos-scan" className={`${inputClass} mt-2`} value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && shown.length === 1) add(shown[0].id); }} placeholder="Name, SKU, barcode"/><div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{shown.map(p => <button key={p.id} className="flex min-h-28 flex-col rounded-xl border border-slate-200/80 bg-white/80 p-4 text-left transition hover:border-purple-300 hover:bg-purple-50/60 hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d28d9]" onClick={() => add(p.id)}><span className="block font-semibold leading-snug text-slate-900">{p.name}</span><span className="mt-1 text-xs text-slate-500">{p.sku}</span><span className="mt-auto block pt-3 text-sm font-semibold text-[#6d28d9]">{flashSaleService.active(scope, p.id) ? <><s className="mr-2 text-slate-400">{fmt(p.sellingPrice)}</s><strong className="text-red-700">{fmt(flashSaleService.active(scope, p.id)!.salePrice)} Flash sale</strong></> : fmt(p.sellingPrice)}</span></button>)}</div>{shown.length === 0 && <p className="mt-5 rounded-xl border border-dashed border-slate-200 bg-white/60 p-8 text-center text-sm text-slate-500">No products match your search.</p>}</section>
      <section className="glass-card min-w-0 space-y-4 rounded-2xl p-4 sm:p-5 xl:sticky xl:top-5"><div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Current sale</h2><span className="rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-[#6d28d9]">{cart.reduce((count, item) => count + item.quantity, 0)} items</span></div><label className="block text-sm">Stock location<select className={`${inputClass} mt-1`} value={location?.id ?? ''} onChange={e => setLocationId(e.target.value)}>{locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label><label className="block text-sm">Customer<select className={`${inputClass} mt-1`} value={customerId} onChange={e => setCustomerId(e.target.value)}><option value="">Walk-in customer</option>{customers.data?.data.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <div className="max-h-64 space-y-2 overflow-y-auto pr-1">{lines.length === 0 && <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center"><p className="font-medium text-slate-700">Your cart is empty</p><p className="mt-1 text-sm text-slate-500">Choose a product on the left to begin.</p></div>}{lines.map((line, index) => <article key={line.productId} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"><div className="flex justify-between gap-2 text-sm"><strong>{line.product.name}{line.bundle ? ' (bundle)' : ''}</strong><span>{fmt(quote?.lines[index]?.lineTotal ?? 0)}</span></div><div className="mt-2 flex items-center gap-2"><button className={secondary} aria-label={`Remove one ${line.product.name}`} onClick={() => setCart(old => old.flatMap(item => item.productId !== line.productId ? [item] : item.quantity > 1 ? [{ ...item, quantity: item.quantity - 1 }] : []))}>−</button><span>{line.quantity}</span><button className={secondary} aria-label={`Add one ${line.product.name}`} onClick={() => add(line.productId)}>+</button></div>{line.product.trackByBatch && <input className={`${inputClass} mt-2`} aria-label={`${line.product.name} batch`} placeholder="Batch number" value={line.batchReference ?? ''} onChange={e => setCart(old => old.map(item => item.productId === line.productId ? { ...item, batchReference: e.target.value } : item))}/>}{line.product.trackBySerialNumber && <input className={`${inputClass} mt-2`} aria-label={`${line.product.name} serial numbers`} placeholder="Serials, comma separated" value={line.serialReferences?.join(', ') ?? ''} onChange={e => setCart(old => old.map(item => item.productId === line.productId ? { ...item, serialReferences: e.target.value.split(',').map(v => v.trim()).filter(Boolean) } : item))}/>}{line.bundle && <BundleTracking bundleId={line.bundle.id} tenantId={scope.tenantId} tracking={line.componentTracking} onChange={items => setCart(old => old.map(item => item.productId === line.productId ? { ...item, componentTracking: items } : item))}/>}</article>)}</div>
      <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs">Manual discount<input className={inputClass} type="number" min="0" step="0.01" placeholder="0.00" value={discount} disabled={!hasPermission('pos.discount')} onChange={e => setDiscount(e.target.value)}/></label><label className="text-xs">Coupon (SAVE10)<input className={inputClass} value={couponCode} disabled={!hasPermission('pos.discount')} onChange={e => setCouponCode(e.target.value)}/></label><label className="text-xs">Gift card (GIFT100)<input className={inputClass} value={giftCardCode} onChange={e => setGiftCardCode(e.target.value)}/></label><label className="text-xs">Gift amount · balance {fmt(posService.giftBalance(scope.tenantId, giftCardCode))}<input className={inputClass} type="number" min="0" step="0.01" placeholder="0.00" value={giftAmount} onChange={e => setGiftAmount(e.target.value)}/></label><label className="text-xs">Loyalty redeem · balance {fmt(posService.loyaltyBalance(scope.tenantId, customerId))}<input className={inputClass} type="number" min="0" step="0.01" placeholder="0.00" value={loyaltyAmount} disabled={!customerId} onChange={e => setLoyaltyAmount(e.target.value)}/></label></div>
      <div className="space-y-1 border-t pt-3 text-sm"><p className="flex justify-between"><span>Subtotal</span><span>{fmt(quote?.subtotal ?? 0)}</span></p><p className="flex justify-between"><span>Discounts</span><span>−{fmt((quote?.manualDiscount ?? 0) + (quote?.couponDiscount ?? 0))}</span></p><p className="flex justify-between"><span>Tax</span><span>{fmt(quote?.tax ?? 0)}</span></p><p className="flex justify-between"><span>Gift and loyalty</span><span>−{fmt((quote?.giftUsed ?? 0) + (quote?.loyaltyUsed ?? 0))}</span></p><p className="mt-3 flex items-center justify-between rounded-xl bg-blue-50 px-4 py-3 text-lg font-bold text-blue-950"><span>Amount due</span><span>{fmt(quote?.total ?? 0)}</span></p></div>{quoteError && <p role="alert" className="text-sm text-red-700">{quoteError}</p>}
      <div className="space-y-2 border-t pt-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-600">Payment received</span>
          {quote && quote.total > 0 && (
            <button
              type="button"
              className="text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline"
              onClick={() => {
                const displayTotal = posCurrency.toDisplayValue(quote.total) ?? quote.total;
                setPayments({ cash: String(displayTotal), card: '', credit: '', other: '' });
              }}
            >
              Exact cash ({fmt(quote.total)})
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{(['cash','card','credit','other'] as const).filter(method => settings.allowedMethods.includes(method)).map(method => <label key={method} className="text-xs capitalize">{method} ({posCurrency.currencyCode})<input className={inputClass} type="number" min="0" step="0.01" placeholder="0.00" value={payments[method]} onChange={e => setPayments(old => ({ ...old, [method]: e.target.value }))}/></label>)}</div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-sm">
        <span>Paid {fmt(paidStored)} · Change {fmt(Math.max(0, paidStored - (quote?.total ?? 0)))}</span>
        {quote && paidStored < quote.total && (
          <span className="text-xs font-medium text-amber-700">Remaining due: {fmt(quote.total - paidStored)}</span>
        )}
      </div>
      <button className={`${primary} w-full text-base`} disabled={busy || !currencyReady || !hasPermission('pos.sell') || !cart.length || !location || !quote || taxes.isLoading} onClick={() => void checkout()}>{busy ? 'Processing…' : 'Complete sale'}</button></section></div>}
    {receipt && <section className="pos-print-receipt mx-auto w-full max-w-sm rounded-xl border bg-white p-5 print:border-0" aria-live="polite"><h2 className="text-center text-lg font-semibold">Receipt</h2><p className="text-xs">{posService.getReceiptNumber(receipt)} · {formatDateTime(receipt.at)}</p><p className="text-xs">Customer: {receipt.customerName || (receipt.customerId ? (customerService.getCachedCustomerById(scope, receipt.customerId)?.name || customers.data?.data.find(c => c.id === receipt.customerId)?.name || receipt.customerId) : 'Walk-in')}</p><div className="my-3 border-y py-2 text-sm">{receipt.lines.map(l => <div key={l.productId} className="flex justify-between"><span>{l.name} × {l.quantity}</span><span>{fmt(l.quantity * l.unitPrice)}</span></div>)}</div><p className="text-right text-sm">Tax {fmt(receipt.tax)}</p><p className="text-right font-semibold">Total {fmt(receipt.total)}</p>{receipt.payments.map((p, index) => <p key={index} className="text-right text-xs">{p.method}: {fmt(p.amount)}</p>)}<p className="text-right text-xs">Change {fmt(receipt.change)}</p><p className="mt-3 text-center text-xs">{settings.receiptFooter}</p><button className={`${secondary} mt-3 w-full print:hidden`} disabled={!hasPermission('pos.receipt.reprint')} onClick={() => window.print()}>Print / reprint</button></section>}
    {receipt && <div className="mx-auto flex max-w-sm justify-end print:hidden"><SyncStatusBadge status={sync.getRecordStatus('pos', receipt.id)} /></div>}
  </main>;
}
