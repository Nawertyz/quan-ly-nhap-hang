import { useEffect, useRef, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, MoneyInput, NumberInput, Select, Textarea } from '@/components/ui/Input';
import { ImageField } from '@/components/shared/ImageField';
import { useStore } from '@/features/auth/StoreProvider';
import { useToast } from '@/components/ui/Toast';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { importSchema, type ImportFormValues } from '@/schemas';
import { calcConsignmentFee, calcImportTotals, calcLandedUnitCosts, calcTotalWeightKg } from '@/lib/accounting';
import { formatCNY, formatKg, formatVND } from '@/lib/currency';
import { todayStore } from '@/lib/date';
import { listProducts } from '@/features/products/products.service';
import { receiveImport, resolveProductIds, saveImport, setImportStatus } from './imports.service';
import type { ImportOrder } from '@/types';

interface Props { open: boolean; order?: ImportOrder; onClose: () => void; onSaved: (id: string) => void }

type NewStatus = 'ordered' | 'shipping' | 'received';

const emptyItem = { product_id: '', product_name: '', initial_name: '', variant: '', quantity: 1, unit_price_cny: 0, weight_kg: 0 };

export function ImportForm({ open, order, onClose, onSaved }: Props) {
  const { store } = useStore();
  const run = useAction();
  const toast = useToast();
  // Giữ kết quả các bước đã xong để bấm Lưu lại sau lỗi không tạo trùng sản phẩm / đơn nhập
  const resolved = useRef<{ sig: string; ids: string[] } | null>(null);
  const savedId = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const feeManual = useRef(order?.consignment_shipping_vnd != null); // true khi chủ shop tự sửa tổng tiền cân => không tự ghi đè nữa
  const [status, setStatus] = useState<NewStatus>('ordered');
  const [images, setImages] = useState<Record<string, File>>({}); // ảnh theo từng dòng sản phẩm (key = id dòng)
  const products = useResource(() => listProducts(store.id), [store.id], false);
  const { register, control, handleSubmit, setValue, formState: { errors } } = useForm<ImportFormValues>({
    resolver: zodResolver(importSchema),
    defaultValues: order
      ? {
          import_code: order.import_code, supplier_name: order.supplier_name ?? '', ordered_at: order.ordered_at,
          exchange_rate_vnd_per_cny: order.exchange_rate_vnd_per_cny, domestic_shipping_cny: order.domestic_shipping_cny,
          consignment_shipping_vnd: order.consignment_shipping_vnd, consignment_per_kg_vnd: order.consignment_per_kg_vnd,
          warehouse_to_home_shipping_vnd: order.warehouse_to_home_shipping_vnd, total_weight_kg: order.total_weight_kg ?? null,
          notes: order.notes ?? '',
          items: (order.import_order_items ?? []).map((i) => ({ product_id: i.product_id, product_name: i.product_name_snapshot, initial_name: i.product_name_snapshot, variant: i.variant ?? '', quantity: i.quantity, unit_price_cny: i.unit_price_cny, weight_kg: i.weight_kg ?? 0 })),
        }
      : {
          import_code: '', supplier_name: '', ordered_at: todayStore(), exchange_rate_vnd_per_cny: undefined as unknown as number,
          domestic_shipping_cny: 0, consignment_shipping_vnd: null, consignment_per_kg_vnd: null, warehouse_to_home_shipping_vnd: null, total_weight_kg: null, notes: '', items: [emptyItem],
        },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const watched = useWatch({ control });

  const rate = Number(watched.exchange_rate_vnd_per_cny) || 0;
  const items = (watched.items ?? []).map((i) => ({ quantity: Number(i?.quantity) || 0, unitPriceCny: Number(i?.unit_price_cny) || 0, weightKg: Number(i?.weight_kg) || 0 }));
  const perKg = watched.consignment_per_kg_vnd ?? null;
  const itemsKg = calcTotalWeightKg(items); // tổng từ cân từng sản phẩm (không bắt buộc)
  const totalKg = Number(watched.total_weight_kg) || itemsKg; // ưu tiên tổng cân nhập cho cả đơn
  const unitCosts = calcLandedUnitCosts(items, rate, Number(watched.domestic_shipping_cny) || 0, perKg);
  const totals = calcImportTotals(items, rate, Number(watched.domestic_shipping_cny) || 0, watched.consignment_shipping_vnd ?? null, watched.warehouse_to_home_shipping_vnd ?? null);

  /** Tổng cân (từ cân nặng từng sản phẩm) × giá/kg => tự điền "Tổng tiền cân" (vẫn sửa tay được). */
  const autoFee = calcConsignmentFee(totalKg, perKg);
  useEffect(() => {
    if (feeManual.current || autoFee === null) return;
    setValue('consignment_shipping_vnd', autoFee, { shouldDirty: true });
  }, [autoFee, setValue]);

  /** Ảnh hiện có của sản phẩm khớp với tên đang gõ (để hiển thị, không tải lại). */
  const matchedImage = (idx: number): string | null => {
    const name = (watched.items?.[idx]?.product_name ?? '').trim().toLowerCase();
    if (!name) return null;
    const p = (products.data ?? []).find((x) => x.name.trim().toLowerCase() === name || x.sku.trim().toLowerCase() === name);
    return p?.image_url ?? null;
  };

  const submit = handleSubmit(async (values) => {
    setBusy(true);
    const r = await run(async () => {
      if (!savedId.current) {
        const sig = JSON.stringify(values.items.map((i) => [i.product_id, i.product_name.trim().toLowerCase()]));
        if (resolved.current?.sig !== sig) {
          const ids = await resolveProductIds(store.id, values.items, products.data ?? [], store.default_low_stock_threshold, fields.map((f) => images[f.id]));
          resolved.current = { sig, ids };
          products.reload(); // sản phẩm vừa tạo phải có trong danh sách, tránh tạo trùng ở lần lưu sau
        }
        savedId.current = await saveImport(store.id, values, order, resolved.current.ids);
      }
      const id = savedId.current;
      // Đơn mới lưu ở trạng thái "Đã đặt" (hoặc trạng thái đã chọn). Chỉ cộng tồn kho khi chọn/xác nhận "Đã nhập kho".
      if (!order && status !== 'ordered') {
        try {
          if (status === 'received') await receiveImport(id);
          else await setImportStatus(id, 'shipping');
        } catch (e) {
          toast.error('Đơn nhập đã được tạo nhưng chưa chuyển được trạng thái. Bấm Lưu lần nữa để thử lại bước này (không tạo thêm đơn).');
          throw e;
        }
      }
      return id;
    }, order ? 'Đã cập nhật đơn nhập' : status === 'received' ? 'Đã tạo đơn nhập và cộng vào tồn kho' : 'Đã tạo đơn nhập');
    setBusy(false);
    if (r.ok) onSaved(r.value);
  });

  return (
    <Modal open={open} title={order ? `Sửa đơn nhập ${order.import_code}` : 'Tạo đơn nhập hàng'} onClose={onClose} size="lg"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Hủy</Button><Button type="submit" form="import-form" loading={busy}>Lưu đơn nhập</Button></>}>
      <form id="import-form" onSubmit={(e) => { e.stopPropagation(); void submit(e); }} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Mã đơn nhập / mã vận đơn" hint="Dùng để tra sản phẩm theo đơn ở trang Sản phẩm. Để trống để hệ thống tự tạo" {...register('import_code')} error={errors.import_code?.message} />
          <Input label="Ngày đặt" type="date" required {...register('ordered_at')} error={errors.ordered_at?.message} />
          <Input label="Nhà cung cấp" {...register('supplier_name')} error={errors.supplier_name?.message} />
          {!order && (
            <Select label="Trạng thái đơn" value={status} onChange={(e) => setStatus(e.target.value as NewStatus)} hint="Mặc định là Đã đặt. Có thể chuyển trạng thái ở trang chi tiết đơn.">
              <option value="ordered">Đã đặt</option><option value="shipping">Đang giao</option><option value="received">Đã nhập kho (cộng tồn ngay)</option>
            </Select>
          )}
          <Controller control={control} name="exchange_rate_vnd_per_cny" render={({ field }) => (
            <NumberInput label="Tỷ giá của đơn (VND/CNY)" required hint="Tỷ giá lưu riêng cho đơn này, không ảnh hưởng đơn khác" value={field.value} onChange={field.onChange} error={errors.exchange_rate_vnd_per_cny?.message} />
          )} />
        </div>

        <div>
          <p className="label">Sản phẩm nhập</p>
          <datalist id="import-products">{(products.data ?? []).filter((p) => p.is_active).map((p) => <option key={p.id} value={p.name}>{p.sku}</option>)}</datalist>
          <p className="mb-2 text-xs text-slate-500">Gõ tên sản phẩm. Nếu chưa có trong kho, hệ thống tự tạo sản phẩm mới (có thể tải ảnh ngay tại đây). Tồn kho chỉ tăng khi đơn ở trạng thái "Đã nhập kho" (đơn A: 2, đơn tiếp theo: 3 → tồn 5).</p>
          <div className="space-y-3">
            {fields.map((f, idx) => {
              const line = totals.lines[idx];
              return (
                <div key={f.id} className="rounded-xl border border-brand-100 p-3">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                    <Input label="Tên sản phẩm" required list="import-products" autoComplete="off" wrapperClassName="col-span-2 sm:col-span-3" placeholder="Gõ tên hoặc chọn từ gợi ý" {...register(`items.${idx}.product_name`)} error={errors.items?.[idx]?.product_name?.message} />
                    <Input label="Phân loại" wrapperClassName="col-span-2 sm:col-span-3" {...register(`items.${idx}.variant`)} placeholder="Màu, size…" />
                    {/* Một hàng 3 ô: Số lượng (trái) · Cân nặng/cái (giữa) · Giá nhập/cái (phải) */}
                    <div className="col-span-2 grid grid-cols-3 gap-3 sm:col-span-6">
                      <Controller control={control} name={`items.${idx}.quantity`} render={({ field }) => (
                        <NumberInput label="Số lượng" step="1" min={1} value={field.value} onChange={field.onChange} error={errors.items?.[idx]?.quantity?.message} />
                      )} />
                      <Controller control={control} name={`items.${idx}.weight_kg`} render={({ field }) => (
                        <NumberInput label="Cân nặng / cái" suffix="kg" step="0.01" min={0} value={field.value} onChange={(v) => field.onChange(v ?? 0)} error={errors.items?.[idx]?.weight_kg?.message} />
                      )} />
                      <Controller control={control} name={`items.${idx}.unit_price_cny`} render={({ field }) => (
                        <NumberInput label="Giá nhập / cái" suffix="¥" value={field.value} onChange={field.onChange} error={errors.items?.[idx]?.unit_price_cny?.message} />
                      )} />
                    </div>
                    <div className="col-span-2 flex items-end justify-between gap-2 sm:col-span-6">
                      <p className="text-xs text-slate-600">Tiền hàng: {formatCNY(line?.cny ?? 0)} = <b>{formatVND(line?.vnd ?? 0)}</b> · Giá vốn ban đầu/cái (tạm tính): <b className="text-brand-800">{formatVND(unitCosts[idx] ?? 0)}</b></p>
                      {fields.length > 1 && <Button variant="ghost" size="sm" aria-label="Xóa dòng" onClick={() => { setImages((m) => { const n = { ...m }; delete n[f.id]; return n; }); remove(idx); }}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                  </div>
                  <div className="mt-3">
                    <ImageField currentPath={matchedImage(idx)} name={watched.items?.[idx]?.product_name || 'Sản phẩm'} file={images[f.id] ?? null}
                      onFile={(file) => setImages((m) => { const n = { ...m }; if (file) n[f.id] = file; else delete n[f.id]; return n; })} />
                  </div>
                </div>
              );
            })}
          </div>
          {typeof errors.items?.message === 'string' && <p className="mt-1 text-xs text-red-600" role="alert">{errors.items.message}</p>}
          <Button variant="secondary" size="sm" className="mt-2" onClick={() => append(emptyItem)}><Plus className="h-4 w-4" />Thêm sản phẩm</Button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Controller control={control} name="domestic_shipping_cny" render={({ field }) => (
            <NumberInput label="Ship nội địa TQ" suffix="¥" value={field.value} onChange={field.onChange} error={errors.domestic_shipping_cny?.message} />
          )} />
          <Controller control={control} name="warehouse_to_home_shipping_vnd" render={({ field }) => (
            <MoneyInput label="Ship kho VN về nhà" hint="Để trống = chưa cập nhật" value={field.value} onChange={field.onChange} error={errors.warehouse_to_home_shipping_vnd?.message} />
          )} />
          <div className="space-y-3 rounded-xl border border-brand-100 p-3 sm:col-span-2">
            <p className="text-sm font-semibold">Phí cân / ký gửi TQ→VN</p>
            <p className="text-xs text-slate-500">Chỉ cần nhập tổng cân cả đơn. Nếu có nhập cân từng sản phẩm thì phí cân (cân/cái × giá/kg) còn được cộng vào giá vốn ban đầu của sản phẩm đó.</p>
            <div className="grid grid-cols-2 gap-3">
              <Controller control={control} name="total_weight_kg" render={({ field }) => (
                <NumberInput label="Tổng cân của đơn" suffix="kg" step="0.01" min={0} placeholder={itemsKg > 0 ? String(itemsKg) : undefined} hint={itemsKg > 0 ? `Phải bằng tổng cân các sản phẩm (${formatKg(itemsKg)} kg). Để trống = tự lấy số này` : 'Chưa nhập cân từng sản phẩm nên có thể nhập tổng cân tự do'} value={field.value} onChange={(v) => { feeManual.current = false; field.onChange(v); }} error={errors.total_weight_kg?.message} />
              )} />
              <Controller control={control} name="consignment_per_kg_vnd" render={({ field }) => (
                <MoneyInput label="Giá cân / 1 kg" value={field.value} onChange={(v) => { feeManual.current = false; field.onChange(v); }} error={errors.consignment_per_kg_vnd?.message} />
              )} />
            </div>
            <Controller control={control} name="consignment_shipping_vnd" render={({ field }) => (
              <MoneyInput label="Tổng tiền cân" hint={autoFee !== null && !feeManual.current ? `= ${totalKg} kg × ${formatVND(perKg ?? 0)} (tự tính, vẫn sửa tay được)` : 'Nhập tổng cân và giá/kg để tự tính, hoặc nhập thẳng tổng tiền thực tế. Để trống = chưa cập nhật'} value={field.value} onChange={(v) => { feeManual.current = true; field.onChange(v); }} error={errors.consignment_shipping_vnd?.message} />
            )} />
          </div>
        </div>
        <Textarea label="Ghi chú" {...register('notes')} />

        <div className="rounded-xl bg-brand-50 p-3 text-sm">
          <p className="mb-2 font-semibold">Tổng hợp chi phí</p>
          <dl className="space-y-1.5">
            <div className="flex justify-between gap-3"><dt>Tiền hàng</dt><dd>{formatCNY(totals.goodsCny)} = {formatVND(totals.goodsVnd)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Ship nội địa</dt><dd>{formatCNY(Number(watched.domestic_shipping_cny) || 0)} = {formatVND(totals.domesticShippingVnd)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Hàng + ship nội địa</dt><dd className="font-semibold">{formatVND(totals.goodsAndDomesticVnd)}</dd></div>
            {totalKg > 0 && <div className="flex justify-between gap-3"><dt>Tổng cân</dt><dd>{formatKg(totalKg)} kg{perKg ? ` × ${formatVND(perKg)}/kg` : ''}</dd></div>}
            <div className="flex justify-between gap-3"><dt>Phí ký gửi</dt><dd>{watched.consignment_shipping_vnd == null ? <span className="text-amber-700">Chưa cập nhật</span> : <>{totalKg > 0 && `${formatKg(totalKg)} kg = `}{formatVND(watched.consignment_shipping_vnd)}</>}</dd></div>
            <div className="flex justify-between gap-3"><dt>Ship kho về nhà</dt><dd>{watched.warehouse_to_home_shipping_vnd == null ? <span className="text-amber-700">Chưa cập nhật</span> : formatVND(watched.warehouse_to_home_shipping_vnd)}</dd></div>
            <div className="flex justify-between gap-3 border-t border-brand-100 pt-2 text-base font-bold text-brand-800"><dt>Tổng chi phí đã biết</dt><dd>{formatVND(totals.totalKnownVnd)}</dd></div>
          </dl>
          {!totals.isComplete && <p className="mt-2 text-xs text-amber-700">Tổng chưa đầy đủ: khoản chưa cập nhật không được coi là miễn phí.</p>}
        </div>
      </form>
    </Modal>
  );
}
