import { supabase, unwrap } from '@/lib/supabase';
import type { Product, ProductCategory } from '@/types';

/** Lỗi do chưa chạy migration 002 (bảng product_categories chưa tồn tại trong Supabase). */
export function isMissingCategoryTable(e: unknown): boolean {
  const x = e as { code?: string; message?: string } | null;
  const msg = (x?.message ?? '').toLowerCase();
  return x?.code === 'PGRST205' || x?.code === '42P01' || msg.includes('could not find the table') || msg.includes('product_categories');
}

export const MIGRATION_HINT = 'Chưa có bảng loại sản phẩm trong Supabase. Hãy chạy file supabase/migrations/002_product_categories.sql trong SQL Editor (chạy một lần), rồi tải lại trang.';

export async function listCategories(storeId: string): Promise<ProductCategory[]> {
  const res = await supabase.from('product_categories').select('id, store_id, name').eq('store_id', storeId);
  // Chưa chạy migration 002: không làm vỡ trang, danh sách loại lấy tạm từ các sản phẩm hiện có
  if (res.error && isMissingCategoryTable(res.error)) return [];
  const rows = unwrap<ProductCategory[]>(res);
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

export async function addCategory(storeId: string, name: string): Promise<ProductCategory> {
  const res = await supabase.from('product_categories').insert({ store_id: storeId, name: name.trim() }).select('id, store_id, name').single();
  if (res.error && isMissingCategoryTable(res.error)) throw new Error(MIGRATION_HINT);
  return unwrap<ProductCategory>(res);
}

/** Đổi tên loại và cập nhật luôn các sản phẩm đang dùng loại đó (RPC, chỉ owner). */
export async function renameCategory(id: string, name: string): Promise<void> {
  const { error } = await supabase.rpc('rename_product_category', { p_id: id, p_name: name.trim() });
  if (error) throw error;
}

/** Xóa loại; sản phẩm đang dùng chuyển về "chưa phân loại". Trả về số sản phẩm bị ảnh hưởng. */
export async function deleteCategory(id: string): Promise<number> {
  const { data, error } = await supabase.rpc('delete_product_category', { p_id: id });
  if (error) throw error;
  return Number(data ?? 0);
}

const norm = (s: string) => s.trim().toLowerCase();

/** Loại gợi ý khi cửa hàng chưa có loại nào (để ô chọn không bị trống). */
export const DEFAULT_CATEGORY_NAMES = ['Xe ô tô', 'Xe máy', 'Hoa'];

/** Danh sách tên loại để chọn: bảng loại + các loại cũ còn nằm trong sản phẩm (nhập Excel / gõ tay trước đây). */
export function categoryNames(categories: ProductCategory[], products: Pick<Product, 'category'>[] = []): string[] {
  const seen = new Map<string, string>();
  for (const c of categories) seen.set(norm(c.name), c.name.trim());
  for (const p of products) {
    const n = p.category?.trim();
    if (n && !seen.has(norm(n))) seen.set(norm(n), n);
  }
  if (seen.size === 0) for (const n of DEFAULT_CATEGORY_NAMES) seen.set(norm(n), n);
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'vi'));
}

export function countByCategory(products: Pick<Product, 'category'>[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of products) {
    const k = p.category ? norm(p.category) : '';
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}
