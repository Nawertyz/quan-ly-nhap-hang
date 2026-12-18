import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, MoneyInput, NumberInput, Select } from '@/components/ui/Input';
import { ImageField } from '@/components/shared/ImageField';
import { useStore } from '@/features/auth/StoreProvider';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { categoryNameSchema, productSchema, type ProductFormValues } from '@/schemas';
import { saveProduct } from './products.service';
import { addCategory, categoryNames, listCategories } from './categories.service';
import type { Product } from '@/types';

const NEW_CATEGORY = '__new__';

interface Props { open: boolean; product?: Product; onClose: () => void; onSaved: (p: Product) => void }

export function ProductForm({ open, product, onClose, onSaved }: Props) {
  const { store, isOwner } = useStore();
  const run = useAction();
  const cats = useResource(() => listCategories(store.id), [store.id], false);
  const [newCategory, setNewCategory] = useState('');
  const [newCategoryError, setNewCategoryError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const { register, control, handleSubmit, formState: { errors } } = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      sku: product?.sku ?? '',
      name: product?.name ?? '',
      category: product?.category ?? '',
      reference_price_cny: product?.reference_price_cny ?? null,
      reference_rate_vnd_per_cny: product?.reference_rate_vnd_per_cny ?? null,
      selling_price_vnd: product?.selling_price_vnd ?? 0,
      low_stock_threshold: product?.low_stock_threshold ?? store.default_low_stock_threshold,
      is_active: product?.is_active ?? true,
    },
  });

  const submit = handleSubmit(async (values) => {
    let category = values.category ?? '';
    if (category === NEW_CATEGORY) {
      const parsed = categoryNameSchema.safeParse(newCategory);
      if (!parsed.success) { setNewCategoryError(parsed.error.issues[0].message); return; }
      category = parsed.data;
    }
    setBusy(true);
    const r = await run(async () => {
      // Loại gõ mới: tạo trong danh sách trước (bỏ qua nếu đã có tên trùng), rồi mới lưu sản phẩm
      if (values.category === NEW_CATEGORY) {
        const exists = (cats.data ?? []).some((c) => c.name.trim().toLowerCase() === category.toLowerCase());
        if (!exists) { try { await addCategory(store.id, category); } catch (e) { const code = (e as { code?: string }).code; if (code !== '42501' && code !== '23505') throw e; /* nhân viên không tạo loại mới: sản phẩm vẫn lưu tên loại */ } }
      }
      return saveProduct({ storeId: store.id, values: { ...values, category }, imageFile: file, existing: product });
    }, product ? 'Đã cập nhật sản phẩm' : 'Đã thêm sản phẩm');
    setBusy(false);
    if (r.ok) onSaved(r.value);
  });

  return (
    <Modal
      open={open}
      title={product ? 'Sửa sản phẩm' : 'Thêm sản phẩm'}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Hủy</Button><Button type="submit" form="product-form" loading={busy}>Lưu sản phẩm</Button></>}
    >
      <form id="product-form" onSubmit={(e) => { e.stopPropagation(); void submit(e); }} className="grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2"><ImageField currentPath={product?.image_url} name={product?.name ?? 'Sản phẩm'} file={file} onFile={setFile} /></div>
        <Input label="Mã SKU" required {...register('sku')} error={errors.sku?.message} autoCapitalize="characters" />
        <Controller control={control} name="category" render={({ field }) => {
          const options = categoryNames(cats.data ?? [], product?.category ? [{ category: product.category }] : []);
          return (
            <div className="space-y-2">
              <Select label="Loại sản phẩm" value={field.value ?? ''} onChange={(e) => { field.onChange(e.target.value); setNewCategoryError(null); }} error={errors.category?.message}
                hint={cats.loading ? 'Đang tải danh sách loại…' : options.length === 0 && !isOwner ? 'Chưa có loại nào. Nhờ chủ cửa hàng thêm loại sản phẩm.' : undefined}>
                <option value="">Chưa phân loại</option>
                {options.map((c) => <option key={c} value={c}>{c}</option>)}
                {isOwner && <option value={NEW_CATEGORY}>+ Thêm loại mới…</option>}
              </Select>
              {field.value === NEW_CATEGORY && (
                <Input aria-label="Tên loại mới" autoFocus placeholder="VD: Xe ô tô, Xe máy, Hoa…" value={newCategory}
                  onChange={(e) => { setNewCategory(e.target.value); setNewCategoryError(null); }} error={newCategoryError ?? undefined} />
              )}
            </div>
          );
        }} />
        <Input label="Tên sản phẩm" required wrapperClassName="sm:col-span-2" {...register('name')} error={errors.name?.message} />
        <Controller control={control} name="reference_price_cny" render={({ field }) => (
          <NumberInput label="Giá nhập tham khảo (CNY)" suffix="¥" value={field.value} onChange={field.onChange} error={errors.reference_price_cny?.message} />
        )} />
        <Controller control={control} name="reference_rate_vnd_per_cny" render={({ field }) => (
          <NumberInput label="Tỷ giá tham chiếu (VND/CNY)" value={field.value} onChange={field.onChange} error={errors.reference_rate_vnd_per_cny?.message} />
        )} />
        <Controller control={control} name="selling_price_vnd" render={({ field }) => (
          <MoneyInput label="Giá bán" required value={field.value} onChange={field.onChange} error={errors.selling_price_vnd?.message} />
        )} />
        <Controller control={control} name="low_stock_threshold" render={({ field }) => (
          <NumberInput label="Ngưỡng cảnh báo tồn thấp" step="1" min={0} value={field.value} onChange={field.onChange} error={errors.low_stock_threshold?.message} />
        )} />
        {product && (
          <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs text-stone-600 sm:col-span-2">
            Tồn kho và giá vốn không sửa trực tiếp: tồn kho thay đổi khi nhập kho, giao hàng hoặc điều chỉnh kho; giá vốn tự tính theo các lô nhập.
          </p>
        )}
        <label className="flex min-h-[44px] items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="h-5 w-5 rounded border-stone-300 text-brand-600" {...register('is_active')} />
          Đang kinh doanh
        </label>
      </form>
    </Modal>
  );
}
