import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller } from 'react-hook-form';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input, MoneyInput, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui/StatusBadge';
import { useAction } from '@/hooks/useAction';
import { useStore } from '@/features/auth/StoreProvider';
import { calcPaymentSummary } from '@/lib/accounting';
import { formatVND } from '@/lib/currency';
import { formatDate, todayStore } from '@/lib/date';
import { paymentSchema, type PaymentFormValues } from '@/schemas';
import { addPayment } from './orders.service';
import { toOrderInput } from './orderMapping';
import { PAYMENT_KIND_LABEL, PAYMENT_METHOD_LABEL, type Payment, type SalesOrder } from '@/types';

export function PaymentSection({ order, onChanged }: { order: SalesOrder; onChanged: () => void }) {
  const { store, canWrite } = useStore();
  const run = useAction();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancelled = order.delivery_status === 'cancelled';
  const s = calcPaymentSummary(toOrderInput(order));
  const { register, control, handleSubmit, reset, formState: { errors } } = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { kind: cancelled ? 'refund' : 'payment', amount_vnd: undefined as unknown as number, payment_method: 'cash', payment_date: todayStore(), note: '' },
  });

  const submit = handleSubmit(async (v) => {
    setBusy(true);
    const r = await run(() => addPayment(store.id, order.id, { kind: v.kind, amount: v.amount_vnd, method: v.payment_method, date: v.payment_date, note: v.note }), 'Đã ghi nhận giao dịch');
    setBusy(false);
    if (r.ok) { setOpen(false); reset(); onChanged(); }
  });

  const cols: Column<Payment>[] = [
    { key: 'd', header: 'Ngày', cell: (p) => formatDate(p.payment_date) },
    { key: 'k', header: 'Loại', cell: (p) => (
      <span>{p.is_deposit ? 'Tiền cọc' : PAYMENT_KIND_LABEL[p.kind]}{p.kind !== 'payment' && <> <Badge tone={p.kind === 'refund' ? 'orange' : 'purple'}>{p.kind === 'refund' ? 'Hoàn' : 'Giữ lại'}</Badge></>}</span>) },
    { key: 'm', header: 'Hình thức', cell: (p) => PAYMENT_METHOD_LABEL[p.payment_method], hideOnMobile: true },
    { key: 'a', header: 'Số tiền', align: 'right', cell: (p) => <span className={p.kind === 'payment' ? 'text-emerald-600' : 'text-amber-600'}>{p.kind === 'payment' ? '+' : '−'}{formatVND(p.amount_vnd)}</span> },
    { key: 'n', header: 'Ghi chú', cell: (p) => p.note ?? '—', hideOnMobile: true },
  ];

  return (
    <Card title="Thanh toán" padded={false} action={canWrite ? <Button size="sm" variant="secondary" onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Ghi nhận</Button> : undefined}>
      <dl className="space-y-1.5 p-4 text-sm">
        <div className="flex justify-between gap-3"><dt>Tiền hàng</dt><dd>{formatVND(s.goodsTotal)}</dd></div>
        <div className="flex justify-between gap-3"><dt>Phí ship khách trả</dt><dd>{formatVND(s.shippingFee)}</dd></div>
        <div className="flex justify-between gap-3 border-t border-brand-100 pt-1.5 font-semibold"><dt>Tổng tiền đơn</dt><dd>{formatVND(s.orderTotal)}</dd></div>
        <div className="flex justify-between gap-3"><dt>Khách đã cọc</dt><dd className="text-emerald-600">{formatVND(s.deposit)}</dd></div>
        {s.otherPaid !== 0 && <div className="flex justify-between gap-3"><dt>Đã thu thêm (ngoài cọc)</dt><dd className="text-emerald-600">{formatVND(s.otherPaid)}</dd></div>}
        {(s.refunded > 0 || s.forfeited > 0) && <div className="flex justify-between gap-3"><dt>Đã hoàn / giữ lại</dt><dd>{formatVND(s.refunded)} / {formatVND(s.forfeited)}</dd></div>}
        <div className="flex justify-between gap-3 border-t border-brand-100 pt-2 text-base font-bold text-amber-700"><dt>{cancelled ? 'Cần hoàn lại khách' : 'Còn lại khách phải trả (COD)'}</dt><dd>{formatVND(cancelled ? s.refundDue : s.outstanding)}</dd></div>
        <div className="flex justify-between gap-3 text-xs text-slate-500"><dt>Tổng tiền đã thu</dt><dd>{formatVND(s.collected)}</dd></div>
        {s.overpaid > 0 && <div className="flex justify-between gap-3 text-sky-700"><dt>Số dư cần xử lý (thu thừa)</dt><dd className="font-semibold">{formatVND(s.overpaid)}</dd></div>}
      </dl>
      <DataTable columns={cols} rows={order.payments ?? []} rowKey={(p) => p.id} pageSize={20} emptyTitle="Chưa có giao dịch thanh toán" />
      <Modal open={open} title="Ghi nhận giao dịch" onClose={() => setOpen(false)} size="sm"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>Hủy</Button><Button type="submit" form="payment-form" loading={busy}>Lưu</Button></>}>
        <form id="payment-form" onSubmit={(e) => { e.stopPropagation(); void submit(e); }} className="space-y-4" noValidate>
          <Select label="Loại giao dịch" {...register('kind')}>
            {!cancelled && <option value="payment">Khách thanh toán thêm</option>}
            <option value="refund">Hoàn tiền cho khách</option>
            {cancelled && <option value="forfeit">Giữ lại tiền cọc (đã xác nhận)</option>}
          </Select>
          <Controller control={control} name="amount_vnd" render={({ field }) => <MoneyInput label="Số tiền" required value={field.value} onChange={field.onChange} error={errors.amount_vnd?.message} />} />
          <Select label="Hình thức" {...register('payment_method')}><option value="cash">Tiền mặt</option><option value="transfer">Chuyển khoản</option><option value="other">Khác</option></Select>
          <Input label="Ngày" type="date" {...register('payment_date')} error={errors.payment_date?.message} />
          <Input label="Ghi chú" {...register('note')} />
          <p className="text-xs text-slate-500">Giao dịch không sửa/xóa được. Nếu nhập sai, ghi nhận một giao dịch hoàn để điều chỉnh.</p>
        </form>
      </Modal>
    </Card>
  );
}
