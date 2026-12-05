import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Pencil, Printer, Truck, Undo2, XCircle } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Input, MoneyInput, Textarea } from '@/components/ui/Input';
import { DeliveryBadge, PaymentBadge } from '@/components/ui/StatusBadge';
import { ErrorState, LoadingState } from '@/components/ui/LoadingState';
import { useStore } from '@/features/auth/StoreProvider';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { calcOrderFinancials, calcPaymentSummary, isCarrierMethod } from '@/lib/accounting';
import { formatNumber, formatVND } from '@/lib/currency';
import { formatDate, formatDateTime } from '@/lib/date';
import { listProducts } from '@/features/products/products.service';
import { cancelOrder, deliverOrder, getOrder, markShipping, setOrderShipped, updateShippingInfo, type DepositAction } from './orders.service';
import { isShipped, toOrderInput } from './orderMapping';
import { OrderForm } from './OrderForm';
import { ReturnModal } from './ReturnModal';
import { PaymentSection } from './PaymentSection';
import { DELIVERY_METHOD_LABEL, type SalesItem, type SalesOrder } from '@/types';

function ShippingForm({ order, onSaved }: { order: SalesOrder; onSaved: () => void }) {
  const run = useAction();
  const { canWrite } = useStore();
  const [carrier, setCarrier] = useState(order.carrier_name ?? '');
  const [tracking, setTracking] = useState(order.tracking_number ?? '');
  const [cost, setCost] = useState<number | null>(order.actual_shipping_cost_vnd);
  const [notes, setNotes] = useState(order.notes ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await run(() => updateShippingInfo(order, { carrier_name: carrier.trim() || null, tracking_number: tracking.trim() || null, actual_shipping_cost_vnd: cost, notes: notes.trim() || null }), 'Đã lưu thông tin vận chuyển');
    setBusy(false);
    if (r.ok) onSaved();
  };
  const hasShipping = order.delivery_method !== 'pickup';
  return (
    <div className="space-y-3">
      {isCarrierMethod(order.delivery_method) && <>
        {order.delivery_method === 'other' && <Input label="Tên đơn vị vận chuyển" value={carrier} onChange={(e) => setCarrier(e.target.value)} disabled={!canWrite} />}
        <Input label="Mã vận đơn" value={tracking} onChange={(e) => setTracking(e.target.value)} disabled={!canWrite} />
      </>}
      {hasShipping && <MoneyInput label="Phí vận chuyển thực tế" hint="Chi phí cửa hàng thực trả; để trống nếu chưa biết" value={cost} onChange={setCost} disabled={!canWrite} />}
      <Textarea label="Ghi chú" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canWrite} />
      {canWrite && <Button size="sm" loading={busy} onClick={() => void save()}>Lưu thông tin</Button>}
    </div>
  );
}

export default function OrderDetailPage() {
  const { id = '' } = useParams();
  const { store, canWrite } = useStore();
  const run = useAction();
  const res = useResource(() => getOrder(id), [id]);
  const products = useResource(() => listProducts(store.id), [store.id]);
  const [editing, setEditing] = useState(false);
  const [returning, setReturning] = useState(false);
  const [confirm, setConfirm] = useState<'deliver' | 'cancel' | 'ship' | null>(null);
  const [reason, setReason] = useState('');
  const [cancelShipped, setCancelShipped] = useState(false);
  const [depositChoice, setDepositChoice] = useState<'keep' | 'refund' | 'later'>('later');
  const [busy, setBusy] = useState(false);
  const o = res.data;

  if (res.error && !o) return <PageContainer><ErrorState message={res.error} onRetry={res.reload} /></PageContainer>;
  if (!o) return <PageContainer><LoadingState /></PageContainer>;

  const pmap = new Map((products.data ?? []).map((p) => [p.id, p]));
  const input = toOrderInput(o, pmap);
  const f = calcOrderFinancials(input);
  const held = Math.max(0, calcPaymentSummary(input).held);
  const shipped = isShipped(o);
  const items = o.sales_order_items ?? [];
  const open = o.delivery_status === 'pending' || o.delivery_status === 'shipping';

  const doConfirm = async () => {
    setBusy(true);
    const kind = confirm;
    const r = await run(
      () => (kind === 'deliver' ? deliverOrder(o.id) : kind === 'ship' ? markShipping(o.id) : cancelOrder(o.id, reason, {
        shipped: o.delivery_status === 'pending' ? cancelShipped : undefined,
        depositAction: held > 0 && depositChoice !== 'later' ? (depositChoice as DepositAction) : null,
      })),
      kind === 'deliver' ? 'Đã giao thành công' : kind === 'ship' ? 'Đã chuyển sang đang giao' : 'Đã hủy đơn',
    );
    setBusy(false);
    if (r.ok) { setConfirm(null); setReason(''); setCancelShipped(false); setDepositChoice('later'); res.reload(); products.reload(); }
  };

  const toggleShipped = async (value: boolean) => {
    setBusy(true);
    const r = await run(() => setOrderShipped(o.id, value), value ? 'Đã đánh dấu đã gửi hàng' : 'Đã đánh dấu chưa gửi hàng');
    setBusy(false);
    if (r.ok) res.reload();
  };

  const cols: Column<SalesItem>[] = [
    { key: 'p', header: 'Sản phẩm', cell: (i) => <div><p className="font-medium text-slate-900">{i.product_name_snapshot}</p><p className="text-xs text-slate-500">{i.sku_snapshot}</p></div> },
    { key: 'q', header: 'SL', align: 'right', cell: (i) => <span>{formatNumber(i.quantity)}{(i.returned_quantity ?? 0) > 0 && <span className="block text-xs text-amber-600">trả {i.returned_quantity}</span>}</span> },
    { key: 'u', header: 'Đơn giá', align: 'right', cell: (i) => formatVND(i.selling_price_vnd) },
    { key: 't', header: 'Thành tiền', align: 'right', cell: (i) => formatVND((i.quantity - (i.returned_quantity ?? 0)) * i.selling_price_vnd) },
    { key: 'c', header: 'Giá vốn', align: 'right', cell: (i) => (i.unit_cost_vnd_snapshot == null ? <span className="text-slate-400">Chưa chốt</span> : formatVND(i.unit_cost_vnd_snapshot)), hideOnMobile: true },
  ];

  return (
    <PageContainer>
      <Link to="/orders" className="mb-2 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><ArrowLeft className="h-4 w-4" />Danh sách đơn</Link>
      <PageHeader title={`Đơn ${o.order_code}`} subtitle={`${o.customers?.name ?? '—'}${o.customers?.phone ? ` · ${o.customers.phone}` : ''} · ${formatDate(o.order_date)} · ${DELIVERY_METHOD_LABEL[o.delivery_method]}`}
        actions={<>
          <DeliveryBadge status={o.delivery_status} /><PaymentBadge status={o.payment_status} />
          <Link to={`/orders/${o.id}/print`} className="btn btn-secondary btn-sm"><Printer className="h-4 w-4" />In hóa đơn</Link>
          {canWrite && o.delivery_status === 'delivered' && items.some((i) => i.quantity > (i.returned_quantity ?? 0)) && <Button variant="secondary" size="sm" onClick={() => setReturning(true)}><Undo2 className="h-4 w-4" />Trả hàng</Button>}
          {canWrite && open && <>
            {o.delivery_status === 'pending' && <Button variant="secondary" size="sm" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" />Sửa</Button>}
            {o.delivery_status === 'pending' && <Button variant="secondary" size="sm" onClick={() => setConfirm('ship')}><Truck className="h-4 w-4" />Đang giao</Button>}
            <Button size="sm" onClick={() => setConfirm('deliver')}><Check className="h-4 w-4" />Giao thành công</Button>
          </>}
          {canWrite && o.delivery_status !== 'cancelled' && <Button variant="danger" size="sm" onClick={() => setConfirm('cancel')}><XCircle className="h-4 w-4" />Hủy đơn</Button>}
        </>} />

      {o.delivery_status === 'cancelled' && (
        <div className="mb-4 space-y-1 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p>Đơn đã hủy lúc {formatDateTime(o.cancelled_at)}{o.cancel_reason ? `: ${o.cancel_reason}` : ''}. Đơn hủy không tính doanh thu.</p>
          <p>
            {shipped ? 'Hủy sau khi đã gửi hàng: chỉ trừ phí ship thực tế đã phát sinh (nhập ở mục Vận chuyển).' : 'Hủy trước khi gửi hàng: không phát sinh phí ship.'}
            {canWrite && !o.delivered_at && <> <button type="button" disabled={busy} onClick={() => void toggleShipped(!shipped)} className="font-semibold underline disabled:opacity-50">{shipped ? 'Thực tế chưa gửi hàng' : 'Thực tế đã gửi hàng'}</button></>}
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Sản phẩm" padded={false}><DataTable columns={cols} rows={items} rowKey={(i) => i.id} pageSize={20} /></Card>
          <PaymentSection order={o} onChanged={res.reload} />
        </div>
        <div className="space-y-4">
          <Card title={f.recognized ? 'Doanh thu & lợi nhuận (đã ghi nhận)' : 'Dự kiến (chưa ghi nhận)'}>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt>Doanh thu bán hàng</dt><dd>{formatVND(f.goodsRevenue)}</dd></div>
              <div className="flex justify-between"><dt>Tiền ship khách trả</dt><dd>{formatVND(f.shippingFeeRevenue)}</dd></div>
              <div className="flex justify-between font-semibold"><dt>Tổng doanh thu</dt><dd>{formatVND(f.totalRevenue)}</dd></div>
              <div className="flex justify-between"><dt>Giá vốn hàng bán</dt><dd>{f.costKnown ? formatVND(f.cogs) : 'Chưa đủ dữ liệu'}</dd></div>
              <div className="flex justify-between"><dt>Chi phí vận chuyển thực tế</dt><dd>{o.delivery_status === 'cancelled' && !shipped ? <span className="text-slate-500">0 (chưa gửi hàng)</span> : o.actual_shipping_cost_vnd == null ? <span className="text-amber-600">Chưa nhập</span> : formatVND(f.shippingCost)}</dd></div>
              {o.delivery_status === 'cancelled' && <div className="flex justify-between"><dt>Cọc giữ lại (khách mất cọc)</dt><dd>{formatVND(f.forfeitedIncome)}</dd></div>}
              <div className={`flex justify-between border-t border-brand-100 pt-2 text-base font-bold ${f.profit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}><dt>Lợi nhuận đơn</dt><dd>{formatVND(f.profit)}</dd></div>
            </dl>
          </Card>
          <Card title="Vận chuyển & ghi chú"><ShippingForm key={o.version} order={o} onSaved={res.reload} /></Card>
        </div>
      </div>

      {returning && <ReturnModal order={o} open onClose={() => setReturning(false)} onDone={() => { setReturning(false); res.reload(); products.reload(); }} />}
      {editing && <OrderForm open order={o} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); res.reload(); }} />}
      <ConfirmDialog open={confirm !== null} loading={busy} danger={confirm === 'cancel'}
        title={confirm === 'deliver' ? 'Xác nhận giao thành công' : confirm === 'ship' ? 'Chuyển sang đang giao' : 'Hủy đơn hàng'}
        confirmLabel={confirm === 'deliver' ? 'Giao thành công' : confirm === 'ship' ? 'Xác nhận' : 'Hủy đơn'} onConfirm={() => void doConfirm()} onCancel={() => setConfirm(null)}>
        {confirm === 'deliver' && 'Hệ thống sẽ trừ tồn kho và chốt giá vốn, ghi nhận doanh thu của đơn. Thao tác chỉ thực hiện được một lần.'}
        {confirm === 'ship' && 'Đơn chuyển sang "Đang giao". Tồn kho đã được trừ từ lúc tạo đơn.'}
        {confirm === 'cancel' && (
          <div className="space-y-3">
            <p>{o.delivery_status === 'delivered' ? 'Đơn đã giao: phần hàng chưa trả sẽ được hoàn lại tồn kho.' : 'Giao không thành công: hàng sẽ được cộng lại vào tồn kho.'} Tiền khách đã trả sẽ hiển thị là khoản cần hoàn, bạn xử lý (hoàn hoặc giữ lại) trong phần Thanh toán.</p>
            <Input label="Lý do hủy" value={reason} onChange={(e) => setReason(e.target.value)} />
            {o.delivery_status === 'pending' && (
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={cancelShipped} onChange={(e) => setCancelShipped(e.target.checked)} />
                <span>Hàng đã được gửi đi trước khi hủy<span className="block text-xs text-slate-500">Nếu đã gửi, phí ship thực tế (nhập ở mục Vận chuyển) sẽ được tính là chi phí. Chưa gửi thì không trừ ship.</span></span>
              </label>
            )}
            {o.delivery_status !== 'pending' && <p className="text-xs text-slate-500">Đơn đã gửi hàng: phí ship thực tế đã phát sinh sẽ được tính là chi phí.</p>}
            {held > 0 && (
              <fieldset className="space-y-1">
                <legend className="mb-1 font-medium">Tiền khách đang để ở cửa hàng: {formatVND(held)}</legend>
                <label className="flex items-center gap-2"><input type="radio" name="deposit-choice" checked={depositChoice === 'keep'} onChange={() => setDepositChoice('keep')} />Khách mất cọc (giữ lại, tính là thu nhập)</label>
                <label className="flex items-center gap-2"><input type="radio" name="deposit-choice" checked={depositChoice === 'refund'} onChange={() => setDepositChoice('refund')} />Hoàn lại cho khách</label>
                <label className="flex items-center gap-2"><input type="radio" name="deposit-choice" checked={depositChoice === 'later'} onChange={() => setDepositChoice('later')} />Xử lý sau ở phần Thanh toán</label>
              </fieldset>
            )}
          </div>
        )}
      </ConfirmDialog>
    </PageContainer>
  );
}
