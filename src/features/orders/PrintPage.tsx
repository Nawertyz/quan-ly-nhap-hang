import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { Logo } from '@/components/shared/Brand';
import { Button } from '@/components/ui/Button';
import { ErrorState, LoadingState } from '@/components/ui/LoadingState';
import { useStore } from '@/features/auth/StoreProvider';
import { useResource } from '@/hooks/useResource';
import { calcPaymentSummary } from '@/lib/accounting';
import { formatVND } from '@/lib/currency';
import { formatDate } from '@/lib/date';
import { getOrder } from './orders.service';
import { toOrderInput } from './orderMapping';
import { DELIVERY_METHOD_LABEL } from '@/types';

/** Hóa đơn / phiếu giao hàng để in (Ctrl+P → in hoặc "Lưu thành PDF"). Phiếu giao không hiện giá vốn. */
export default function PrintPage() {
  const { id = '' } = useParams();
  const [sp] = useSearchParams();
  const slip = sp.get('type') === 'delivery';
  const { store } = useStore();
  const res = useResource(() => getOrder(id), [id]);
  const o = res.data;
  if (res.error && !o) return <div className="p-6"><ErrorState message={res.error} onRetry={res.reload} /></div>;
  if (!o) return <div className="p-6"><LoadingState /></div>;

  const s = calcPaymentSummary(toOrderInput(o));
  const items = (o.sales_order_items ?? []).filter((i) => i.quantity - (i.returned_quantity ?? 0) > 0);
  const goods = s.orderTotal - o.customer_shipping_fee_vnd;
  // Phiếu giao hàng: số tiền khách còn phải trả khi nhận hàng (thu hộ COD)
  return (
    <div className="mx-auto max-w-[800px] bg-white p-6 text-slate-900 print:p-0">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link to={`/orders/${o.id}`} className="text-sm text-brand-700 hover:underline">← Quay lại đơn</Link>
        <div className="flex gap-2">
          <Link to={`/orders/${o.id}/print${slip ? '' : '?type=delivery'}`} className="btn btn-secondary btn-sm">{slip ? 'Xem hóa đơn' : 'Xem phiếu giao hàng'}</Link>
          <Button size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" />In / Lưu PDF</Button>
        </div>
      </div>

      <header className="flex items-center gap-3 border-b border-slate-300 pb-3">
        <Logo className="h-14 w-14" />
        <div>
          <h1 className="text-xl font-bold">{store.name}</h1>
          <p className="text-xs text-slate-600">ĐT 033.789.3954 · instagram: naw.store · Hà Nội</p>
        </div>
        <div className="ml-auto text-right">
          <p className="text-lg font-bold uppercase">{slip ? 'Phiếu giao hàng' : 'Hóa đơn bán hàng'}</p>
          <p className="text-sm">Số: {o.order_code}</p>
          <p className="text-xs text-slate-600">Ngày {formatDate(o.order_date)}</p>
        </div>
      </header>

      <section className="my-4 grid grid-cols-2 gap-4 text-sm">
        <div>
          <p className="font-semibold">Khách hàng</p>
          <p>{o.customers?.name ?? '—'}</p>
          {o.customers?.phone && <p>ĐT: {o.customers.phone}</p>}
          {o.customers?.address && <p>Địa chỉ: {o.customers.address}</p>}
        </div>
        <div>
          <p className="font-semibold">Giao hàng</p>
          <p>{DELIVERY_METHOD_LABEL[o.delivery_method]}{o.carrier_name ? ` – ${o.carrier_name}` : ''}</p>
          {o.tracking_number && <p>Mã vận đơn: {o.tracking_number}</p>}
        </div>
      </section>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-y border-slate-400 bg-slate-50 text-left">
            <th className="py-1.5 pr-2">#</th><th className="pr-2">Sản phẩm</th><th className="pr-2 text-right">SL</th>
            {!slip && <><th className="pr-2 text-right">Đơn giá</th><th className="text-right">Thành tiền</th></>}
          </tr>
        </thead>
        <tbody>
          {items.map((i, idx) => {
            const q = i.quantity - (i.returned_quantity ?? 0);
            return (
              <tr key={i.id} className="border-b border-slate-200">
                <td className="py-1.5 pr-2">{idx + 1}</td>
                <td className="pr-2">{i.product_name_snapshot}<span className="ml-1 text-xs text-slate-500">{i.sku_snapshot}</span></td>
                <td className="pr-2 text-right">{q}</td>
                {!slip && <><td className="pr-2 text-right">{formatVND(i.selling_price_vnd)}</td><td className="text-right">{formatVND(q * i.selling_price_vnd)}</td></>}
              </tr>
            );
          })}
        </tbody>
      </table>

      <dl className="ml-auto mt-3 w-72 space-y-1 text-sm">
        {!slip && <div className="flex justify-between"><dt>Tiền hàng</dt><dd>{formatVND(goods)}</dd></div>}
        {!slip && <div className="flex justify-between"><dt>Phí vận chuyển</dt><dd>{formatVND(o.customer_shipping_fee_vnd)}</dd></div>}
        {!slip && <div className="flex justify-between border-t border-slate-400 pt-1 font-bold"><dt>Tổng cộng</dt><dd>{formatVND(s.orderTotal)}</dd></div>}
        <div className="flex justify-between"><dt>Đã thanh toán</dt><dd>{formatVND(s.held)}</dd></div>
        <div className="flex justify-between text-base font-bold"><dt>{slip ? 'Thu hộ khi giao (COD)' : 'Còn phải thanh toán'}</dt><dd>{formatVND(s.outstanding)}</dd></div>
      </dl>

      {o.notes && <p className="mt-4 text-sm"><span className="font-semibold">Ghi chú:</span> {o.notes}</p>}
      <p className="mt-8 text-center text-xs text-slate-500">Cảm ơn quý khách đã ủng hộ {store.name}!</p>
    </div>
  );
}
