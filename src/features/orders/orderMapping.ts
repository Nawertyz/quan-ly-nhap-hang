import { calcOrderTotal, type OrderInput } from '@/lib/accounting';
import type { Product, SalesOrder } from '@/types';

/** Đã gửi hàng: có shipped_at, hoặc đang giao / đã giao (dữ liệu cũ chưa có cờ). */
export function isShipped(o: Pick<SalesOrder, 'shipped_at' | 'delivery_status'>): boolean {
  return o.shipped_at != null || o.delivery_status === 'shipping' || o.delivery_status === 'delivered';
}

/**
 * Chuyển bản ghi đơn hàng từ database sang đầu vào của module kế toán.
 * Đơn đã giao dùng giá vốn đã chốt (snapshot); đơn chưa giao ước tính theo giá vốn hiện tại của sản phẩm
 * (null nếu sản phẩm chưa từng nhập kho => giá vốn "chưa biết").
 */
export function toOrderInput(o: SalesOrder, products?: Map<string, Product>): OrderInput {
  const delivered = o.delivery_status === 'delivered';
  return {
    deliveryMethod: o.delivery_method,
    deliveryStatus: o.delivery_status,
    customerShippingFeeVnd: o.customer_shipping_fee_vnd,
    actualShippingCostVnd: o.actual_shipping_cost_vnd,
    shipped: isShipped(o),
    items: (o.sales_order_items ?? []).map((i) => {
      const current = products?.get(i.product_id)?.avg_cost_vnd;
      return {
        quantity: i.quantity - (i.returned_quantity ?? 0),
        sellingPriceVnd: i.selling_price_vnd,
        unitCostVnd: delivered ? i.unit_cost_vnd_snapshot : (i.unit_cost_vnd_snapshot ?? (current ? current : null)),
      };
    }),
    payments: (o.payments ?? []).map((p) => ({ kind: p.kind, amountVnd: p.amount_vnd, isDeposit: p.is_deposit })),
  };
}

export function orderTotalOf(o: SalesOrder): number {
  return calcOrderTotal(
    (o.sales_order_items ?? []).map((i) => ({ quantity: i.quantity - (i.returned_quantity ?? 0), sellingPriceVnd: i.selling_price_vnd })),
    o.customer_shipping_fee_vnd,
  );
}
