import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { History, Pencil, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { SearchBox } from '@/components/shared/SearchBox';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Input, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { DeliveryBadge } from '@/components/ui/StatusBadge';
import { useStore } from '@/features/auth/StoreProvider';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { calcGoodsTotal, calcPaymentSummary } from '@/lib/accounting';
import { formatNumber, formatVND, normalizePhone } from '@/lib/currency';
import { formatDate } from '@/lib/date';
import { customerSchema, type CustomerFormValues } from '@/schemas';
import { listOrders } from '@/features/orders/orders.service';
import { orderTotalOf, toOrderInput } from '@/features/orders/orderMapping';
import { listCustomers, saveCustomer } from './customers.service';
import type { Customer, SalesOrder } from '@/types';

interface CustomerStats { customer: Customer; orders: SalesOrder[]; bought: number; paid: number; openOrders: number }

function CustomerForm({ customer, onClose, onSaved }: { customer?: Customer; onClose: () => void; onSaved: () => void }) {
  const { store } = useStore();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, formState: { errors } } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: { name: customer?.name ?? '', phone: customer?.phone ?? '', address: customer?.address ?? '', notes: customer?.notes ?? '' },
  });
  const submit = handleSubmit(async (v) => {
    setBusy(true);
    const r = await run(() => saveCustomer(store.id, v, customer), customer ? 'Đã cập nhật khách hàng' : 'Đã thêm khách hàng');
    setBusy(false);
    if (r.ok) onSaved();
  });
  return (
    <Modal open title={customer ? 'Sửa khách hàng' : 'Thêm khách hàng'} onClose={onClose} size="sm"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Hủy</Button><Button type="submit" form="customer-form" loading={busy}>Lưu</Button></>}>
      <form id="customer-form" onSubmit={(e) => { e.stopPropagation(); void submit(e); }} className="space-y-4" noValidate>
        <Input label="Tên khách" required {...register('name')} error={errors.name?.message} />
        <Input label="Số điện thoại" inputMode="tel" {...register('phone')} error={errors.phone?.message} />
        <Input label="Địa chỉ" {...register('address')} />
        <Textarea label="Ghi chú" {...register('notes')} />
      </form>
    </Modal>
  );
}

export default function CustomersPage() {
  const { store, canWrite } = useStore();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [history, setHistory] = useState<CustomerStats | null>(null);
  const customers = useResource(() => listCustomers(store.id), [store.id]);
  const orders = useResource(() => listOrders(store.id), [store.id]);

  const stats = useMemo<CustomerStats[]>(() => {
    const byCustomer = new Map<string, SalesOrder[]>();
    for (const o of orders.data ?? []) if (o.customer_id) byCustomer.set(o.customer_id, [...(byCustomer.get(o.customer_id) ?? []), o]);
    return (customers.data ?? []).map((customer) => {
      const list = byCustomer.get(customer.id) ?? [];
      const active = list.filter((o) => o.delivery_status !== 'cancelled');
      return {
        customer, orders: list,
        bought: active.reduce((a, o) => a + calcGoodsTotal((o.sales_order_items ?? []).map((i) => ({ quantity: i.quantity - (i.returned_quantity ?? 0), sellingPriceVnd: i.selling_price_vnd }))), 0),
        paid: list.reduce((a, o) => a + calcPaymentSummary(toOrderInput(o)).held, 0),
        openOrders: list.filter((o) => o.delivery_status === 'pending' || o.delivery_status === 'shipping').length,
      };
    });
  }, [customers.data, orders.data]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const phoneNeedle = normalizePhone(q);
    return stats.filter((s) => !needle || s.customer.name.toLowerCase().includes(needle) || (phoneNeedle && normalizePhone(s.customer.phone ?? '').includes(phoneNeedle)));
  }, [stats, q]);

  const cols: Column<CustomerStats>[] = [
    { key: 'n', header: 'Khách hàng', cell: (s) => <div><p className="font-medium text-slate-900">{s.customer.name}</p><p className="text-xs text-slate-500">{s.customer.phone ?? 'Chưa có SĐT'}</p></div> },
    { key: 'a', header: 'Địa chỉ', cell: (s) => s.customer.address ?? '—', hideOnMobile: true },
    { key: 'o', header: 'Số đơn', align: 'right', cell: (s) => formatNumber(s.orders.length), hideOnMobile: true },
    { key: 'b', header: 'Tổng tiền hàng đã mua', align: 'right', cell: (s) => formatVND(s.bought) },
    { key: 'p', header: 'Tổng đã thanh toán', align: 'right', cell: (s) => formatVND(s.paid), hideOnMobile: true },
    { key: 'u', header: 'Đơn chưa hoàn tất', align: 'right', cell: (s) => formatNumber(s.openOrders) },
    { key: 'act', header: '', align: 'right', cell: (s) => (
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" aria-label={`Lịch sử mua hàng ${s.customer.name}`} onClick={(e) => { e.stopPropagation(); setHistory(s); }}><History className="h-4 w-4" /></Button>
        {canWrite && <Button size="sm" variant="ghost" aria-label={`Sửa ${s.customer.name}`} onClick={(e) => { e.stopPropagation(); setEditing(s.customer); }}><Pencil className="h-4 w-4" /></Button>}
      </div>) },
  ];

  const hcols: Column<SalesOrder>[] = [
    { key: 'c', header: 'Mã đơn', cell: (o) => <Link className="font-semibold text-brand-700 hover:underline" to={`/orders/${o.id}`}>{o.order_code}</Link> },
    { key: 'd', header: 'Ngày', cell: (o) => formatDate(o.order_date) },
    { key: 't', header: 'Tổng đơn', align: 'right', cell: (o) => formatVND(orderTotalOf(o)) },
    { key: 's', header: 'Trạng thái', cell: (o) => <DeliveryBadge status={o.delivery_status} /> },
  ];

  return (
    <PageContainer>
      <PageHeader title="Khách hàng" subtitle="Tìm theo tên hoặc số điện thoại."
        actions={canWrite ? <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Thêm khách</Button> : undefined} />
      <Card padded={false}>
        <div className="border-b border-brand-100 p-3"><SearchBox value={q} onChange={(v) => setParams(v ? { q: v } : {}, { replace: true })} placeholder="Tìm theo tên hoặc số điện thoại" /></div>
        <DataTable columns={cols} rows={customers.data ? rows : undefined} rowKey={(s) => s.customer.id} loading={customers.loading} error={customers.error} onRetry={customers.reload}
          onRowClick={(s) => setHistory(s)} emptyTitle={customers.data?.length ? 'Không tìm thấy khách phù hợp' : 'Chưa có khách hàng'} emptyDescription={customers.data?.length ? undefined : 'Khách hàng sẽ được tạo khi bạn thêm ở đây hoặc khi tạo đơn.'} />
      </Card>
      {editing && <CustomerForm customer={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); customers.reload(); }} />}
      {history && (
        <Modal open title={`Lịch sử mua hàng – ${history.customer.name}`} onClose={() => setHistory(null)} size="lg">
          {history.customer.notes && <p className="mb-3 rounded-xl bg-brand-50 p-3 text-sm">{history.customer.notes}</p>}
          <DataTable columns={hcols} rows={history.orders} rowKey={(o) => o.id} pageSize={8} emptyTitle="Khách chưa có đơn hàng" />
        </Modal>
      )}
    </PageContainer>
  );
}
