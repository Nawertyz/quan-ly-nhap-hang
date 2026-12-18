import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState, LoadingState } from '@/components/ui/LoadingState';
import { useStore } from '@/features/auth/StoreProvider';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { downloadCsvSections } from '@/lib/csv';
import { formatNumber, formatVND } from '@/lib/currency';
import { formatDate, rangeFor, todayStore, TIMEZONE, type DateRange } from '@/lib/date';
import { RangeFilter } from './RangeFilter';
import { ImportCostModal } from './ImportCostModal';
import { DeliveredOrdersModal } from './DeliveredOrdersModal';
import { buildWorkbook, downloadWorkbook } from './excel';
import { buildReport, deliveryGroupOf, type DeliveryGroup } from './buildReport';
import { fetchPeriodData } from './reports.service';

const RevenueChart = lazy(() => import('@/features/dashboard/RevenueChart').then((m) => ({ default: m.RevenueChart })));
const OrderStatusChart = lazy(() => import('@/features/dashboard/OrderStatusChart').then((m) => ({ default: m.OrderStatusChart })));

type Tone = 'green' | 'red';

function Row({ label, value, strong, tone, hint, indent, onClick }: { label: string; value: string; strong?: boolean; tone?: Tone; hint?: string; indent?: boolean; onClick?: () => void }) {
  return (
    <div className={`flex items-start justify-between gap-3 py-2 ${strong ? 'font-bold' : ''} ${indent ? 'pl-4' : ''} ${onClick ? 'cursor-pointer hover:bg-stone-100' : ''}`}
      {...(onClick ? { role: 'button', tabIndex: 0, onClick, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } } : {})}>
      <dt className="min-w-0 text-sm text-stone-700">{label}{hint && <span className="block text-xs font-normal text-stone-500">{hint}</span>}</dt>
      <dd className={`shrink-0 text-sm tabular-nums ${tone === 'green' ? 'text-emerald-600' : tone === 'red' ? 'text-red-600' : ''}`}>{value}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="py-2"><h3 className="pt-1 text-xs font-bold uppercase tracking-wide text-brand-700">{title}</h3><div className="divide-y divide-stone-100">{children}</div></div>;
}

function Stat({ label, value, tone, hint, onClick }: { label: string; value: number; tone?: Tone; hint?: string; onClick?: () => void }) {
  const color = tone === 'green' ? 'text-emerald-600' : tone === 'red' ? 'text-red-600' : 'text-stone-900';
  return (
    <div className={`card p-3 ${onClick ? 'cursor-pointer hover:border-brand-300' : ''}`} {...(onClick ? { role: 'button', tabIndex: 0, onClick, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } } : {})}>
      <p className="text-xs text-stone-500">{label}</p>
      <p className={`mt-0.5 text-lg font-bold tabular-nums ${color}`}>{formatVND(value)}</p>
      {hint && <p className="mt-0.5 text-[11px] leading-tight text-stone-500">{hint}</p>}
    </div>
  );
}

export default function ReportsPage() {
  const { store } = useStore();
  const run = useAction();
  const [range, setRange] = useState<DateRange>(() => rangeFor('month', todayStore()));
  const data = useResource(() => fetchPeriodData(store.id, range), [store.id, range.from, range.to]);
  const r = useMemo(() => (data.data ? buildReport(data.data, range) : null), [data.data, range]);

  const [showImports, setShowImports] = useState(false);
  const [ordersView, setOrdersView] = useState<'all' | DeliveryGroup | null>(null);
  const ordersViewTitle = { all: 'Đơn bán hàng trong kỳ', self: 'Doanh thu tự đi ship', carrier: 'Doanh thu gửi hàng qua đơn vị vận chuyển', pickup: 'Doanh thu khách qua lấy' } as const;
  const ordersViewRows = ordersView && r ? r.deliveredRows.filter(({ order }) => ordersView === 'all' || deliveryGroupOf(order.delivery_method) === ordersView) : [];
  const [exporting, setExporting] = useState(false);
  const exportExcel = async () => {
    if (!r || !data.data) return;
    setExporting(true);
    const res = await run(async () => downloadWorkbook(await buildWorkbook({ data: data.data as NonNullable<typeof data.data>, report: r, range, storeName: store.name }), `bao-cao-naw-store-${range.from}_${range.to}.xlsx`), 'Đã xuất file Excel');
    void res;
    setExporting(false);
  };

  const exportCsv = () => {
    if (!r) return;
    const s = r.summary;
    const summaryRows: unknown[][] = [
      ['Khoảng thời gian', `${range.from} đến ${range.to} (${TIMEZONE})`],
      ['Tổng doanh thu bán hàng', s.goodsRevenue], ['Doanh thu tự đi ship', r.byDelivery.self.revenue], ['Doanh thu gửi qua đơn vị vận chuyển', r.byDelivery.carrier.revenue], ['Doanh thu khách qua lấy', r.byDelivery.pickup.revenue], ['Tổng tiền cọc bị mất (đơn hủy)', s.forfeitedIncome],
      ['Tổng giá vốn', s.cogs],
      ['Chi phí nhập hàng - phí cân/ký gửi (tổng thực tế)', s.consignmentCost], ['Chi phí nhập hàng - ship kho về nhà', s.warehouseToHomeCost], ['Tổng chi phí nhập hàng', s.importCost],
      ['Phí cân đã nằm trong giá vốn (không trừ lại)', s.weightFeeInCogs], ['Ship nội địa TQ của đơn nhập trong kỳ (đã nằm trong giá vốn, không trừ lại)', s.domesticShippingInCogs],
      ['Tổng ship khách trả', s.shippingFeeRevenue], ['Tổng ship thực tế', s.shippingCost], ['Chênh lệch tiền ship', s.shippingDiff],
      ['Tổng chi phí khác', s.otherExpenses],
      ...r.expensesByCategory.map((g) => [`  Chi phí khác - ${g.category}`, g.total]),
      ['Lãi gộp', s.grossProfit], ['Lợi nhuận cuối cùng', s.netProfit],
      ['Tiền đã thu trong kỳ', r.collected], ['Tổng tiền thu từ khách (đơn giao thành công = cọc + COD)', r.cod.deliveredTotal], ['Tiền COD thu từ khách (đơn giao thành công trong kỳ)', r.cod.deliveredCod], ['Tiền COD sắp thu (đơn chưa giao / đang giao)', r.cod.codToCollect], ['Công nợ khách hàng hiện tại', s.receivables],
      ['Đơn thành công', r.counts.deliveredInRange], ['Đơn chưa hoàn tất (hiện tại)', r.counts.pendingNow], ['Đơn đã hủy', r.counts.cancelledInRange],
      ['Giá trị tồn kho', r.inventory.value],
    ];
    const deliveredRows: unknown[][] = r.deliveredRows.map(({ order, f }) => [order.order_code, formatDate(order.delivered_at), order.customers?.name ?? '', f.goodsRevenue, f.shippingFeeRevenue, f.cogs, f.shippingCost, f.profit]);
    const cancelledRows: unknown[][] = r.cancelledRows.map(({ order, f }) => [order.order_code, formatDate(order.cancelled_at), order.customers?.name ?? '', order.shipped_at ? 'Đã gửi' : 'Chưa gửi', f.forfeitedIncome, f.shippingCost, f.profit]);
    downloadCsvSections(`bao-cao-${range.from}_${range.to}.csv`, [
      { headers: ['Chỉ tiêu', 'Giá trị (VND hoặc số lượng)'], rows: summaryRows },
      { headers: ['Mã đơn', 'Ngày giao', 'Khách', 'Doanh thu bán hàng', 'Ship khách trả', 'Giá vốn', 'Ship thực tế', 'Lợi nhuận'], rows: deliveredRows },
      { headers: ['Mã đơn hủy', 'Ngày hủy', 'Khách', 'Gửi hàng', 'Cọc giữ lại', 'Ship thực tế', 'Lợi nhuận'], rows: cancelledRows },
    ]);
  };

  const s = r?.summary;

  return (
    <PageContainer>
      <PageHeader title="Báo cáo" subtitle={`Múi giờ ${TIMEZONE}. Doanh thu ghi nhận theo ngày giao thành công; đơn hủy không có doanh thu, chỉ tính cọc giữ lại trừ ship thực tế nếu đã gửi.`}
        actions={<><Button onClick={() => void exportExcel()} disabled={!r} loading={exporting}><Download className="h-4 w-4" />Xuất Excel</Button><Button variant="secondary" onClick={exportCsv} disabled={!r}>Xuất CSV</Button></>} />
      <div className="mb-4"><RangeFilter onChange={setRange} /></div>
      {data.error && !r ? <Card><ErrorState message={data.error} onRetry={data.reload} /></Card> : !r || !s ? <LoadingState /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Stat label="Tổng doanh thu bán hàng" value={s.goodsRevenue} hint="Bấm để xem các đơn bán trong kỳ" onClick={() => setOrdersView('all')} />
            <Stat label="Doanh thu tự đi ship" value={r.byDelivery.self.revenue} hint={`${r.byDelivery.self.count} đơn · bấm để xem`} onClick={() => setOrdersView('self')} />
            <Stat label="Doanh thu gửi qua đơn vị vận chuyển" value={r.byDelivery.carrier.revenue} hint={`${r.byDelivery.carrier.count} đơn · GHN, GHTK, Shopee Express… · bấm để xem`} onClick={() => setOrdersView('carrier')} />
            <Stat label="Doanh thu khách qua lấy" value={r.byDelivery.pickup.revenue} hint={`${r.byDelivery.pickup.count} đơn · bấm để xem`} onClick={() => setOrdersView('pickup')} />
            <Stat label="Tổng giá vốn" value={s.cogs} />
            <Stat label="Tổng chi phí nhập hàng" value={s.importCost} hint="Phí cân + ship kho về nhà · bấm để xem theo mã vận đơn" onClick={() => setShowImports(true)} />
            <Stat label="Tổng ship khách trả" value={s.shippingFeeRevenue} />
            <Stat label="Tổng ship thực tế" value={s.shippingCost} />
            <Stat label="Chênh lệch tiền ship" value={s.shippingDiff} tone={s.shippingDiff >= 0 ? 'green' : 'red'} hint="Khách trả − thực tế" />
            <Stat label="Tổng tiền cọc bị mất" value={s.forfeitedIncome} hint="Từ đơn hủy, tính riêng" />
            <Stat label="Tổng chi phí khác" value={s.otherExpenses} />
            <div className="col-span-2 md:col-span-1 xl:col-span-2"><Stat label="Lợi nhuận cuối cùng" value={s.netProfit} tone={s.netProfit >= 0 ? 'green' : 'red'} /></div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Chi tiết thu – chi – lợi nhuận">
              <dl>
                <Section title="Doanh thu">
                  <Row label="Tiền bán hàng (đơn thành công)" hint="Bấm để xem danh sách đơn" onClick={() => setOrdersView('all')} value={formatVND(s.goodsRevenue)} />
                  <Row indent label="Tự đi ship" onClick={() => setOrdersView('self')} value={formatVND(r.byDelivery.self.revenue)} />
                  <Row indent label="Gửi qua đơn vị vận chuyển" onClick={() => setOrdersView('carrier')} value={formatVND(r.byDelivery.carrier.revenue)} />
                  <Row indent label="Khách qua lấy" onClick={() => setOrdersView('pickup')} value={formatVND(r.byDelivery.pickup.revenue)} />
                  <Row label="Tiền ship khách trả" value={formatVND(s.shippingFeeRevenue)} />
                  <Row label="Tiền cọc bị mất (đơn hủy)" hint="Hiển thị riêng, không gộp vào doanh thu bán hàng" value={formatVND(s.forfeitedIncome)} />
                </Section>
                <Section title="A. Giá vốn">
                  <Row label="Giá vốn hàng đã bán thành công" hint="Đã gồm ship nội địa Trung Quốc phân bổ vào từng sản phẩm" value={formatVND(s.cogs)} />
                </Section>
                <Section title="B. Chi phí nhập hàng">
                  <Row label="Phí cân / ký gửi (vận chuyển TQ về VN)" hint="Tổng tiền cân thực tế của các đơn nhập trong kỳ" value={formatVND(s.consignmentCost)} />
                  <Row label="Ship kho Việt Nam về nhà" value={formatVND(s.warehouseToHomeCost)} />
                  <Row strong onClick={() => setShowImports(true)} label="Tổng chi phí nhập hàng (bấm xem theo mã vận đơn)" hint={r.importsWithUnknownFees > 0 ? `${r.importsWithUnknownFees} đơn nhập còn phí chưa cập nhật (chưa tính)` : undefined} value={formatVND(s.importCost)} />
                  {s.weightFeeInCogs > 0 && <Row label="Trong đó phí cân đã nằm trong giá vốn" hint="Tính theo cân nặng từng sản phẩm; KHÔNG trừ thêm lần nữa khi tính lợi nhuận" value={formatVND(s.weightFeeInCogs)} />}
                  <Row label="Ship nội địa Trung Quốc của đơn nhập trong kỳ" hint="Đã nằm trong giá vốn, KHÔNG trừ thêm lần nữa" value={formatVND(s.domesticShippingInCogs)} />
                </Section>
                <Section title="C. Ship giao khách">
                  <Row label="Ship thực tế đã trả" hint="Đơn thành công + đơn hủy đã gửi hàng" value={formatVND(s.shippingCost)} />
                  <Row label="Ship khách trả" value={formatVND(s.shippingFeeRevenue)} />
                  <Row strong label="Chênh lệch" tone={s.shippingDiff >= 0 ? 'green' : 'red'} value={formatVND(s.shippingDiff)} />
                </Section>
                <Section title="D. Chi phí khác">
                  {r.expensesByCategory.length === 0 ? <Row label="Chưa có chi phí trong kỳ" value={formatVND(0)} /> : r.expensesByCategory.map((g) => <Row key={g.category} indent label={g.category} value={formatVND(g.total)} />)}
                  <Row strong label="Tổng chi phí khác" hint="Thêm / sửa ở mục Chi phí" value={formatVND(s.otherExpenses)} />
                </Section>
                <Section title="Lợi nhuận">
                  <Row strong label="Lãi gộp (bán hàng − giá vốn)" value={formatVND(s.grossProfit)} />
                  <Row strong label="Lợi nhuận cuối cùng" tone={s.netProfit >= 0 ? 'green' : 'red'}
                    hint="Lãi gộp + chênh lệch ship + cọc bị mất − chi phí nhập hàng (trừ phần phí cân đã nằm trong giá vốn) − chi phí khác" value={formatVND(s.netProfit)} />
                </Section>
              </dl>
              <p className="mt-2 text-xs text-stone-500"><Link to="/expenses" className="font-medium text-brand-700 hover:underline">Quản lý chi phí khác →</Link></p>
            </Card>
            <Card title="Thu tiền, công nợ, đơn hàng, tồn kho">
              <dl className="divide-y divide-stone-100">
                <Row label="Tiền đã thu trong kỳ (thu − hoàn)" value={formatVND(r.collected)} tone="green" />
                <Row label="Tổng tiền thu từ khách (đơn giao thành công)" hint="= tiền cọc + COD = tổng tiền đơn (hàng + ship); đây cũng là cơ sở tính doanh thu" value={formatVND(r.cod.deliveredTotal)} tone="green" />
                <Row label="Trong đó: tiền cọc khách đưa trước" value={formatVND(r.cod.deliveredTotal - r.cod.deliveredCod)} />
                <Row label="Trong đó: tiền COD thu khi giao" hint="Tổng tiền đơn − tiền cọc" value={formatVND(r.cod.deliveredCod)} />
                <Row label="Tiền COD sắp thu (đơn chưa giao / đang giao)" value={formatVND(r.cod.codToCollect)} />
                <Row label="Công nợ khách hàng hiện tại" value={formatVND(s.receivables)} />
                <Row label="Đơn thành công" value={formatNumber(r.counts.deliveredInRange)} />
                <Row label="Đơn chưa hoàn tất (đã tạo / đang giao)" value={formatNumber(r.counts.pendingNow)} />
                <Row label="Đơn đã hủy" value={formatNumber(r.counts.cancelledInRange)} />
                <Row label="Lợi nhuận tạm tính (đơn chưa hoàn tất)" hint="Chưa ghi nhận, không nằm trong lợi nhuận cuối cùng" value={formatVND(s.provisionalProfit)} />
                <Row label="Giá trị tồn kho" hint="Giá vốn bình quân gia quyền" value={formatVND(r.inventory.value)} />
              </dl>
            </Card>
          </div>
          <Suspense fallback={<LoadingState />}>
            <div className="grid gap-4 lg:grid-cols-3">
              <Card title="Doanh thu và lợi nhuận" className="lg:col-span-2"><RevenueChart data={r.series} /></Card>
              <Card title="Tỷ lệ đơn theo trạng thái"><OrderStatusChart data={r.statusShare} /></Card>
            </div>
          </Suspense>
          <Card title="Sản phẩm bán chạy">
            {r.topProducts.length === 0 ? <p className="py-4 text-center text-sm text-stone-500">Chưa có sản phẩm bán ra trong kỳ.</p> : (
              <ol className="space-y-2 text-sm">{r.topProducts.map((p, i) => <li key={p.name} className="flex justify-between gap-2"><span>{i + 1}. {p.name} ({formatNumber(p.quantity)})</span><b>{formatVND(p.revenue)}</b></li>)}</ol>
            )}
          </Card>
        </div>
      )}
      <DeliveredOrdersModal open={ordersView !== null} onClose={() => setOrdersView(null)} title={ordersView ? ordersViewTitle[ordersView] : ''} rows={ordersViewRows} rangeLabel={`${formatDate(range.from)} – ${formatDate(range.to)}`} />
      <ImportCostModal open={showImports} onClose={() => setShowImports(false)} rows={r?.importRows ?? []} rangeLabel={`${formatDate(range.from)} – ${formatDate(range.to)}`} />
    </PageContainer>
  );
}
