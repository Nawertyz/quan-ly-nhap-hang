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
import { Badge, ImportBadge } from '@/components/ui/StatusBadge';
import { useStore } from '@/features/auth/StoreProvider';
import { useResource } from '@/hooks/useResource';
import { calcDisplayWeightKg, calcImportTotals } from '@/lib/accounting';
import { formatCNY, formatKg, formatNumber, formatVND } from '@/lib/currency';
import { formatDate } from '@/lib/date';
import { listImports } from './imports.service';
import { ImportForm } from './ImportForm';
import type { ImportOrder, ImportStatus } from '@/types';

export function totalsOf(o: ImportOrder) {
  return calcImportTotals(
    (o.import_order_items ?? []).map((i) => ({ quantity: i.quantity, unitPriceCny: i.unit_price_cny })),
    o.exchange_rate_vnd_per_cny, o.domestic_shipping_cny, o.consignment_shipping_vnd, o.warehouse_to_home_shipping_vnd,
  );
}

export default function ImportListPage() {
  const { store, canWrite } = useStore();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [status, setStatus] = useState<'all' | ImportStatus>('all');
  const [sort, setSort] = useState<'received' | 'ordered' | 'oldest'>('ordered');
  const [creating, setCreating] = useState(false);
  const res = useResource(() => listImports(store.id), [store.id]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // Ngày nhập = ngày nhập kho (đơn chưa nhập kho dùng ngày đặt)
    const importDay = (o: ImportOrder) => (o.received_at ?? o.ordered_at);
    const cmp = (a: ImportOrder, b: ImportOrder) => (sort === 'ordered'
      ? b.ordered_at.localeCompare(a.ordered_at)
      : sort === 'oldest' ? importDay(a).localeCompare(importDay(b))
      : importDay(b).localeCompare(importDay(a)));
    return [...(res.data ?? [])].sort(cmp).filter((o) =>
      (status === 'all' || o.status === status) &&
      (!needle || o.import_code.toLowerCase().includes(needle) || (o.supplier_name ?? '').toLowerCase().includes(needle) ||
        (o.import_order_items ?? []).some((i) => i.product_name_snapshot.toLowerCase().includes(needle) || i.sku_snapshot.toLowerCase().includes(needle))));
  }, [res.data, q, status, sort]);

  const cols: Column<ImportOrder>[] = [
    { key: 'code', header: 'Mã đơn', cell: (o) => <span className="font-semibold text-brand-700">{o.import_code}</span> },
    { key: 'kg', header: 'Số cân', align: 'right', cell: (o) => {
      const kg = calcDisplayWeightKg((o.import_order_items ?? []).map((i) => ({ quantity: i.quantity, unitPriceCny: i.unit_price_cny, weightKg: i.weight_kg ?? 0 })), o.consignment_shipping_vnd, o.consignment_per_kg_vnd, o.total_weight_kg);
      return kg > 0 ? `${formatKg(kg)} kg` : <span className="text-slate-400">—</span>;
    } },
    { key: 'tot', header: 'Tổng chi phí đã biết', align: 'right', cell: (o) => {
      const t = totalsOf(o);
      return <span>{formatVND(t.totalKnownVnd)}{!t.isComplete && <Badge tone="orange">Thiếu phí</Badge>}</span>;
    } },
    { key: 'date', header: 'Ngày đặt', cell: (o) => formatDate(o.ordered_at) },
    { key: 'rec', header: 'Ngày nhập kho', cell: (o) => (o.received_at ? formatDate(o.received_at) : <span className="text-slate-400">Chưa nhập</span>), hideOnMobile: true },
    { key: 'sup', header: 'Nhà cung cấp', cell: (o) => o.supplier_name ?? '—', hideOnMobile: true },
    { key: 'rate', header: 'Tỷ giá', align: 'right', cell: (o) => formatNumber(o.exchange_rate_vnd_per_cny), hideOnMobile: true },
    { key: 'cny', header: 'Tiền hàng', align: 'right', cell: (o) => formatCNY(totalsOf(o).goodsCny), hideOnMobile: true },
    { key: 'st', header: 'Trạng thái', cell: (o) => <ImportBadge status={o.status} /> },
  ];

  return (
    <PageContainer>
      <PageHeader title="Nhập hàng từ Trung Quốc" subtitle="Mỗi đơn có tỷ giá riêng. Phí chưa biết được đánh dấu, không tính là miễn phí."
        actions={canWrite ? <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Tạo đơn nhập</Button> : undefined} />
      <Card padded={false}>
        <div className="flex flex-col gap-2 border-b border-brand-100 p-3 md:flex-row">
          <SearchBox value={q} onChange={(v) => setParams(v ? { q: v } : {}, { replace: true })} placeholder="Tìm mã đơn, nhà cung cấp, sản phẩm" />
          <Select aria-label="Trạng thái" className="md:w-48" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">Mọi trạng thái</option><option value="ordered">Đã đặt</option><option value="shipping">Đang giao</option><option value="received">Đã nhập kho</option><option value="cancelled">Đã hủy</option>
          </Select>
          <Select aria-label="Sắp xếp" className="md:w-56" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="ordered">Ngày đặt mới nhất</option><option value="received">Ngày nhập mới nhất</option><option value="oldest">Ngày nhập cũ nhất</option>
          </Select>
        </div>
        <DataTable columns={cols} rows={res.data ? rows : undefined} rowKey={(o) => o.id} loading={res.loading} error={res.error} onRetry={res.reload}
          onRowClick={(o) => navigate(`/imports/${o.id}`)} emptyTitle={res.data?.length ? 'Không có đơn nhập khớp bộ lọc' : 'Chưa có đơn nhập'}
          emptyDescription={res.data?.length ? undefined : 'Tạo đơn nhập đầu tiên để bắt đầu theo dõi chi phí và tồn kho.'} />
      </Card>
      {creating && <ImportForm open onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); navigate(`/imports/${id}`); }} />}
    </PageContainer>
  );
}
