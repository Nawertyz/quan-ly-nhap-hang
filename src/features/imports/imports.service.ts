import { fetchAll, supabase, unwrap, PRODUCT_BUCKET } from '@/lib/supabase';
import { removeImage, uploadImage } from '@/lib/storage';
import type { ImportOrder, Product } from '@/types';
import type { ImportFormValues } from '@/schemas';

export async function listImports(storeId: string): Promise<ImportOrder[]> {
  return fetchAll<ImportOrder>(() => supabase.from('import_orders').select('*, import_order_items(*)').eq('store_id', storeId)
    .order('ordered_at', { ascending: false }).order('created_at', { ascending: false }).order('id'));
}

export async function getImport(id: string): Promise<ImportOrder> {
  const res = await supabase.from('import_orders').select('*, import_order_items(*)').eq('id', id).single();
  return unwrap<ImportOrder>(res);
}

/** Mã SKU tự sinh cho sản phẩm mới gõ tay (người dùng có thể sửa lại ở trang Sản phẩm). */
function autoSku(): string {
  const d = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  return `SP-${d}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

/**
 * Chuyển tên sản phẩm gõ tay thành product_id:
 *  - dòng giữ nguyên tên cũ => giữ sản phẩm cũ;
 *  - tên trùng (không phân biệt hoa thường) với tên hoặc SKU sản phẩm đã có => dùng sản phẩm đó;
 *  - còn lại => tạo sản phẩm mới (giá bán 0, sửa sau), mỗi tên chỉ tạo một lần.
 * Nếu dòng có ảnh (images[idx]): sản phẩm mới được lưu kèm ảnh; sản phẩm cũ chưa có ảnh thì được gắn ảnh này.
 */
export async function resolveProductIds(
  storeId: string, items: ImportFormValues['items'], products: Product[], defaultThreshold: number, images: (File | null | undefined)[] = [],
): Promise<string[]> {
  const key = (s: string) => s.trim().toLowerCase();
  const byName = new Map<string, string>();
  for (const p of products) { byName.set(key(p.sku), p.id); }
  for (const p of products) { byName.set(key(p.name), p.id); } // tên ưu tiên hơn SKU khi trùng
  const imageOf = new Map(products.map((p) => [p.id, p.image_url]));
  const created = new Map<string, string>();
  const withImage = new Set<string>(); // sản phẩm đã có ảnh (hoặc vừa được gắn ảnh) trong lần lưu này
  const ids: string[] = [];

  /** Gắn ảnh cho sản phẩm cũ chưa có ảnh. */
  const attachImage = async (productId: string, file: File | null | undefined) => {
    if (!file || withImage.has(productId) || imageOf.get(productId)) return;
    const path = await uploadImage(PRODUCT_BUCKET, storeId, file);
    const res = await supabase.from('products').update({ image_url: path }).eq('id', productId);
    if (res.error) { await removeImage(PRODUCT_BUCKET, path); throw res.error; }
    withImage.add(productId);
  };

  for (const [idx, it] of items.entries()) {
    const name = it.product_name.trim();
    const file = images[idx];
    if (it.product_id && it.initial_name !== undefined && key(it.initial_name) === key(name)) {
      ids.push(it.product_id); await attachImage(it.product_id, file); continue;
    }
    const k = key(name);
    const hit = byName.get(k) ?? created.get(k);
    if (hit) { ids.push(hit); await attachImage(hit, file); continue; }
    const imagePath = file ? await uploadImage(PRODUCT_BUCKET, storeId, file) : null;
    let id: string | null = null;
    try {
      for (let attempt = 0; attempt < 4 && !id; attempt++) {
        const res = await supabase.from('products').insert({ store_id: storeId, sku: autoSku(), name, selling_price_vnd: 0, low_stock_threshold: defaultThreshold, is_active: true, image_url: imagePath }).select('id').single();
        if (!res.error) id = (res.data as { id: string }).id;
        else if (res.error.code !== '23505') throw res.error; // chỉ thử lại khi trùng SKU
      }
      if (!id) throw new Error('Không tạo được sản phẩm mới, thử lại.');
    } catch (e) {
      await removeImage(PRODUCT_BUCKET, imagePath);
      throw e;
    }
    if (imagePath) withImage.add(id);
    created.set(k, id);
    ids.push(id);
  }
  return ids;
}

export async function saveImport(storeId: string, values: ImportFormValues, existing?: ImportOrder, productIds?: string[]): Promise<string> {
  const payload = {
    store_id: storeId,
    id: existing?.id ?? null,
    expected_version: existing?.version ?? null,
    import_code: values.import_code?.trim() || null,
    supplier_name: values.supplier_name?.trim() || null,
    ordered_at: values.ordered_at,
    exchange_rate_vnd_per_cny: values.exchange_rate_vnd_per_cny,
    domestic_shipping_cny: values.domestic_shipping_cny,
    consignment_shipping_vnd: values.consignment_shipping_vnd,
    consignment_per_kg_vnd: values.consignment_per_kg_vnd,
    warehouse_to_home_shipping_vnd: values.warehouse_to_home_shipping_vnd,
    total_weight_kg: values.total_weight_kg,
    notes: values.notes?.trim() || null,
    items: values.items.map((i, idx) => ({ product_id: productIds?.[idx] ?? i.product_id, variant: i.variant?.trim() || null, quantity: i.quantity, unit_price_cny: i.unit_price_cny, weight_kg: i.weight_kg ?? 0 })),
  };
  const { data, error } = await supabase.rpc('save_import_order', { p_payload: payload });
  if (error) throw error;
  return data as string;
}

export async function receiveImport(id: string): Promise<void> {
  const { error } = await supabase.rpc('receive_import_order', { p_id: id });
  if (error) throw error;
}

export async function setImportStatus(id: string, status: 'ordered' | 'shipping'): Promise<void> {
  const { error } = await supabase.rpc('set_import_status', { p_id: id, p_status: status });
  if (error) throw error;
}

export async function updateImportFees(order: ImportOrder, consignment: number | null, home: number | null, totalWeightKg: number | null = null): Promise<void> {
  const { error } = await supabase.rpc('update_import_fees', { p_id: order.id, p_consignment: consignment, p_home: home, p_expected_version: order.version, p_total_weight: totalWeightKg });
  if (error) throw error;
}

/** Tính lại giá vốn của đơn ĐÃ nhập kho theo cách tính mới (cân nặng mỗi cái + giá cân/kg). */
export async function recostImport(order: ImportOrder, perKgVnd: number, weights: { item_id: string; weight_kg: number }[]): Promise<void> {
  const { error } = await supabase.rpc('recost_import_order', { p_id: order.id, p_per_kg: perKgVnd, p_weights: weights, p_expected_version: order.version });
  if (error) throw error;
}

export async function cancelImport(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_import_order', { p_id: id });
  if (error) throw error;
}

/** Xóa đơn nhập (chỉ owner, và chỉ khi công tắc "Cho phép xóa đơn nhập" đang bật). Đơn đã nhập kho sẽ được hoàn tồn/giá vốn. */
export async function deleteImport(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_import_order', { p_id: id });
  if (error) throw error;
}
