import { fetchAll, supabase, unwrap } from '@/lib/supabase';
import type { Customer, PaymentKind, PaymentMethod, SalesOrder } from '@/types';
import type { OrderFormValues } from '@/schemas';
import { isCarrierMethod } from '@/lib/accounting';

const SELECT = '*, customers(id, name, phone, address), sales_order_items(*), payments(*)';

export async function listOrders(storeId: string): Promise<SalesOrder[]> {
  return fetchAll<SalesOrder>(() => supabase.from('sales_orders').select(SELECT).eq('store_id', storeId)
    .order('order_date', { ascending: false }).order('created_at', { ascending: false }).order('id'));
}

export async function getOrder(id: string): Promise<SalesOrder> {
  const res = await supabase.from('sales_orders').select(SELECT).eq('id', id).single();
  return unwrap<SalesOrder>(res);
}

export async function saveOrder(storeId: string, v: OrderFormValues, existing?: SalesOrder): Promise<string> {
  const payload = {
    store_id: storeId,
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
  const { data, error } = await supabase.rpc('save_sales_order', { p_payload: payload });
  if (error) throw error;
  return data as string;
}

export async function deliverOrder(id: string): Promise<void> {
  const { error } = await supabase.rpc('deliver_sales_order', { p_id: id });
  if (error) throw error;
}

export type DepositAction = 'keep' | 'refund' | null;

/**
 * Hủy đơn. shipped: chỉ có tác dụng với đơn "Đã tạo" (đang giao / đã giao luôn là đã gửi).
 * depositAction: 'keep' = khách mất cọc (giữ lại), 'refund' = hoàn cọc, null = xử lý sau ở phần Thanh toán.
 */
export async function cancelOrder(id: string, reason: string, opts: { shipped?: boolean; depositAction?: DepositAction } = {}): Promise<void> {
  const { error } = await supabase.rpc('cancel_sales_order', {
    p_id: id, p_reason: reason || null, p_shipped: opts.shipped ?? null, p_deposit_action: opts.depositAction ?? null,
  });
  if (error) throw error;
}

/** Chỉnh lại "đã gửi hàng" của đơn đã hủy (chọn nhầm lúc hủy). */
export async function setOrderShipped(id: string, shipped: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_order_shipped', { p_id: id, p_shipped: shipped });
  if (error) throw error;
}

export async function addPayment(storeId: string, orderId: string, input: { kind: PaymentKind; amount: number; method: PaymentMethod; date: string; note?: string }): Promise<void> {
  const { error } = await supabase.from('payments').insert({
    store_id: storeId, sales_order_id: orderId, kind: input.kind, amount_vnd: input.amount,
    payment_method: input.method, payment_date: input.date, note: input.note?.trim() || null,
  });
  if (error) throw error;
}

export async function markShipping(id: string): Promise<void> {
  const { error } = await supabase.rpc('mark_order_shipping', { p_id: id });
  if (error) throw error;
}

/** Cập nhật thông tin vận chuyển/ghi chú (cả đơn đã giao, vd. nhập phí ship thực tế sau). Có khóa phiên bản. */
export async function updateShippingInfo(order: SalesOrder, patch: { carrier_name: string | null; tracking_number: string | null; actual_shipping_cost_vnd: number | null; notes: string | null }): Promise<void> {
  const res = await supabase.from('sales_orders').update(patch).eq('id', order.id).eq('version', order.version).select('id');
  if (unwrap<unknown[]>(res).length === 0) throw new Error('VERSION_CONFLICT: đơn hàng đã được cập nhật ở thiết bị khác');
}

export async function listCustomerChoices(storeId: string): Promise<Customer[]> {
  return fetchAll<Customer>(() => supabase.from('customers').select('*').eq('store_id', storeId).order('name', { ascending: true }).order('id'));
}

export async function returnItems(orderId: string, items: { item_id: string; quantity: number }[], note: string): Promise<void> {
  const { error } = await supabase.rpc('return_sales_items', { p_order: orderId, p_items: items, p_note: note || null });
  if (error) throw error;
}
