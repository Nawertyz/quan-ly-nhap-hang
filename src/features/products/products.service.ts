import { get, patch, post } from '@/lib/api';
import { PRODUCT_BUCKET, removeImage, uploadImage } from '@/lib/storage';
import type { Product, StockMovement } from '@/types';
import type { ProductFormValues } from '@/schemas';

export async function listProducts(storeId: string): Promise<Product[]> {
  return get<Product[]>(`/stores/${storeId}/products`);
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
    if (!existing) return await post<Product>(`/stores/${storeId}/products`, { ...clean(values), image_url: newPath });
    // Khóa lạc quan: máy chủ chỉ cập nhật nếu version chưa bị thiết bị khác thay đổi.
    // Ảnh cũ được máy chủ xóa khi sản phẩm chuyển sang ảnh mới.
    return await patch<Product>(`/products/${existing.id}`, { ...clean(values), image_url: newPath ?? existing.image_url, expected_version: existing.version });
  } catch (e) {
    if (newPath) await removeImage(PRODUCT_BUCKET, newPath);
    throw e;
  }
}

export interface BulkProduct { sku: string; name: string; category: string | null; selling_price_vnd: number; low_stock_threshold: number }

export async function bulkInsertProducts(storeId: string, products: BulkProduct[]): Promise<void> {
  await post(`/stores/${storeId}/products/bulk`, { products: products.map((p) => ({ ...p, is_active: true })) });
}

export async function adjustStock(productId: string, delta: number, note: string): Promise<void> {
  await post(`/products/${productId}/adjust`, { delta, note });
}

export async function listMovements(productId: string): Promise<StockMovement[]> {
  return get<StockMovement[]>(`/products/${productId}/movements`);
}
