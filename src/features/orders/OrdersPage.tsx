import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { SearchBox } from '@/components/shared/SearchBox';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Select } from '@/components/ui/Input';
import { DeliveryBadge, PaymentBadge } from '@/components/ui/StatusBadge';
import { useStore } from '@/features/auth/StoreProvider';
import { useResource } from '@/hooks/useResource';
import { calcPaymentSummary } from '@/lib/accounting';
import { formatVND } from '@/lib/currency';
import { formatDate } from '@/lib/date';
import { listOrders } from './orders.service';
import { orderTotalOf, toOrderInput } from './orderMapping';
import { OrderForm } from './OrderForm';
import { DELIVERY_METHOD_LABEL, type DeliveryMethod, type DeliveryStatus, type SalesOrder } from '@/types';

export default function OrdersPage() {
  const { store, canWrite } = useStore();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [status, setStatus] = useState<'all' | DeliveryStatus>((params.get('status') as DeliveryStatus | null) ?? 'all');
  const [method, setMethod] = useState<'all' | DeliveryMethod>('all');
  const [pay, setPay] = useState<'all' | 'owing' | 'paid'>('all');
  const [creating, setCreating] = useState(false);
  const res = useResource(() => listOrders(store.id), [store.id]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (res.data ?? []).filter((o) => {
      const s = calcPaymentSummary(toOrderInput(o));
      return (status === 'all' || o.delivery_status === status) && (method === 'all' || o.delivery_method === method) &&
        (pay === 'all' || (pay === 'owing' ? s.outstanding > 0 && o.delivery_status !== 'cancelled' : s.outstanding === 0)) &&
        (!needle || o.order_code.toLowerCase().includes(needle) || (o.customers?.name ?? '').toLowerCase().includes(needle) || (o.customers?.phone ?? '').includes(needle) ||
          (o.sales_order_items ?? []).some((i) => i.product_name_snapshot.toLowerCase().includes(needle) || i.sku_snapshot.toLowerCase().includes(needle)));
    });
  }, [res.data, q, status, method, pay]);

  const cols: Column<SalesOrder>[] = [
    { key: 'code', header: 'Mã đơn', cell: (o) => <div><p className="font-semibold text-brand-700">{o.order_code}</p><p className="text-xs text-stone-500">{DELIVERY_METHOD_LABEL[o.delivery_method]}</p></div> },
    { key: 'cust', header: 'Khách hàng', cell: (o) => (
      <div>
        <p className="font-medium">{o.customers?.name ?? '—'}</p>
        <p className="text-xs text-stone-500">{o.customers?.phone ?? ''}</p>
        {/* Màn hình hẹp: bảng chỉ còn 2 cột, nên tổng tiền và trạng thái hiện ngay dưới tên khách */}
        <div className="mt-1 flex flex-wrap items-center gap-1.5 md:hidden">
          <span className="text-sm font-semibold text-stone-900">{formatVND(orderTotalOf(o))}</span>
          <DeliveryBadge status={o.delivery_status} />
          <PaymentBadge status={o.payment_status} />
        </div>
      </div>
    ) },
    { key: 'date', header: 'Ngày', cell: (o) => formatDate(o.order_date), hideOnMobile: true },
    { key: 'tot', header: 'Tổng đơn', align: 'right', cell: (o) => formatVND(orderTotalOf(o)), hideOnMobile: true },
    { key: 'owe', header: 'Còn phải thu', align: 'right', cell: (o) => formatVND(calcPaymentSummary(toOrderInput(o)).outstanding), hideOnMobile: true },
    { key: 'pay', header: 'Thanh toán', cell: (o) => <PaymentBadge status={o.payment_status} />, hideOnMobile: true },
    { key: 'st', header: 'Trạng thái', cell: (o) => <DeliveryBadge status={o.delivery_status} />, hideOnMobile: true },
  ];

  return (
    <PageContainer>
      <PageHeader title="Đơn khách mua" subtitle="Doanh thu chỉ ghi nhận khi đơn giao thành công; tồn kho trừ đúng một lần lúc đó."
        actions={canWrite ? <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Tạo đơn</Button> : undefined} />
      <Card padded={false}>
        <div className="flex flex-col gap-2 border-b border-stone-200 p-3 lg:flex-row">
          <SearchBox value={q} onChange={(v) => setParams(v ? { q: v } : {}, { replace: true })} placeholder="Tìm mã đơn, khách, SĐT, sản phẩm" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:w-[34rem]">
            <Select aria-label="Trạng thái giao hàng" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="all">Mọi trạng thái</option><option value="pending">Đã tạo</option><option value="shipping">Đang giao</option><option value="delivered">Thành công</option><option value="cancelled">Đã hủy</option>
            </Select>
            <Select aria-label="Đơn vị giao hàng" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
              <option value="all">Mọi đơn vị giao</option>{(Object.keys(DELIVERY_METHOD_LABEL) as DeliveryMethod[]).map((m) => <option key={m} value={m}>{DELIVERY_METHOD_LABEL[m]}</option>)}
            </Select>
            <Select aria-label="Thanh toán" value={pay} onChange={(e) => setPay(e.target.value as typeof pay)}>
              <option value="all">Mọi thanh toán</option><option value="owing">Còn phải thu</option><option value="paid">Đã thu đủ</option>
            </Select>
          </div>
        </div>
        <DataTable columns={cols} rows={res.data ? rows : undefined} rowKey={(o) => o.id} loading={res.loading} error={res.error} onRetry={res.reload}
          onRowClick={(o) => navigate(`/orders/${o.id}`)} emptyTitle={res.data?.length ? 'Không có đơn khớp bộ lọc' : 'Chưa có đơn hàng'}
          emptyDescription={res.data?.length ? undefined : 'Tạo đơn khách mua đầu tiên để bắt đầu theo dõi.'} />
      </Card>
      {creating && <OrderForm open onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); navigate(`/orders/${id}`); }} />}
    </PageContainer>
  );
}
