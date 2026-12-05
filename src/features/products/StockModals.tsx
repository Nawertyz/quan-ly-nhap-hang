import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, NumberInput } from '@/components/ui/Input';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { adjustSchema, type AdjustValues } from '@/schemas';
import { formatDateTime } from '@/lib/date';
import { adjustStock, listMovements } from './products.service';
import type { Product, StockMovement } from '@/types';

export function AdjustStockModal({ product, onClose, onDone }: { product: Product | null; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const { register, control, handleSubmit, formState: { errors } } = useForm<AdjustValues>({ resolver: zodResolver(adjustSchema), defaultValues: { delta: undefined as unknown as number, note: '' } });
  if (!product) return null;
  const submit = handleSubmit(async (v) => {
    setBusy(true);
    const r = await run(() => adjustStock(product.id, v.delta, v.note), 'Đã điều chỉnh tồn kho');
    setBusy(false);
    if (r.ok) onDone();
  });
  return (
    <Modal open title={`Điều chỉnh kho – ${product.name}`} onClose={onClose} size="sm"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Hủy</Button><Button type="submit" form="adjust-form" loading={busy}>Lưu điều chỉnh</Button></>}>
      <form id="adjust-form" onSubmit={(e) => { e.stopPropagation(); void submit(e); }} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">Tồn hiện tại: <b>{product.stock_quantity}</b>. Nhập số dương để tăng, số âm để giảm (kiểm kê, hỏng, mất…).</p>
        <Controller control={control} name="delta" render={({ field }) => <NumberInput label="Số lượng điều chỉnh" step="1" value={field.value} onChange={field.onChange} error={errors.delta?.message} />} />
        <Input label="Lý do" {...register('note')} error={errors.note?.message} />
      </form>
    </Modal>
  );
}

const TYPE_LABEL: Record<StockMovement['movement_type'], string> = { import: 'Nhập kho', sale: 'Bán hàng', return: 'Hoàn hàng', adjustment: 'Điều chỉnh' };

export function StockHistoryModal({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const res = useResource(() => (product ? listMovements(product.id) : Promise.resolve([])), [product?.id], false);
  if (!product) return null;
  const cols: Column<StockMovement>[] = [
    { key: 'd', header: 'Thời gian', cell: (m) => formatDateTime(m.created_at) },
    { key: 't', header: 'Loại', cell: (m) => TYPE_LABEL[m.movement_type] },
    { key: 'q', header: 'Thay đổi', align: 'right', cell: (m) => <span className={m.quantity_delta > 0 ? 'text-emerald-600' : 'text-red-600'}>{m.quantity_delta > 0 ? '+' : ''}{m.quantity_delta}</span> },
    { key: 'a', header: 'Tồn sau', align: 'right', cell: (m) => m.stock_after },
    { key: 'n', header: 'Ghi chú', cell: (m) => m.note ?? '—' },
  ];
  return (
    <Modal open title={`Lịch sử kho – ${product.name}`} onClose={onClose} size="lg">
      <DataTable columns={cols} rows={res.data} rowKey={(m) => m.id} loading={res.loading} error={res.error} onRetry={res.reload} emptyTitle="Chưa có biến động kho" />
    </Modal>
  );
}
