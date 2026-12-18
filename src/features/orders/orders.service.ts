import { get, patch, post } from '@/lib/api';
import type { Customer, PaymentKind, PaymentMethod, SalesOrder } from '@/types';
import type { OrderFormValues } from '@/schemas';
import { isCarrierMethod } from '@/lib/accounting';

export async function listOrders(storeId: string): Promise<SalesOrder[]> {
  return get<SalesOrder[]>(`/stores/${storeId}/orders`);
}

export async function getOrder(id: string): Promise<SalesOrder> {
  return get<SalesOrder>(`/orders/${id}`);
}

export async function saveOrder(storeId: string, v: OrderFormValues, existing?: SalesOrder): Promise<string> {
  const payload = {
    id: existing?.id ?? null,
    expected_version: existing?.version ?? null,
    customer_id: v.customer_id || null,
    customer_name: v.customer_name?.trim() || null,
    customer_phone: v.customer_phone?.trim() || null,
    customer_address: v.customer_address?.trim() || null,
    order_date: v.order_date,
    delivery_method: v.delivery_method,
    carrier_name: v.delivery_method === 'pickup' ? null : v.carrier_name?.trim() || null,
    tracking_number: isCarrierMethod(v.delivery_method) ? v.tracking_number?.trim() || null : null,
    customer_shipping_fee_vnd: v.customer_shipping_fee_vnd,
    actual_shipping_cost_vnd: v.delivery_method === 'pickup' ? null : v.actual_shipping_cost_vnd,
    deposit_amount_vnd: existing ? 0 : v.deposit_amount_vnd,
    deposit_method: v.deposit_method,
    notes: v.notes?.trim() || null,
    items: v.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, selling_price_vnd: i.selling_price_vnd })),
  };
  const res = await post<{ id: string }>(`/stores/${storeId}/orders/save`, payload);
  return res.id;
}

export async function deliverOrder(id: string): Promise<void> {
  await post(`/orders/${id}/deliver`);
}

export type DepositAction = 'keep' | 'refund' | null;

/**
 * Hủy đơn. shipped: chỉ có tác dụng với đơn "Đã tạo" (đang giao / đã giao luôn là đã gửi).
 * depositAction: 'keep' = khách mất cọc (giữ lại), 'refund' = hoàn cọc, null = xử lý sau ở phần Thanh toán.
 */
export async function cancelOrder(id: string, reason: string, opts: { shipped?: boolean; depositAction?: DepositAction } = {}): Promise<void> {
  await post(`/orders/${id}/cancel`, { reason: reason || null, shipped: opts.shipped ?? null, deposit_action: opts.depositAction ?? null });
}

/** Chỉnh lại "đã gửi hàng" của đơn đã hủy (chọn nhầm lúc hủy). */
export async function setOrderShipped(id: string, shipped: boolean): Promise<void> {
  await post(`/orders/${id}/shipped`, { shipped });
}

export async function addPayment(_storeId: string, orderId: string, input: { kind: PaymentKind; amount: number; method: PaymentMethod; date: string; note?: string }): Promise<void> {
  await post(`/orders/${orderId}/payments`, {
    kind: input.kind, amount_vnd: input.amount, payment_method: input.method, payment_date: input.date, note: input.note?.trim() || null,
  });
}

export async function markShipping(id: string): Promise<void> {
  await post(`/orders/${id}/ship`);
}

/** Cập nhật thông tin vận chuyển/ghi chú (cả đơn đã giao, vd. nhập phí ship thực tế sau). Có khóa phiên bản. */
export async function updateShippingInfo(order: SalesOrder, info: { carrier_name: string | null; tracking_number: string | null; actual_shipping_cost_vnd: number | null; notes: string | null }): Promise<void> {
  await patch(`/orders/${order.id}/shipping-info`, { ...info, expected_version: order.version });
}

export async function listCustomerChoices(storeId: string): Promise<Customer[]> {
  return get<Customer[]>(`/stores/${storeId}/customers`);
}

export async function returnItems(orderId: string, items: { item_id: string; quantity: number }[], note: string): Promise<void> {
  await post(`/orders/${orderId}/returns`, { items, note: note || null });
}
