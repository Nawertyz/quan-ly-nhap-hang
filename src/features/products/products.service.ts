import { fetchAll, supabase, unwrap, PRODUCT_BUCKET } from '@/lib/supabase';
import { removeImage, uploadImage } from '@/lib/storage';
import type { Product, StockMovement } from '@/types';
import type { ProductFormValues } from '@/schemas';

export async function listProducts(storeId: string): Promise<Product[]> {
  return fetchAll<Product>(() => supabase.from('products').select('*').eq('store_id', storeId).order('name', { ascending: true }).order('id'));
}

const clean = (v: ProductFormValues) => ({
  sku: v.sku.trim(),
  name: v.name.trim(),
  category: v.category?.trim() || null,
  reference_price_cny: v.reference_price_cny,
  reference_rate_vnd_per_cny: v.reference_rate_vnd_per_cny,
  selling_price_vnd: v.selling_price_vnd,
  low_stock_threshold: v.low_stock_threshold,
  is_active: v.is_active,
});

export interface SaveProductArgs {
  storeId: string;
  values: ProductFormValues;
  imageFile?: File | null;
  existing?: Product;
}

export async function saveProduct({ storeId, values, imageFile, existing }: SaveProductArgs): Promise<Product> {
  let newPath: string | null = null;
  if (imageFile) newPath = await uploadImage(PRODUCT_BUCKET, storeId, imageFile);
  try {
    if (!existing) {
      const res = await supabase.from('products').insert({ ...clean(values), store_id: storeId, image_url: newPath }).select().single();
      return unwrap<Product>(res);
    }
    const patch = { ...clean(values), ...(newPath ? { image_url: newPath } : {}) };
    // Khóa lạc quan: chỉ cập nhật nếu version chưa bị thiết bị khác thay đổi
    const res = await supabase.from('products').update(patch).eq('id', existing.id).eq('version', existing.version).select();
    const rows = unwrap<Product[]>(res);
    if (rows.length === 0) throw new Error('VERSION_CONFLICT: sản phẩm đã được cập nhật ở thiết bị khác');
    if (newPath) await removeImage(PRODUCT_BUCKET, existing.image_url);
    return rows[0];
  } catch (e) {
    if (newPath) await removeImage(PRODUCT_BUCKET, newPath);
    throw e;
  }
}

export async function adjustStock(productId: string, delta: number, note: string): Promise<void> {
  const { error } = await supabase.rpc('adjust_stock', { p_product: productId, p_delta: delta, p_note: note });
  if (error) throw error;
}

export async function listMovements(productId: string): Promise<StockMovement[]> {
  const res = await supabase.from('stock_movements').select('id, product_id, movement_type, quantity_delta, stock_after, note, created_at')
    .eq('product_id', productId).order('created_at', { ascending: false }).limit(100);
  return unwrap<StockMovement[]>(res);
}
