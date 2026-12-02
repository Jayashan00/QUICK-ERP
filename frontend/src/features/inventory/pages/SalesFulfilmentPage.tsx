import { useMemo, useState, type ReactNode } from "react";
import {
  ClipboardList,
  Clock,
  Package,
  Play,
  Truck,
} from "lucide-react";
import {
  useSalesCustomerOptions,
  useSalesMutations,
  useSalesOrders,
  useSalesProductOptions,
} from "@/features/sales";
import { DeliveryFormModal } from "@/features/sales/components/SalesForms";
import type { SalesOrder } from "@/features/sales";
import { Button } from "@/shared/components/common/Button";
import { Modal } from "@/shared/components/common/Modal";
import { Textarea } from "@/shared/components/forms/Textarea";
import { StatusBadge } from "@/shared/components/common/StatusBadge";
import { PageContainer } from "@/shared/components/layout/PageContainer";
import { PageHeader } from "@/shared/components/layout/PageHeader";
import { useTenantCurrency } from "@/features/settings/finance/currency";
import { appToast } from "@/shared/utils/toast";
import { getErrorMessage } from "@/shared/utils/errors";
import { useWarehouseOptions } from "../hooks/useWarehouseManagement";

const primaryBtnClass =
  "bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]";

export function SalesFulfilmentPage() {
  const orders = useSalesOrders({ branchId: "all", pageSize: 100 });
  const products = useSalesProductOptions();
  const customers = useSalesCustomerOptions();
  const warehouses = useWarehouseOptions();
  const mutations = useSalesMutations();
  const currency = useTenantCurrency();
  const [deliveryOrderId, setDeliveryOrderId] = useState("");
  const [viewingOrder, setViewingOrder] = useState<SalesOrder | null>(null);
  const [returnMode, setReturnMode] = useState(false);
  const [returnReason, setReturnReason] = useState("");

  const fulfilmentOrders = useMemo(() => {
    const rows = orders.data?.data ?? [];
    if (!products.data) return [];
    return rows.filter(
      (order) =>
        ["confirmed", "processing"].includes(order.status) &&
        order.items.some((line) => {
          const product = products.data?.find((item) => item.id === line.productId);
          return product?.type !== "service";
        }),
    );
  }, [orders.data?.data, products.data]);

  const waitingCount = fulfilmentOrders.filter((order) => order.status === "confirmed").length;
  const processingCount = fulfilmentOrders.filter((order) => order.status === "processing").length;

  const startProcessing = async (order: SalesOrder) => {
    try {
      await mutations.transitionOrder(order.id, "process");
      appToast.success(`${order.referenceNumber} is now processing.`);
      return true;
    } catch (error) {
      appToast.error(getErrorMessage(error, "Unable to start order processing."));
      return false;
    }
  };

  const closeOrder = () => {
    setViewingOrder(null);
    setReturnMode(false);
    setReturnReason("");
  };

  const returnToSales = async (order: SalesOrder) => {
    const reason = returnReason.trim();
    if (reason.length < 5) {
      appToast.error("Enter a return reason of at least 5 characters for Sales.");
      return;
    }
    try {
      await mutations.transitionOrder(order.id, "return_to_sales", reason);
      appToast.success(`${order.referenceNumber} returned to Sales for correction.`);
      closeOrder();
    } catch (error) {
      appToast.error(getErrorMessage(error, "Unable to return the order to Sales."));
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Sales Fulfilment"
        description="Prepare confirmed product orders for warehouse delivery."
      />

      {/* KPI Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#6d28d9] text-white shadow-sm">
            <Truck size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Fulfilment Queue
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{fulfilmentOrders.length}</p>
            <p className="mt-1 text-xs text-slate-500">Confirmed &amp; active orders</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-white shadow-sm">
            <Clock size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Waiting to Start
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{waitingCount}</p>
            <p className="mt-1 text-xs text-slate-500">Ready for Inventory Manager</p>
          </div>
        </div>

        <div className="glass-card flex items-start gap-4 rounded-2xl p-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white shadow-sm">
            <Play size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              In Processing
            </span>
            <p className="mt-1 text-2xl font-bold text-slate-900">{processingCount}</p>
            <p className="mt-1 text-xs text-slate-500">Being picked &amp; packed</p>
          </div>
        </div>
      </div>

      {/* Status Banners */}
      {waitingCount > 0 && (
        <div className="glass-card mb-4 rounded-2xl border-amber-200/80 bg-amber-50/70 px-4 py-3 text-sm font-medium text-amber-900">
          {waitingCount} sales order{waitingCount === 1 ? "" : "s"} {waitingCount === 1 ? "is" : "are"} waiting for the Inventory Manager to start processing.
        </div>
      )}
      {processingCount > 0 && (
        <div className="glass-card mb-4 rounded-2xl border-purple-200/80 bg-purple-50/70 px-4 py-3 text-sm font-medium text-[#5b21b6]">
          {processingCount} sales order{processingCount === 1 ? "" : "s"} {processingCount === 1 ? "is" : "are"} currently being processed by Inventory.
        </div>
      )}

      {/* Orders Table */}
      <div className="glass-card overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Status</th>
                <th>Customer</th>
                <th>Warehouse</th>
                <th className="text-right">Items</th>
                <th className="text-right">Total</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {fulfilmentOrders.map((order) => {
                const customerName =
                  customers.data?.find((item) => item.id === order.customerId)?.name ??
                  order.customerName ??
                  order.customerId;
                const warehouseName =
                  warehouses.data?.find((item) => item.id === order.warehouseId)?.name ??
                  order.warehouseId ??
                  "—";
                return (
                  <tr key={order.id}>
                    <td>
                      <button
                        type="button"
                        className="inline-flex whitespace-nowrap rounded-lg bg-purple-50 px-2.5 py-1 font-mono text-xs font-semibold text-[#6d28d9] hover:bg-purple-100"
                        onClick={() => setViewingOrder(order)}
                      >
                        {order.referenceNumber}
                      </button>
                    </td>
                    <td>
                      <StatusBadge status={order.status} />
                    </td>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#7c3aed] text-xs font-bold text-white shadow-2xs">
                          {customerName.charAt(0).toUpperCase()}
                        </span>
                        <span className="font-semibold text-slate-900">{customerName}</span>
                      </div>
                    </td>
                    <td className="text-slate-700">{warehouseName}</td>
                    <td className="text-right font-medium text-slate-700">{order.items.length}</td>
                    <td className="whitespace-nowrap text-right font-semibold text-slate-900">
                      {currency.formatMoneyInCurrency(order.totalAmount, order.currency)}
                    </td>
                    <td>
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setViewingOrder(order)}
                        >
                          View Order
                        </Button>
                        {order.status === "processing" && (
                          <Button
                            size="sm"
                            variant="primary"
                            className={primaryBtnClass}
                            onClick={() => setDeliveryOrderId(order.id)}
                          >
                            Complete Delivery
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!orders.isLoading && fulfilmentOrders.length === 0 && (
            <div className="py-12 text-center">
              <Truck size={28} className="mx-auto text-purple-300" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No confirmed product orders are waiting for fulfilment
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Confirmed orders with physical products will appear here.
              </p>
            </div>
          )}
        </div>
      </div>

      <DeliveryFormModal
        isOpen={Boolean(deliveryOrderId)}
        initialOrderId={deliveryOrderId}
        onClose={() => setDeliveryOrderId("")}
      />

      <Modal
        isOpen={Boolean(viewingOrder)}
        onClose={closeOrder}
        title={viewingOrder ? `${viewingOrder.referenceNumber} Order Information` : "Order Information"}
        maxWidth="1050px"
        footer={
          viewingOrder ? (
            <div className="flex w-full flex-wrap justify-end gap-2">
              {returnMode ? (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setReturnMode(false);
                      setReturnReason("");
                    }}
                  >
                    Cancel Return
                  </Button>
                  <Button
                    variant="primary"
                    className={primaryBtnClass}
                    isLoading={mutations.isPending}
                    disabled={returnReason.trim().length < 5}
                    onClick={() => void returnToSales(viewingOrder)}
                  >
                    Return to Sales
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="secondary" onClick={closeOrder}>
                    Close
                  </Button>
                  {["confirmed", "processing"].includes(viewingOrder.status) && (
                    <Button variant="secondary" onClick={() => setReturnMode(true)}>
                      Return to Sales
                    </Button>
                  )}
                  {viewingOrder.status === "confirmed" && (
                    <Button
                      variant="primary"
                      className={primaryBtnClass}
                      isLoading={mutations.isPending}
                      onClick={() => {
                        void startProcessing(viewingOrder).then((started) => {
                          if (started) closeOrder();
                        });
                      }}
                    >
                      Start Processing
                    </Button>
                  )}
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {viewingOrder && (
          <div className="space-y-5">
            {returnMode && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
                <label
                  className="block text-sm font-semibold text-amber-900"
                  htmlFor="inventory-return-reason"
                >
                  Reason for Sales <span className="text-red-600">*</span>
                </label>
                <p className="mt-1 text-xs text-amber-800">
                  Explain the stock issue or correction required. Sales will see this note before editing and resubmitting the order.
                </p>
                <Textarea
                  id="inventory-return-reason"
                  className="mt-3 bg-white"
                  rows={4}
                  maxLength={1000}
                  value={returnReason}
                  onChange={(event) => setReturnReason(event.target.value)}
                  placeholder="Example: Requested quantity is not available at the selected warehouse."
                />
              </div>
            )}

            <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
              <div className="mb-4 flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                  <ClipboardList size={16} aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-slate-900">Order Overview</h3>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <OrderDetail label="Status">
                  <StatusBadge status={viewingOrder.status} />
                </OrderDetail>
                <OrderDetail label="Customer">
                  {customers.data?.find((item) => item.id === viewingOrder.customerId)?.name ??
                    viewingOrder.customerName ??
                    viewingOrder.customerId}
                </OrderDetail>
                <OrderDetail label="Warehouse">
                  {warehouses.data?.find((item) => item.id === viewingOrder.warehouseId)?.name ??
                    viewingOrder.warehouseId ??
                    "—"}
                </OrderDetail>
                <OrderDetail label="Order date">{viewingOrder.orderDate}</OrderDetail>
                <OrderDetail label="Expected delivery">{viewingOrder.expectedDeliveryDate}</OrderDetail>
                <OrderDetail label="Salesperson">{viewingOrder.salespersonName}</OrderDetail>
                <OrderDetail label="Payment terms">{viewingOrder.paymentTerms}</OrderDetail>
                <OrderDetail label="Delivery address">{viewingOrder.deliveryAddress}</OrderDetail>
                <OrderDetail label="Currency">{viewingOrder.currency}</OrderDetail>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
              <div className="mb-3 flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-purple-100 text-[#6d28d9]">
                  <Package size={16} aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-slate-900">Line Items</h3>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white">
                <table className="min-w-full divide-y divide-slate-200/80 text-sm">
                  <thead className="bg-slate-50/80 text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3 text-right">Quantity</th>
                      <th className="px-4 py-3 text-right">Unit price</th>
                      <th className="px-4 py-3 text-right">Discount</th>
                      <th className="px-4 py-3 text-right">Tax</th>
                      <th className="px-4 py-3 text-right">Line total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {viewingOrder.items.map((line) => (
                      <tr key={line.id}>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {products.data?.find((item) => item.id === line.productId)?.name ??
                            line.description ??
                            line.productId}
                        </td>
                        <td className="px-4 py-3 text-right">{line.quantity}</td>
                        <td className="px-4 py-3 text-right">
                          {currency.formatMoneyInCurrency(line.unitPrice, viewingOrder.currency)}
                        </td>
                        <td className="px-4 py-3 text-right">{line.discountPercent}%</td>
                        <td className="px-4 py-3 text-right">{line.taxPercent}%</td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900">
                          {currency.formatMoneyInCurrency(line.total, viewingOrder.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Notes
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                  {viewingOrder.notes || "No order notes."}
                </p>
              </div>
              <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm">
                <OrderTotal
                  label="Subtotal"
                  value={currency.formatMoneyInCurrency(viewingOrder.subtotal, viewingOrder.currency)}
                />
                <OrderTotal
                  label="Discount"
                  value={currency.formatMoneyInCurrency(viewingOrder.discountAmount, viewingOrder.currency)}
                />
                <OrderTotal
                  label="Tax"
                  value={currency.formatMoneyInCurrency(viewingOrder.taxAmount, viewingOrder.currency)}
                />
                <OrderTotal
                  label="Order total"
                  value={currency.formatMoneyInCurrency(viewingOrder.totalAmount, viewingOrder.currency)}
                  emphasized
                />
              </div>
            </div>
          </div>
        )}
      </Modal>
    </PageContainer>
  );
}

function OrderDetail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <div className="mt-1 text-sm font-medium text-slate-900">{children}</div>
    </div>
  );
}

function OrderTotal({
  label,
  value,
  emphasized = false,
}: {
  label: string;
  value: string;
  emphasized?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 ${
        emphasized
          ? "border-t border-slate-200/80 pt-2 font-bold text-[#5b21b6]"
          : "text-slate-600"
      }`}
    >
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
