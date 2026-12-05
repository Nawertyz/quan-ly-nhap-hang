import { calcPaymentSummary } from '@/lib/accounting';
import { toOrderInput } from '@/features/orders/orderMapping';
import type { SalesOrder } from '@/types';

export interface AttentionItem { order: SalesOrder; amount: number; kind: 'debt' | 'refund' | 'stale' }

const DAY = 86_400_000;

/** Đơn cần chú ý: khách còn nợ (đã giao), khách trả dư/đơn hủy cần hoàn, đơn treo quá `staleDays` ngày chưa giao. */
export function findAttention(orders: SalesOrder[], todayIso: string, staleDays = 7): { debt: AttentionItem[]; refund: AttentionItem[]; stale: AttentionItem[] } {
  const today = Date.parse(todayIso);
  const debt: AttentionItem[] = [], refund: AttentionItem[] = [], stale: AttentionItem[] = [];
  for (const order of orders) {
    const s = calcPaymentSummary(toOrderInput(order));
    if (order.delivery_status === 'delivered' && s.outstanding > 0) debt.push({ order, amount: s.outstanding, kind: 'debt' });
    const due = s.refundDue + s.overpaid;
    if (due > 0) refund.push({ order, amount: due, kind: 'refund' });
    if ((order.delivery_status === 'pending' || order.delivery_status === 'shipping') && (today - Date.parse(order.order_date)) / DAY >= staleDays) {
      stale.push({ order, amount: s.orderTotal, kind: 'stale' });
    }
  }
  debt.sort((a, b) => b.amount - a.amount);
  return { debt, refund, stale };
}
