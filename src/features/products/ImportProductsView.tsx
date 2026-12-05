import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Input } from '@/components/ui/Input';
import { Badge, ImportBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ProductImage } from '@/components/shared/ProductImage';
import { useStore } from '@/features/auth/StoreProvider';
import { useResource } from '@/hooks/useResource';
import { formatKg, formatNumber, formatVND } from '@/lib/currency';
import { formatDate } from '@/lib/date';
import { buildImportProductRows, findImportsByCode, type ImportProductRow } from '@/lib/importView';
import { listImports } from '@/features/imports/imports.service';
import type { Product } from '@/types';

/** Sản phẩm và giá vốn BAN ĐẦU theo từng đơn nhập. Phải nhập mã vận đơn / mã đơn nhập để xem. */
export function ImportProductsView({ products }: { products: Product[] }) {
  const { store } = useStore();
  const [code, setCode] = useState('');
  const res = useResource(() => listImports(store.id), [store.id]);
  const imageOf = useMemo(() => new Map(products.map((p) => [p.id, p.image_url])), [products]);
  const matches = useMemo(() => findImportsByCode(res.data ?? [], code), [res.data, code]);

  const cols: Column<ImportProductRow>[] = [
    { key: 'p', header: 'Sản phẩm', cell: (r) => (
      <div className="flex min-w-[200px] items-center gap-3"><ProductImage path={imageOf.get(r.productId) ?? null} name={r.name} className="h-10 w-10" />
        <div className="min-w-0"><p className="truncate font-medium text-slate-900">{r.name}</p><p className="text-xs text-slate-500">{r.sku}{r.variant ? ` · ${r.variant}` : ''}</p></div></div>) },
    { key: 'q', header: 'SL theo đơn', align: 'right', cell: (r) => formatNumber(r.quantity) },
    { key: 'w', header: 'Cân/cái', align: 'right', cell: (r) => (r.weightKg ? `${formatKg(r.weightKg)} kg` : '—'), hideOnMobile: true },
    { key: 'c', header: 'Giá vốn ban đầu/cái', align: 'right', cell: (r) => (
      <span>{formatVND(r.unitCostVnd)}{r.estimated && <Badge tone="orange">Tạm tính</Badge>}</span>) },
    { key: 't', header: 'Thành tiền vốn', align: 'right', cell: (r) => formatVND(r.quantity * r.unitCostVnd), hideOnMobile: true },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <datalist id="import-codes">{(res.data ?? []).map((o) => <option key={o.id} value={o.import_code}>{o.supplier_name ?? ''}</option>)}</datalist>
        <Input label="Mã vận đơn / mã đơn nhập" list="import-codes" autoComplete="off" placeholder="Nhập mã để xem sản phẩm của đơn nhập đó"
          hint="Giá vốn theo đơn luôn là giá vốn ban đầu của đơn, không bị bình quân. Muốn xem giá vốn bình quân và tồn kho thì chuyển sang “Tổng sản phẩm”."
          value={code} onChange={(e) => setCode(e.target.value)} />
      </Card>

      {!code.trim() && <Card><EmptyState title="Nhập mã vận đơn để xem" description="Gõ mã vận đơn / mã đơn nhập ở trên, hoặc chuyển sang Tổng sản phẩm để xem toàn bộ kho." /></Card>}
      {code.trim() && res.loading && !res.data && <Card><p className="text-sm text-slate-500">Đang tải đơn nhập…</p></Card>}
      {code.trim() && res.error && !res.data && <Card><p className="text-sm text-red-600" role="alert">{res.error}</p></Card>}
      {code.trim() && res.data && matches.length === 0 && <Card><EmptyState title="Không tìm thấy đơn nhập" description={`Không có đơn nhập nào có mã "${code.trim()}".`} /></Card>}

      {matches.map((o) => {
        const g = buildImportProductRows(o);
        return (
          <Card key={o.id} padded={false} title={`Đơn ${o.import_code}`}
            action={<span className="flex items-center gap-2 text-xs text-slate-500"><ImportBadge status={o.status} />{formatDate(o.ordered_at)}<Link to={`/imports/${o.id}`} className="text-brand-700 hover:underline">Chi tiết đơn</Link></span>}>
            <DataTable columns={cols} rows={g.rows} rowKey={(r) => r.key} pageSize={20} emptyTitle="Đơn nhập chưa có sản phẩm" />
            <p className="border-t border-brand-100 p-3 text-sm">Tổng SL: <b>{formatNumber(g.totalQuantity)}</b> · Tổng giá vốn ban đầu: <b>{formatVND(g.totalCostVnd)}</b></p>
          </Card>
        );
      })}
    </div>
  );
}
