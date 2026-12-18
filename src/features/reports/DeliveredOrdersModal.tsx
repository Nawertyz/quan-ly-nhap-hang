import { Link } from 'react-router-dom';
import { Modal } from '@/components/ui/Modal';
import { formatVND } from '@/lib/currency';
import { formatDate } from '@/lib/date';
import { DELIVERY_METHOD_LABEL } from '@/types';
import type { OrderRow } from './buildReport';

/** Danh sách đơn thành công trong kỳ (lọc theo hình thức giao hoặc tất cả): khách + SĐT, tiền đơn hàng, địa chỉ, giao hàng. */
export function DeliveredOrdersModal({ open, onClose, title, rows, rangeLabel }: { open: boolean; onClose: () => void; title: string; rows: OrderRow[]; rangeLabel: string }) {
  const total = rows.reduce((a, r) => a + r.f.goodsRevenue, 0);
  return (
    <Modal open={open} onClose={onClose} title={title} size="lg">
      <p className="mb-3 text-xs text-stone-500">Đơn giao thành công trong {rangeLabel}. Tiền đơn hàng là tiền bán hàng (chưa gồm phí ship), khớp với số trên báo cáo.</p>
      {rows.length === 0 ? <p className="py-6 text-center text-sm text-stone-500">Không có đơn nào trong kỳ.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs uppercase text-stone-500">
                <th className="py-2 pr-3">Khách hàng</th><th className="py-2 pr-3 text-right">Tiền đơn hàng</th><th className="py-2 pr-3">Địa chỉ</th><th className="py-2">Giao hàng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map(({ order, f }) => (
                <tr key={order.id} className="align-top">
                  <td className="py-2 pr-3">
                    <p className="font-medium">{order.customers?.name ?? '—'}</p>
                    {order.customers?.phone && <p className="text-xs text-stone-500">{order.customers.phone}</p>}
                    <Link to={`/orders/${order.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{order.order_code}</Link>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatVND(f.goodsRevenue)}</td>
                  <td className="py-2 pr-3 text-stone-700">{order.customers?.address || <span className="text-stone-500">—</span>}</td>
                  <td className="py-2">
                    <p>{DELIVERY_METHOD_LABEL[order.delivery_method]}</p>
                    {order.delivered_at && <p className="text-xs text-stone-500">{formatDate(order.delivered_at)}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-stone-200 font-bold">
                <td className="py-2 pr-3">Tổng ({rows.length} đơn)</td>
                <td className="py-2 pr-3 text-right tabular-nums">{formatVND(total)}</td><td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Modal>
  );
}
