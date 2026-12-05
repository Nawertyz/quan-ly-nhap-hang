import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, PackageCheck, Pencil, Trash2, Truck, Undo2, XCircle } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { ProductImage } from '@/components/shared/ProductImage';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Input, MoneyInput, NumberInput } from '@/components/ui/Input';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ImportBadge } from '@/components/ui/StatusBadge';
import { ErrorState, LoadingState } from '@/components/ui/LoadingState';
import { useStore } from '@/features/auth/StoreProvider';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { calcDisplayWeightKg, calcImportTotals, calcLandedUnitCosts, calcTotalWeightKg } from '@/lib/accounting';
import { formatCNY, formatKg, formatNumber, formatVND } from '@/lib/currency';
import { formatDate, formatDateTime } from '@/lib/date';
import { feesSchema, type FeesFormValues } from '@/schemas';
import { cancelImport, deleteImport, getImport, receiveImport, recostImport, setImportStatus, updateImportFees } from './imports.service';
import { ImportForm } from './ImportForm';
import { listProducts } from '@/features/products/products.service';
import type { ImportItem, ImportOrder } from '@/types';

function FeesForm({ order, onSaved }: { order: ImportOrder; onSaved: () => void }) {
  const run = useAction();
  const { canWrite } = useStore();
  const [busy, setBusy] = useState(false);
  const { control, handleSubmit, setError, formState: { errors } } = useForm<FeesFormValues>({
    resolver: zodResolver(feesSchema),
    defaultValues: { consignment_shipping_vnd: order.consignment_shipping_vnd, warehouse_to_home_shipping_vnd: order.warehouse_to_home_shipping_vnd, total_weight_kg: order.total_weight_kg ?? null },
  });
  const itemsKg = calcTotalWeightKg((order.import_order_items ?? []).map((i) => ({ quantity: i.quantity, unitPriceCny: i.unit_price_cny, weightKg: i.weight_kg ?? 0 })));
  const submit = handleSubmit(async (v) => {
    if (v.total_weight_kg != null && itemsKg > 0 && Math.abs(v.total_weight_kg - itemsKg) > 0.0005) {
      setError('total_weight_kg', { message: `Tổng cân phải bằng tổng cân các sản phẩm (${formatKg(itemsKg)} kg)` });
      return;
    }
    setBusy(true);
    const r = await run(() => updateImportFees(order, v.consignment_shipping_vnd, v.warehouse_to_home_shipping_vnd, v.total_weight_kg), 'Đã cập nhật phí');
    setBusy(false);
    if (r.ok) onSaved();
  });
  return (
    <form onSubmit={(e) => void submit(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-2" noValidate>
      <Controller control={control} name="consignment_shipping_vnd" render={({ field }) => (
        <MoneyInput label="Phí cân/ký gửi TQ→VN" hint="Để trống = chưa cập nhật" disabled={!canWrite} value={field.value} onChange={field.onChange} error={errors.consignment_shipping_vnd?.message} />
      )} />
      <Controller control={control} name="total_weight_kg" render={({ field }) => (
        <NumberInput label="Tổng cân của đơn" suffix="kg" step="0.01" min={0} hint={itemsKg > 0 ? `Phải bằng tổng cân các sản phẩm (${formatKg(itemsKg)} kg)` : 'Không bắt buộc. Nhập để hiện số cân ở phần Phí ký gửi'} disabled={!canWrite} value={field.value} onChange={field.onChange} error={errors.total_weight_kg?.message} />
      )} />
      <Controller control={control} name="warehouse_to_home_shipping_vnd" render={({ field }) => (
        <MoneyInput label="Ship kho VN về nhà" hint="Để trống = chưa cập nhật" disabled={!canWrite} value={field.value} onChange={field.onChange} error={errors.warehouse_to_home_shipping_vnd?.message} />
      )} />
      {canWrite && order.status !== 'cancelled' && <div className="sm:col-span-2"><Button type="submit" size="sm" loading={busy}>Lưu phí</Button></div>}
    </form>
  );
}

/** Đơn đã nhập kho từ trước: nhập cân nặng + giá cân/kg để tính lại giá vốn ban đầu theo cách mới. */
function RecostForm({ order, onSaved }: { order: ImportOrder; onSaved: () => void }) {
  const run = useAction();
  const items = order.import_order_items ?? [];
  const [perKg, setPerKg] = useState<number | null>(order.consignment_per_kg_vnd);
  const [weights, setWeights] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.weight_kg ? String(i.weight_kg) : ''])));
  const [busy, setBusy] = useState(false);
  const w = (id: string) => Number((weights[id] ?? '').replace(',', '.')) || 0;
  const lines = items.map((i) => ({ quantity: i.quantity, unitPriceCny: i.unit_price_cny, weightKg: w(i.id) }));
  const next = calcLandedUnitCosts(lines, order.exchange_rate_vnd_per_cny, order.domestic_shipping_cny, perKg ?? 0);
  const submit = async () => {
    if (perKg == null) return;
    setBusy(true);
    const r = await run(() => recostImport(order, perKg, items.map((i) => ({ item_id: i.id, weight_kg: w(i.id) }))), 'Đã tính lại giá vốn');
    setBusy(false);
    if (r.ok) onSaved();
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">Nhập cân nặng mỗi cái và giá cân/kg của đơn này để giá vốn ban đầu có thêm phí cân. Hàng đã bán giữ nguyên giá vốn cũ; chỉ giá vốn bình quân của hàng còn tồn kho được điều chỉnh.</p>
      <MoneyInput label="Giá cân / 1 kg" value={perKg} onChange={setPerKg} />
      {items.map((i, idx) => (
        <div key={i.id} className="grid grid-cols-2 items-end gap-3">
          <Input label={`${i.product_name_snapshot} — cân/cái (kg)`} inputMode="decimal" placeholder="VD: 1,32" value={weights[i.id] ?? ''} onChange={(e) => setWeights((m) => ({ ...m, [i.id]: e.target.value }))} />
          <p className="pb-2 text-xs text-slate-600">Giá vốn/cái: {formatVND(i.unit_cost_vnd ?? 0)} → <b className="text-brand-800">{formatVND(next[idx] ?? 0)}</b></p>
        </div>
      ))}
      <Button size="sm" loading={busy} disabled={perKg == null} onClick={() => void submit()}>Tính lại giá vốn</Button>
    </div>
  );
}

export default function ImportDetailPage() {
  const { id = '' } = useParams();
  const { canWrite, isOwner, store } = useStore();
  const run = useAction();
  const navigate = useNavigate();
  const res = useResource(() => getImport(id), [id]);
  const products = useResource(() => listProducts(store.id), [store.id], false);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'receive' | 'cancel' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const o = res.data;

  if (res.error && !o) return <PageContainer><ErrorState message={res.error} onRetry={res.reload} /></PageContainer>;
  if (!o) return <PageContainer><LoadingState /></PageContainer>;

  const items = o.import_order_items ?? [];
  const t = calcImportTotals(items.map((i) => ({ quantity: i.quantity, unitPriceCny: i.unit_price_cny })), o.exchange_rate_vnd_per_cny, o.domestic_shipping_cny, o.consignment_shipping_vnd, o.warehouse_to_home_shipping_vnd);
  const displayKg = calcDisplayWeightKg(items.map((i) => ({ quantity: i.quantity, unitPriceCny: i.unit_price_cny, weightKg: i.weight_kg ?? 0 })), o.consignment_shipping_vnd, o.consignment_per_kg_vnd, o.total_weight_kg);
  const pmap = new Map((products.data ?? []).map((p) => [p.id, p]));

  const doConfirm = async () => {
    setBusy(true);
    if (confirm === 'delete') {
      const r = await run(() => deleteImport(o.id), `Đã xóa đơn nhập ${o.import_code}`);
      setBusy(false);
      if (r.ok) { setConfirm(null); navigate('/imports', { replace: true }); }
      return;
    }
    const r = await run(() => (confirm === 'receive' ? receiveImport(o.id) : cancelImport(o.id)), confirm === 'receive' ? 'Đã nhập kho' : 'Đã hủy đơn nhập');
    setBusy(false);
    if (r.ok) { setConfirm(null); res.reload(); }
  };

  const changeStatus = async (next: 'ordered' | 'shipping', msg: string) => {
    setBusy(true);
    const r = await run(() => setImportStatus(o.id, next), msg);
    setBusy(false);
    if (r.ok) res.reload();
  };

  const cols: Column<ImportItem>[] = [
    { key: 'p', header: 'Sản phẩm', cell: (i) => (
      <div className="flex min-w-[200px] items-center gap-3"><ProductImage path={pmap.get(i.product_id)?.image_url} name={i.product_name_snapshot} className="h-10 w-10" />
        <div><p className="font-medium text-slate-900">{i.product_name_snapshot}</p><p className="text-xs text-slate-500">{i.sku_snapshot}{i.variant ? ` · ${i.variant}` : ''}</p></div></div>) },
    { key: 'v', header: 'Thành tiền VND', align: 'right', cell: (i) => formatVND(Math.round(i.quantity * i.unit_price_cny * o.exchange_rate_vnd_per_cny)) },
    { key: 'q', header: 'SL', align: 'right', cell: (i) => formatNumber(i.quantity) },
    { key: 'u', header: 'Giá nhập', align: 'right', cell: (i) => formatCNY(i.unit_price_cny) },
    { key: 'c', header: 'Thành tiền CNY', align: 'right', cell: (i) => formatCNY(i.quantity * i.unit_price_cny) },
    { key: 'w', header: 'Cân/cái', align: 'right', cell: (i) => (i.weight_kg ? `${formatKg(i.weight_kg)} kg` : '—'), hideOnMobile: true },
    { key: 'cost', header: 'Giá vốn/cái', align: 'right', cell: (i) => (i.unit_cost_vnd == null ? <span className="text-slate-400">Chưa nhập kho</span> : formatVND(i.unit_cost_vnd)) },
  ];

  return (
    <PageContainer>
      <Link to="/imports" className="mb-2 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><ArrowLeft className="h-4 w-4" />Danh sách đơn nhập</Link>
      <PageHeader title={`Đơn nhập ${o.import_code}`} subtitle={`Đặt ngày ${formatDate(o.ordered_at)} · ${o.supplier_name ?? 'Chưa ghi nhà cung cấp'} · tỷ giá ${formatNumber(o.exchange_rate_vnd_per_cny)}`}
        actions={<>
          <ImportBadge status={o.status} />
          {canWrite && (o.status === 'ordered' || o.status === 'shipping') && <>
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" />Sửa</Button>
            {o.status === 'ordered'
              ? <Button variant="secondary" size="sm" loading={busy} onClick={() => void changeStatus('shipping', 'Đã chuyển sang Đang giao')}><Truck className="h-4 w-4" />Chuyển sang đang giao</Button>
              : <Button variant="secondary" size="sm" loading={busy} onClick={() => void changeStatus('ordered', 'Đã chuyển về Đã đặt')}><Undo2 className="h-4 w-4" />Quay lại đã đặt</Button>}
            <Button size="sm" onClick={() => setConfirm('receive')}><PackageCheck className="h-4 w-4" />Xác nhận nhập kho</Button>
            <Button variant="danger" size="sm" onClick={() => setConfirm('cancel')}><XCircle className="h-4 w-4" />Hủy đơn</Button>
          </>}
          {isOwner && store.allow_delete_imports && (
            <Button variant="danger" size="sm" onClick={() => setConfirm('delete')}><Trash2 className="h-4 w-4" />Xóa đơn</Button>
          )}
        </>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Sản phẩm" padded={false} className="lg:col-span-2"><DataTable columns={cols} rows={items} rowKey={(i) => i.id} pageSize={20} /></Card>
        <div className="space-y-4">
          <Card title="Tổng hợp chi phí">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt>Tiền hàng</dt><dd>{formatCNY(t.goodsCny)} = {formatVND(t.goodsVnd)}</dd></div>
              <div className="flex justify-between"><dt>Ship nội địa</dt><dd>{formatCNY(o.domestic_shipping_cny)} = {formatVND(t.domesticShippingVnd)}</dd></div>
              <div className="flex justify-between"><dt>Hàng + ship nội địa</dt><dd className="font-semibold">{formatVND(t.goodsAndDomesticVnd)}</dd></div>
              {displayKg > 0 && <div className="flex justify-between"><dt>Tổng cân</dt><dd>{formatKg(displayKg)} kg{o.consignment_per_kg_vnd ? ` × ${formatVND(o.consignment_per_kg_vnd)}/kg` : ''}</dd></div>}
              <div className="flex justify-between"><dt>Phí ký gửi</dt><dd>{o.consignment_shipping_vnd == null ? <span className="text-amber-600">Chưa cập nhật</span> : <>{displayKg > 0 && `${formatKg(displayKg)} kg = `}{formatVND(o.consignment_shipping_vnd)}</>}</dd></div>
              <div className="flex justify-between"><dt>Ship kho về nhà</dt><dd>{o.warehouse_to_home_shipping_vnd == null ? <span className="text-amber-600">Chưa cập nhật</span> : formatVND(o.warehouse_to_home_shipping_vnd)}</dd></div>
              <div className="flex justify-between border-t border-brand-100 pt-2 text-base font-bold text-brand-800"><dt>Tổng chi phí đã biết</dt><dd>{formatVND(t.totalKnownVnd)}</dd></div>
            </dl>
            {!t.isComplete && <p className="mt-2 text-xs text-amber-700">Tổng chưa đầy đủ: khoản chưa cập nhật không được coi là miễn phí.</p>}
            {o.received_at && <p className="mt-2 text-xs text-slate-500">Nhập kho lúc {formatDateTime(o.received_at)}. Giá vốn từng sản phẩm của đơn này đã chốt (gồm ship nội địa chia đều và phí cân); giá vốn tổng của sản phẩm tính bình quân gia quyền.</p>}
          </Card>
          {canWrite && o.status === 'received' && <Card title="Tính lại giá vốn theo cách mới (có phí cân)"><RecostForm key={o.version} order={o} onSaved={res.reload} /></Card>}
          <Card title="Cập nhật phí sau khi nhận hàng"><FeesForm key={o.version} order={o} onSaved={res.reload} /></Card>
          {o.notes && <Card title="Ghi chú"><p className="whitespace-pre-wrap text-sm">{o.notes}</p></Card>}
        </div>
      </div>
      {editing && <ImportForm open order={o} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); res.reload(); }} />}
      <ConfirmDialog open={confirm !== null} title={confirm === 'receive' ? 'Xác nhận nhập kho' : confirm === 'delete' ? `Xóa đơn nhập ${o.import_code}` : 'Hủy đơn nhập'} danger={confirm !== 'receive'} loading={busy} confirmLabel={confirm === 'receive' ? 'Nhập kho' : confirm === 'delete' ? 'Xóa đơn' : 'Hủy đơn'} onConfirm={() => void doConfirm()} onCancel={() => setConfirm(null)}>
        {confirm === 'receive' && 'Tồn kho sẽ tăng theo số lượng và giá vốn bình quân được cập nhật. Sau khi nhập kho không sửa được dòng hàng và tỷ giá.'}
        {confirm === 'cancel' && 'Đơn nhập chưa nhập kho sẽ bị hủy và không còn tính vào chi phí.'}
        {confirm === 'delete' && (o.status === 'received'
          ? 'Đơn này đã nhập kho: hệ thống sẽ trừ lại số lượng đã nhập khỏi tồn kho, tính lại giá vốn bình quân và ghi vào lịch sử kho. Nếu hàng đã bán bớt (tồn hiện tại thấp hơn số đã nhập) thì không xóa được. Đơn bị xóa vĩnh viễn, nội dung vẫn lưu trong nhật ký thao tác. Không thể hoàn tác.'
          : 'Đơn nhập sẽ bị xóa vĩnh viễn (tồn kho không đổi, nội dung vẫn lưu trong nhật ký thao tác). Không thể hoàn tác.')}
      </ConfirmDialog>
    </PageContainer>
  );
}
