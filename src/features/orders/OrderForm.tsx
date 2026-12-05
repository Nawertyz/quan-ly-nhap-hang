import { useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, MoneyInput, NumberInput, Select, Textarea } from '@/components/ui/Input';
import { useStore } from '@/features/auth/StoreProvider';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { orderSchema, type OrderFormValues } from '@/schemas';
import { calcGoodsTotal, isCarrierMethod } from '@/lib/accounting';
import { formatNumber, formatVND } from '@/lib/currency';
import { todayStore } from '@/lib/date';
import { listProducts } from '@/features/products/products.service';
import { listCustomerChoices, saveOrder } from './orders.service';
import { DELIVERY_METHOD_LABEL, type DeliveryMethod, type SalesOrder } from '@/types';

interface Props { open: boolean; order?: SalesOrder; onClose: () => void; onSaved: (id: string) => void }

const METHODS = Object.keys(DELIVERY_METHOD_LABEL) as DeliveryMethod[];

export function OrderForm({ open, order, onClose, onSaved }: Props) {
  const { store } = useStore();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const products = useResource(() => listProducts(store.id), [store.id], false);
  const customers = useResource(() => listCustomerChoices(store.id), [store.id], false);
  const { register, control, handleSubmit, setValue, formState: { errors } } = useForm<OrderFormValues>({
    resolver: zodResolver(orderSchema),
    defaultValues: order
      ? {
          customer_id: order.customer_id ?? '', customer_name: '', customer_phone: '', customer_address: '', order_date: order.order_date,
          delivery_method: order.delivery_method, carrier_name: order.carrier_name ?? '', tracking_number: order.tracking_number ?? '',
          customer_shipping_fee_vnd: order.customer_shipping_fee_vnd, actual_shipping_cost_vnd: order.actual_shipping_cost_vnd,
          deposit_amount_vnd: 0, deposit_method: 'cash', notes: order.notes ?? '',
          items: (order.sales_order_items ?? []).map((i) => ({ product_id: i.product_id, quantity: i.quantity, selling_price_vnd: i.selling_price_vnd })),
        }
      : {
          customer_id: '', customer_name: '', customer_phone: '', customer_address: '', order_date: todayStore(), delivery_method: 'ghn',
          carrier_name: '', tracking_number: '', customer_shipping_fee_vnd: 0, actual_shipping_cost_vnd: null, deposit_amount_vnd: 0,
          deposit_method: 'cash', notes: '', items: [{ product_id: '', quantity: 1, selling_price_vnd: 0 }],
        },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const w = useWatch({ control });
  const pmap = new Map((products.data ?? []).map((p) => [p.id, p]));
  const method = (w.delivery_method ?? 'ghn') as DeliveryMethod;
  const carrier = isCarrierMethod(method);
  const lines = (w.items ?? []).map((i) => ({ quantity: Number(i?.quantity) || 0, sellingPriceVnd: Number(i?.selling_price_vnd) || 0 }));
  const goods = calcGoodsTotal(lines);
  const fee = Number(w.customer_shipping_fee_vnd) || 0;
  const total = goods + fee;
  const deposit = Number(w.deposit_amount_vnd) || 0;

  const submit = handleSubmit(async (values) => {
    setBusy(true);
    const r = await run(() => saveOrder(store.id, values, order), order ? 'Đã cập nhật đơn hàng' : 'Đã tạo đơn hàng');
    setBusy(false);
    if (r.ok) onSaved(r.value);
  });

  return (
    <Modal open={open} title={order ? `Sửa đơn ${order.order_code}` : 'Tạo đơn khách mua'} onClose={onClose} size="lg"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Hủy</Button><Button type="submit" form="order-form" loading={busy}>Lưu đơn hàng</Button></>}>
      <form id="order-form" onSubmit={(e) => { e.stopPropagation(); void submit(e); }} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label="Khách hàng" {...register('customer_id')}>
            <option value="">+ Khách mới (nhập bên dưới)</option>
            {(customers.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` – ${c.phone}` : ''}</option>)}
          </Select>
          <Input label="Ngày tạo đơn" type="date" required {...register('order_date')} error={errors.order_date?.message} />
          {!w.customer_id && <>
            <Input label="Tên khách mới" required {...register('customer_name')} error={errors.customer_name?.message} />
            <Input label="Số điện thoại" inputMode="tel" {...register('customer_phone')} />
            <Input label="Địa chỉ" wrapperClassName="sm:col-span-2" {...register('customer_address')} />
          </>}
        </div>

        <div>
          <p className="label">Sản phẩm</p>
          <div className="space-y-3">
            {fields.map((f, idx) => {
              const p = pmap.get(w.items?.[idx]?.product_id ?? '');
              // Đang sửa đơn: số lượng đơn này đã giữ trong kho được tính là còn có thể dùng
              const held = p ? (order?.sales_order_items ?? []).filter((i) => i.product_id === p.id).reduce((a, i) => a + i.quantity, 0) : 0;
              const short = p && (Number(w.items?.[idx]?.quantity) || 0) > p.stock_quantity + held;
              return (
                <div key={f.id} className="rounded-xl border border-brand-100 p-3">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                    <Select label="Sản phẩm" wrapperClassName="col-span-2 sm:col-span-3" error={errors.items?.[idx]?.product_id?.message}
                      {...register(`items.${idx}.product_id`, { onChange: (e) => { const pr = pmap.get(e.target.value); if (pr) setValue(`items.${idx}.selling_price_vnd`, pr.selling_price_vnd); } })}>
                      <option value="">— Chọn sản phẩm —</option>
                      {(products.data ?? []).filter((x) => x.is_active).map((x) => <option key={x.id} value={x.id}>{x.sku} – {x.name} (tồn {x.stock_quantity})</option>)}
                    </Select>
                    <Controller control={control} name={`items.${idx}.quantity`} render={({ field }) => (
                      <NumberInput label="Số lượng" step="1" min={1} value={field.value} onChange={field.onChange} error={errors.items?.[idx]?.quantity?.message} />
                    )} />
                    <Controller control={control} name={`items.${idx}.selling_price_vnd`} render={({ field }) => (
                      <MoneyInput label="Đơn giá" wrapperClassName="col-span-1 sm:col-span-2" value={field.value} onChange={field.onChange} error={errors.items?.[idx]?.selling_price_vnd?.message} />
                    )} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="text-xs text-slate-600">Thành tiền: <b>{formatVND(lines[idx] ? lines[idx].quantity * lines[idx].sellingPriceVnd : 0)}</b></p>
                    {short && <p className="flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="h-3.5 w-3.5" />Vượt tồn kho hiện tại ({formatNumber(p.stock_quantity + held)})</p>}
                    {fields.length > 1 && <Button variant="ghost" size="sm" aria-label="Xóa dòng" onClick={() => remove(idx)}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                </div>
              );
            })}
          </div>
          {typeof errors.items?.message === 'string' && <p className="mt-1 text-xs text-red-600" role="alert">{errors.items.message}</p>}
          <Button variant="secondary" size="sm" className="mt-2" onClick={() => append({ product_id: '', quantity: 1, selling_price_vnd: 0 })}><Plus className="h-4 w-4" />Thêm sản phẩm</Button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label="Đơn vị giao hàng" required {...register('delivery_method', { onChange: (e) => { if (e.target.value === 'pickup') setValue('customer_shipping_fee_vnd', 0); } })}>
            {METHODS.map((m) => <option key={m} value={m}>{DELIVERY_METHOD_LABEL[m]}</option>)}
          </Select>
          {method === 'other' && <Input label="Tên đơn vị vận chuyển" required {...register('carrier_name')} error={errors.carrier_name?.message} />}
          {carrier && <Input label="Mã vận đơn (nếu có)" {...register('tracking_number')} />}
          <Controller control={control} name="customer_shipping_fee_vnd" render={({ field }) => (
            <MoneyInput label="Phí ship khách trả" hint={carrier ? 'Tiền thu hộ trả đơn vị vận chuyển, không tính doanh thu' : method === 'self' ? 'Tính là doanh thu giao hàng của cửa hàng' : 'Mặc định 0 khi khách tự lấy'} value={field.value} onChange={field.onChange} error={errors.customer_shipping_fee_vnd?.message} />
          )} />
          {method !== 'pickup' && <Controller control={control} name="actual_shipping_cost_vnd" render={({ field }) => (
            <MoneyInput label="Phí vận chuyển thực tế" hint="Cửa hàng trả cho đơn vị vận chuyển; để trống nếu chưa biết" value={field.value} onChange={field.onChange} error={errors.actual_shipping_cost_vnd?.message} />
          )} />}
          {!order && <>
            <Controller control={control} name="deposit_amount_vnd" render={({ field }) => (
              <MoneyInput label="Tiền khách cọc" hint="Là một phần tiền khách thanh toán, không cộng thêm vào doanh thu" value={field.value} onChange={field.onChange} error={errors.deposit_amount_vnd?.message} />
            )} />
            <Select label="Hình thức cọc" {...register('deposit_method')}><option value="cash">Tiền mặt</option><option value="transfer">Chuyển khoản</option><option value="other">Khác</option></Select>
          </>}
        </div>
        <Textarea label="Ghi chú" {...register('notes')} />

        <div className="rounded-xl bg-brand-50 p-3 text-sm">
          <dl className="space-y-1.5">
            <div className="flex justify-between gap-3"><dt>Tiền hàng</dt><dd>{formatVND(goods)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Phí ship khách trả</dt><dd>{formatVND(fee)}</dd></div>
            <div className="flex justify-between gap-3 border-t border-brand-100 pt-1.5 font-semibold"><dt>Tổng tiền đơn</dt><dd>{formatVND(total)}</dd></div>
            {!order && <div className="flex justify-between gap-3"><dt>Khách cọc</dt><dd>{formatVND(deposit)}</dd></div>}
            {!order && <div className="flex justify-between gap-3 border-t border-brand-100 pt-2 text-base font-bold text-brand-800"><dt>Còn lại khách phải trả (COD)</dt><dd>{formatVND(Math.max(0, total - deposit))}</dd></div>}
          </dl>
          {order && <p className="mt-2 text-xs text-slate-500">Tiền cọc và các khoản đã thu xem / ghi nhận ở mục Thanh toán của đơn.</p>}
          {!order && deposit > total && <p className="mt-2 text-amber-700">Tiền cọc lớn hơn tổng đơn: phần dư sẽ hiển thị là số dư cần xử lý.</p>}
        </div>
      </form>
    </Modal>
  );
}
