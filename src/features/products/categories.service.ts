import { del, get, patch, post } from '@/lib/api';
import type { Product, ProductCategory } from '@/types';

export async function listCategories(storeId: string): Promise<ProductCategory[]> {
  const rows = await get<ProductCategory[]>(`/stores/${storeId}/categories`);
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

export async function addCategory(storeId: string, name: string): Promise<ProductCategory> {
  return post<ProductCategory>(`/stores/${storeId}/categories`, { name: name.trim() });
}

/** Đổi tên loại và cập nhật luôn các sản phẩm đang dùng loại đó (chỉ owner). */
export async function renameCategory(id: string, name: string): Promise<void> {
  await patch(`/categories/${id}`, { name: name.trim() });
}

/** Xóa loại; sản phẩm đang dùng chuyển về "chưa phân loại". Trả về số sản phẩm bị ảnh hưởng. */
export async function deleteCategory(id: string): Promise<number> {
  const res = await del<{ affected: number }>(`/categories/${id}`);
  return Number(res?.affected ?? 0);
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
