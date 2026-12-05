import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { Banner } from '@/components/shared/Brand';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { DeliveryBadge } from '@/components/ui/StatusBadge';
import { LoadingState, ErrorState } from '@/components/ui/LoadingState';
import { useStore } from '@/features/auth/StoreProvider';
import { useResource } from '@/hooks/useResource';
import { fetchPeriodData } from '@/features/reports/reports.service';
import { buildReport } from '@/features/reports/buildReport';
import { RangeFilter } from '@/features/reports/RangeFilter';
import { listOrders } from '@/features/orders/orders.service';
import { orderTotalOf } from '@/features/orders/orderMapping';
import { formatDate, rangeFor, todayStore, type DateRange } from '@/lib/date';
import { formatNumber, formatVND } from '@/lib/currency';
import { AttentionCard } from './AttentionCard';
import { findAttention } from './attention';
import { SummaryCards } from './SummaryCards';
import { RevenueChart } from './RevenueChart';
import { OrderStatusChart } from './OrderStatusChart';
import type { SalesOrder } from '@/types';

export default function DashboardPage() {
  const { store, profile } = useStore();
  const navigate = useNavigate();
  const [range, setRange] = useState<DateRange>(() => rangeFor('month', todayStore()));
  // Ngày hiện tại được cập nhật khi app mở qua nửa đêm / sang tháng mới (PWA để nền nhiều ngày)
  const [day, setDay] = useState(() => todayStore());
  useEffect(() => {
    const tick = () => setDay((d) => { const n = todayStore(); return n === d ? d : n; });
    const id = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, []);
  const today = useMemo(() => rangeFor('day', day), [day]);
  const monthRange = useMemo(() => rangeFor('month', day), [day]);

  const monthData = useResource(() => fetchPeriodData(store.id, monthRange), [store.id, monthRange]);
  const todayData = useResource(() => fetchPeriodData(store.id, today), [store.id, today]);
  const chartData = useResource(() => fetchPeriodData(store.id, range), [store.id, range.from, range.to]);
  const allOrders = useResource(() => listOrders(store.id), [store.id]);
  const recent = useMemo(() => ({ data: allOrders.data?.slice(0, 6), loading: allOrders.loading, error: allOrders.error, reload: allOrders.reload }), [allOrders.data, allOrders.loading, allOrders.error, allOrders.reload]);
  const attention = useMemo(() => findAttention(allOrders.data ?? [], day), [allOrders.data, day]);

  const monthReport = useMemo(() => (monthData.data ? buildReport(monthData.data, monthRange) : null), [monthData.data, monthRange]);
  const todayReport = useMemo(() => (todayData.data ? buildReport(todayData.data, today) : null), [todayData.data, today]);
  const chartReport = useMemo(() => (chartData.data ? buildReport(chartData.data, range) : null), [chartData.data, range]);

  const cols: Column<SalesOrder>[] = [
    { key: 'code', header: 'Mã đơn', cell: (o) => <span className="font-semibold text-brand-700">{o.order_code}</span> },
    { key: 'cust', header: 'Khách', cell: (o) => o.customers?.name ?? '—' },
    { key: 'date', header: 'Ngày', cell: (o) => formatDate(o.order_date), hideOnMobile: true },
    { key: 'total', header: 'Tổng đơn', align: 'right', cell: (o) => formatVND(orderTotalOf(o)) },
    { key: 'st', header: 'Trạng thái', cell: (o) => <DeliveryBadge status={o.delivery_status} /> },
  ];

  const name = profile?.display_name?.split(' ').slice(-1)[0];

  return (
    <PageContainer>
      <div className="mb-5 overflow-hidden rounded-2xl border border-pink-100 shadow-card">
        <Banner className="max-h-48 sm:max-h-56" />
      </div>
      <PageHeader title={`Xin chào${name ? `, ${name}` : ''}!`} subtitle={`Tổng quan ${store.name}`} />

      {monthData.error || todayData.error ? (
        <Card><ErrorState message={(monthData.error ?? todayData.error) as string} onRetry={() => { monthData.reload(); todayData.reload(); }} /></Card>
      ) : !monthReport || !todayReport ? (
        <LoadingState />
      ) : (
        <>
          <SummaryCards month={monthReport} today={todayReport} />

          {monthReport.inventory.lowStock.length > 0 && (
            <div role="alert" className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div>
                <p className="font-semibold">{monthReport.inventory.lowStock.length} sản phẩm sắp hết hàng</p>
                <p className="mt-0.5">
                  {monthReport.inventory.lowStock.slice(0, 5).map((p) => `${p.name} (còn ${p.stock_quantity})`).join(', ')}
                  {monthReport.inventory.lowStock.length > 5 && '…'} <Link to="/products" className="font-semibold underline">Xem sản phẩm</Link>
                </p>
              </div>
            </div>
          )}

          {allOrders.data && <div className="mt-4"><AttentionCard {...attention} /></div>}

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-bold">Biểu đồ doanh thu & lợi nhuận</h2>
            <RangeFilter onChange={setRange} />
          </div>
          <div className="mt-3 grid gap-4 lg:grid-cols-3">
            <Card title="Doanh thu và lợi nhuận" className="lg:col-span-2">
              {chartData.error ? <ErrorState message={chartData.error} onRetry={chartData.reload} /> : chartReport ? <RevenueChart data={chartReport.series} /> : <LoadingState />}
            </Card>
            <Card title="Tỷ lệ đơn theo trạng thái">
              {chartReport ? <OrderStatusChart data={chartReport.statusShare} /> : <LoadingState />}
            </Card>
          </div>

          <Card title="Chi phí nhập hàng trong kỳ đã chọn" className="mt-4">
            {chartReport ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div><p className="text-xs text-slate-500">Tổng tiền cân (ký gửi)</p><p className="text-lg font-bold tabular-nums">{formatVND(chartReport.summary.consignmentCost)}</p></div>
                <div><p className="text-xs text-slate-500">Tổng ship kho VN về nhà</p><p className="text-lg font-bold tabular-nums">{formatVND(chartReport.summary.warehouseToHomeCost)}</p></div>
                <div><p className="text-xs text-slate-500">Cộng hai khoản</p><p className="text-lg font-bold tabular-nums">{formatVND(chartReport.summary.importCost)}</p></div>
                <p className="text-xs text-slate-500 sm:col-span-3">
                  Tính theo ngày đặt đơn nhập, không gồm đơn nhập đã hủy.
                  {chartReport.importsWithUnknownFees > 0 && <span className="font-semibold text-amber-700"> Có {chartReport.importsWithUnknownFees} đơn nhập còn thiếu phí (chưa nhập), tổng thực tế có thể cao hơn.</span>}
                </p>
              </div>
            ) : <LoadingState />}
          </Card>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card title="Đơn hàng gần đây" padded={false} className="lg:col-span-2" action={<Link to="/orders" className="text-xs font-semibold text-brand-700 hover:underline">Xem tất cả</Link>}>
              <DataTable columns={cols} rows={recent.data} rowKey={(o) => o.id} loading={recent.loading} error={recent.error} onRetry={recent.reload} pageSize={6} onRowClick={(o) => navigate(`/orders/${o.id}`)} emptyTitle="Chưa có đơn hàng" emptyDescription="Tạo đơn khách mua đầu tiên để bắt đầu theo dõi." />
            </Card>
            <Card title="Sản phẩm bán chạy (kỳ đã chọn)">
              {!chartReport ? <LoadingState /> : chartReport.topProducts.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">Chưa có sản phẩm bán ra trong kỳ.</p>
              ) : (
                <ol className="space-y-3">
                  {chartReport.topProducts.map((p, i) => (
                    <li key={p.name} className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{i + 1}</span>
                      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{p.name}</p><p className="text-xs text-slate-500">{formatNumber(p.quantity)} đã bán</p></div>
                      <span className="text-sm font-semibold tabular-nums">{formatVND(p.revenue)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>
        </>
      )}
    </PageContainer>
  );
}
