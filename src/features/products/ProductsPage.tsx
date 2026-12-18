import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileSpreadsheet, History, Pencil, Plus, SlidersHorizontal, Tags } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { SearchBox } from '@/components/shared/SearchBox';
import { ProductImage } from '@/components/shared/ProductImage';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Select } from '@/components/ui/Input';
import { Badge } from '@/components/ui/StatusBadge';
import { useStore } from '@/features/auth/StoreProvider';
import { useResource } from '@/hooks/useResource';
import { formatCNY, formatNumber, formatVND } from '@/lib/currency';
import { listProducts } from './products.service';
import { categoryNames, countByCategory, listCategories } from './categories.service';
import { CategoryManager } from './CategoryManager';
import { ProductForm } from './ProductForm';
import { ProductImportModal } from './ProductImportModal';
import { ImportProductsView } from './ImportProductsView';
import { AdjustStockModal, StockHistoryModal } from './StockModals';
import type { Product } from '@/types';

export default function ProductsPage() {
  const { store, canWrite, isOwner } = useStore();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [category, setCategory] = useState('');
  const [view, setView] = useState<'total' | 'byImport'>('total');
  const [stock, setStock] = useState<'all' | 'low' | 'out'>('all');
  const [active, setActive] = useState<'all' | 'on' | 'off'>('on');
  const [importing, setImporting] = useState(false);
  const [managingCategories, setManagingCategories] = useState(false);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [adjusting, setAdjusting] = useState<Product | null>(null);
  const [history, setHistory] = useState<Product | null>(null);
  const res = useResource(() => listProducts(store.id), [store.id]);
  const catRes = useResource(() => listCategories(store.id), [store.id]);

  const categories = useMemo(() => categoryNames(catRes.data ?? [], res.data ?? []), [catRes.data, res.data]);
  const counts = useMemo(() => countByCategory(res.data ?? []), [res.data]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (res.data ?? []).filter((p) =>
      (!needle || p.name.toLowerCase().includes(needle) || p.sku.toLowerCase().includes(needle)) &&
      (!category || p.category?.trim().toLowerCase() === category.toLowerCase()) &&
      (stock === 'all' || (stock === 'out' ? p.stock_quantity === 0 : p.stock_quantity <= p.low_stock_threshold)) &&
      (active === 'all' || (active === 'on') === p.is_active));
  }, [res.data, q, category, stock, active]);

  const cols: Column<Product>[] = [
    { key: 'p', header: 'Sản phẩm', cell: (p) => (
      <div className="flex min-w-[200px] items-center gap-3"><ProductImage path={p.image_url} name={p.name} className="h-11 w-11" />
        <div className="min-w-0"><p className="truncate font-medium text-stone-900">{p.name}</p><p className="text-xs text-stone-500">{p.sku}</p>
          {/* Màn hình hẹp: tồn kho và giá bán hiện ngay dưới tên (các cột tương ứng được ẩn) */}
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-700 md:hidden">
            <span>Tồn <strong className="text-stone-900">{formatNumber(p.stock_quantity)}</strong></span><span aria-hidden>·</span><span>{formatVND(p.selling_price_vnd)}</span>
            {p.stock_quantity === 0 ? <Badge tone="red">Hết</Badge> : p.stock_quantity <= p.low_stock_threshold ? <Badge tone="orange">Sắp hết</Badge> : null}
          </p></div></div>) },
    { key: 'c', header: 'Loại', cell: (p) => p.category ?? '—', hideOnMobile: true },
    { key: 'ref', header: 'Giá nhập TK', align: 'right', cell: (p) => formatCNY(p.reference_price_cny), hideOnMobile: true },
    { key: 'cost', header: 'Giá vốn (bình quân)', align: 'right', cell: (p) => (p.avg_cost_vnd ? formatVND(p.avg_cost_vnd) : <span className="text-stone-500">Chưa nhập</span>), hideOnMobile: true },
    { key: 'price', header: 'Giá bán', align: 'right', cell: (p) => formatVND(p.selling_price_vnd), hideOnMobile: true },
    { key: 'stock', header: 'Tồn kho', align: 'right', cell: (p) => (
      <span className="inline-flex items-center gap-2">{formatNumber(p.stock_quantity)}{p.stock_quantity === 0 ? <Badge tone="red">Hết</Badge> : p.stock_quantity <= p.low_stock_threshold ? <Badge tone="orange">Sắp hết</Badge> : null}</span>), hideOnMobile: true },
    { key: 'st', header: 'Trạng thái', cell: (p) => <Badge tone={p.is_active ? 'green' : 'gray'}>{p.is_active ? 'Đang bán' : 'Ngừng bán'}</Badge>, hideOnMobile: true },
    { key: 'act', header: '', align: 'right', cell: (p) => (
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" aria-label={`Lịch sử kho ${p.name}`} onClick={(e) => { e.stopPropagation(); setHistory(p); }}><History className="h-4 w-4" /></Button>
        {isOwner && <Button size="sm" variant="ghost" aria-label={`Điều chỉnh kho ${p.name}`} onClick={(e) => { e.stopPropagation(); setAdjusting(p); }}><SlidersHorizontal className="h-4 w-4" /></Button>}
        {canWrite && <Button size="sm" variant="ghost" aria-label={`Sửa ${p.name}`} onClick={(e) => { e.stopPropagation(); setEditing(p); }}><Pencil className="h-4 w-4" /></Button>}
      </div>) },
  ];

  return (
    <PageContainer>
      <PageHeader title="Sản phẩm & tồn kho" subtitle="Giá vốn tổng là bình quân gia quyền theo lô nhập; chọn “Theo đơn nhập” để xem sản phẩm và giá vốn ban đầu của từng đơn."
        actions={canWrite ? <>{isOwner && <Button variant="secondary" onClick={() => setManagingCategories(true)}><Tags className="h-4 w-4" />Loại sản phẩm</Button>}<Button variant="secondary" onClick={() => setImporting(true)}><FileSpreadsheet className="h-4 w-4" />Nhập từ Excel</Button><Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Thêm sản phẩm</Button></> : undefined} />
      <div className="mb-3 inline-flex rounded-xl border border-stone-200 bg-white p-1" role="tablist" aria-label="Cách hiển thị sản phẩm">
        <button type="button" role="tab" aria-selected={view === 'total'} onClick={() => setView('total')}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium ${view === 'total' ? 'bg-brand-600 text-white' : 'text-stone-600 hover:bg-stone-100'}`}>Tổng sản phẩm</button>
        <button type="button" role="tab" aria-selected={view === 'byImport'} onClick={() => setView('byImport')}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium ${view === 'byImport' ? 'bg-brand-600 text-white' : 'text-stone-600 hover:bg-stone-100'}`}>Theo đơn nhập</button>
      </div>
      {view === 'byImport' && <ImportProductsView products={res.data ?? []} />}
      {view === 'total' && <Card padded={false}>
        <div className="flex flex-col gap-2 border-b border-stone-200 p-3 md:flex-row">
          <SearchBox value={q} onChange={(v) => setParams(v ? { q: v } : {}, { replace: true })} placeholder="Tìm theo tên hoặc mã SKU" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 md:w-[28rem]">
            <Select aria-label="Loại sản phẩm" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Mọi loại</option>{categories.map((c) => <option key={c}>{c}</option>)}</Select>
            <Select aria-label="Tồn kho" value={stock} onChange={(e) => setStock(e.target.value as typeof stock)}><option value="all">Mọi tồn kho</option><option value="low">Sắp hết</option><option value="out">Hết hàng</option></Select>
            <Select aria-label="Trạng thái" value={active} onChange={(e) => setActive(e.target.value as typeof active)}><option value="on">Đang bán</option><option value="off">Ngừng bán</option><option value="all">Tất cả</option></Select>
          </div>
        </div>
        <DataTable columns={cols} rows={res.data ? rows : undefined} rowKey={(p) => p.id} loading={res.loading} error={res.error} onRetry={res.reload}
          onRowClick={canWrite ? (p) => setEditing(p) : undefined}
          emptyTitle={res.data?.length ? 'Không có sản phẩm khớp bộ lọc' : 'Chưa có sản phẩm'}
          emptyDescription={res.data?.length ? undefined : 'Thêm sản phẩm để bắt đầu nhập hàng và bán hàng.'}
          emptyAction={canWrite && !res.data?.length ? <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Thêm sản phẩm</Button> : undefined} />
      </Card>}

      {editing && <ProductForm open product={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); res.reload(); catRes.reload(); }} />}
      {isOwner && <CategoryManager open={managingCategories} categories={catRes.data ?? []} counts={counts} onClose={() => setManagingCategories(false)} onChanged={() => { catRes.reload(); res.reload(); }} />}
      <AdjustStockModal product={adjusting} onClose={() => setAdjusting(null)} onDone={() => { setAdjusting(null); res.reload(); }} />
      {importing && <ProductImportModal open storeId={store.id} defaultThreshold={store.default_low_stock_threshold} existingSkus={(res.data ?? []).map((x) => x.sku)} onClose={() => setImporting(false)} onDone={() => { setImporting(false); res.reload(); }} />}
      <StockHistoryModal product={history} onClose={() => setHistory(null)} />
    </PageContainer>
  );
}
