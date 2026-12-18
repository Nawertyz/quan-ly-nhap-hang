/**
 * Import (purchase) orders: ports of save_import_order, receive_import_order, set_import_status,
 * update_import_fees, recost_import_order, cancel_import_order and delete_import_order.
 *
 * Cost formulas (exact, see lib/decimal.ts):
 *   unit cost  = round( price_cny × rate + domestic_cny × rate / total_qty + weight_kg × per_kg_vnd )
 *   new avg    = round( (stock × avg + qty × unit cost) / (stock + qty) )
 */
import type { Env } from '../env';
import { all, first, newId, Tx, type Row } from '../lib/db';
import { forbidden, invalid, notFound, rule, versionConflict } from '../lib/errors';
import { parseDecimal, roundHalfAway, toNumber, toScaled, type Rational } from '../lib/decimal';
import { nowIso, vnToday } from '../lib/time';
import * as v from '../lib/validate';
import { nextCode } from './sales';
import { ProductBook } from './stock';

export interface ImportRow {
  id: string;
  store_id: string;
  import_code: string;
  status: 'ordered' | 'shipping' | 'received' | 'cancelled';
  exchange_rate_x10000: number;
  domestic_shipping_cny_x100: number;
  consignment_per_kg_vnd: number | null;
  version: number;
  rev: number;
  [k: string]: unknown;
}

export interface ImportItemRow {
  id: string;
  product_id: string;
  product_name_snapshot: string;
  quantity: number;
  unit_price_cny_x100: number;
  unit_cost_vnd: number | null;
  weight_g: number;
  created_at: string;
}

export async function loadImport(env: Env, id: string): Promise<ImportRow> {
  const o = await first<ImportRow>(env, 'SELECT * FROM import_orders WHERE id = ?', id);
  if (!o) throw notFound('Không tìm thấy đơn nhập.');
  return o;
}

async function importItems(env: Env, id: string): Promise<ImportItemRow[]> {
  // "order by product_id, id" in the original loops.
  return all<ImportItemRow>(env, 'SELECT * FROM import_order_items WHERE import_order_id = ? ORDER BY product_id, id', id);
}

function guardImport(tx: Tx, o: ImportRow, set = '', ...params: unknown[]): void {
  tx.add(`UPDATE import_orders SET ${set}${set ? ', ' : ''}rev = rev + 1 WHERE id = ? AND rev = ?`, ...params, o.id, o.rev).expectChanged();
}

/**
 * Unit cost of one import line as an exact rational, before rounding.
 * price (×100), rate (×10000), domestic (×100) are scaled integers; weight is an exact rational in kg.
 */
export function unitCostRational(priceX100: number, rateX10000: number, domesticX100: number, totalQty: number, weightKg: Rational, perKg: number): bigint {
  const P = BigInt(priceX100);
  const R = BigInt(rateX10000);
  const D = BigInt(domesticX100);
  const Q = BigInt(totalQty);
  const K = BigInt(perKg);
  // P·R/10^6 + (Q>0 ? D·R/(10^6·Q) : 0) + w·K, over the common denominator 10^6 · Q · w.d
  const q = Q > 0n ? Q : 1n;
  const den = 1_000_000n * q * weightKg.d;
  const num = P * R * q * weightKg.d + (Q > 0n ? D * R * weightKg.d : 0n) + weightKg.n * K * 1_000_000n * q;
  return roundHalfAway(num, den);
}

const gramsToKg = (g: number): Rational => ({ n: BigInt(g), d: 1000n });

/** save_import_order(p_payload). */
export async function saveImportOrder(env: Env, actor: string, storeId: string, p: Row): Promise<string> {
  const items = v.array(p.items, 'items');
  if (items.length === 0) throw invalid('Đơn nhập phải có ít nhất một sản phẩm.');
  const supplierId = v.optUuid(p.supplier_id, 'Nhà cung cấp');
  if (supplierId && !(await first(env, 'SELECT 1 AS x FROM suppliers WHERE id = ? AND store_id = ?', supplierId, storeId))) {
    throw forbidden('Nhà cung cấp không thuộc cửa hàng này.');
  }
  if (p.exchange_rate_vnd_per_cny === null || p.exchange_rate_vnd_per_cny === undefined || p.exchange_rate_vnd_per_cny === '') {
    throw invalid('Tỷ giá là bắt buộc.');
  }
  const rate = toScaled(p.exchange_rate_vnd_per_cny, 4, 'Tỷ giá', 8);
  if (rate <= 0) throw invalid('Tỷ giá phải lớn hơn 0.');
  const domestic = p.domestic_shipping_cny === null || p.domestic_shipping_cny === undefined || p.domestic_shipping_cny === '' ? 0 : toScaled(p.domestic_shipping_cny, 2, 'Ship nội địa', 12);
  if (domestic < 0) throw invalid('Ship nội địa không được âm.');
  const consignment = v.optInt(p.consignment_shipping_vnd, 'Phí ký gửi', { min: 0 });
  const perKg = v.optInt(p.consignment_per_kg_vnd, 'Giá cân/kg', { min: 0 });
  const home = v.optInt(p.warehouse_to_home_shipping_vnd, 'Ship kho về nhà', { min: 0 });
  const totalWeight = p.total_weight_kg === null || p.total_weight_kg === undefined || p.total_weight_kg === '' ? null : toScaled(p.total_weight_kg, 3, 'Tổng cân', 7);
  if (totalWeight !== null && totalWeight < 0) throw invalid('Tổng cân không được âm.');
  const orderedAt = v.optYmd(p.ordered_at, 'Ngày đặt');
  const supplierName = v.optText(p.supplier_name, 200);
  const notes = v.optText(p.notes);
  const lines = items.map((raw, i) => {
    const it = v.obj(raw);
    const price = toScaled(it.unit_price_cny, 2, `Giá CNY dòng ${i + 1}`, 12);
    if (price < 0) throw invalid(`Giá CNY dòng ${i + 1} không được âm.`);
    const weight = it.weight_kg === null || it.weight_kg === undefined || it.weight_kg === '' ? 0 : toScaled(it.weight_kg, 3, `Cân nặng dòng ${i + 1}`, 7);
    if (weight < 0) throw invalid(`Cân nặng dòng ${i + 1} không được âm.`);
    return {
      product_id: v.uuid(it.product_id, `Sản phẩm dòng ${i + 1}`),
      variant: v.optText(it.variant, 200),
      quantity: v.int(it.quantity, `Số lượng dòng ${i + 1}`, { min: 1, max: 1_000_000 }),
      price,
      weight,
    };
  });

  const id = v.optUuid(p.id, 'id');
  const now = nowIso();
  const tx = new Tx(env.DB, actor, storeId);
  let orderId: string;
  if (id === null) {
    orderId = newId();
    const code = v.optText(p.import_code, 60) ?? (await nextCode(env, storeId, 'NH'));
    tx.add(
      `INSERT INTO import_orders (id, store_id, import_code, supplier_id, supplier_name, ordered_at, exchange_rate_x10000,
         domestic_shipping_cny_x100, consignment_shipping_vnd, consignment_per_kg_vnd, warehouse_to_home_shipping_vnd,
         total_weight_g, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      orderId, storeId, code, supplierId, supplierName, orderedAt ?? vnToday(), rate, domestic, consignment, perKg, home, totalWeight, notes, now, now,
    );
  } else {
    const o = await first<ImportRow>(env, 'SELECT * FROM import_orders WHERE id = ? AND store_id = ?', id, storeId);
    if (!o) throw notFound('Không tìm thấy đơn nhập.');
    if (o.status !== 'ordered' && o.status !== 'shipping') {
      throw rule('Chỉ sửa được đơn nhập chưa nhập kho / chưa hủy (có thể cập nhật phí ở trang chi tiết).');
    }
    const expected = v.optInt(p.expected_version, 'expected_version');
    if (expected !== null && o.version !== expected) throw versionConflict('đơn nhập');
    orderId = o.id;
    guardImport(
      tx, o,
      `import_code = ?, supplier_id = ?, supplier_name = ?, ordered_at = ?, exchange_rate_x10000 = ?, domestic_shipping_cny_x100 = ?,
       consignment_shipping_vnd = ?, consignment_per_kg_vnd = ?, warehouse_to_home_shipping_vnd = ?, total_weight_g = ?, notes = ?,
       version = ?, updated_at = ?`,
      v.optText(p.import_code, 60) ?? o.import_code, supplierId, supplierName, orderedAt ?? o.ordered_at, rate, domestic,
      consignment, perKg, home, totalWeight, notes, o.version + 1, now,
    );
    tx.add('DELETE FROM import_order_items WHERE import_order_id = ?', o.id);
  }
  const book = await ProductBook.load(env, storeId, lines.map((l) => l.product_id));
  lines.forEach((l, i) => {
    if (!book.has(l.product_id)) throw forbidden('Sản phẩm không tồn tại trong cửa hàng.');
    const prod = book.get(l.product_id);
    tx.add(
      `INSERT INTO import_order_items (id, store_id, import_order_id, product_id, product_name_snapshot, sku_snapshot, variant,
         quantity, unit_price_cny_x100, weight_g, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId(), storeId, orderId, prod.id, prod.name, prod.sku, l.variant, l.quantity, l.price, l.weight, i, now,
    );
  });
  book.flush(tx, storeId, lines.map((l) => l.product_id));
  await tx.commit();
  return orderId;
}

export async function receiveImport(env: Env, actor: string, o: ImportRow): Promise<void> {
  if (o.status !== 'ordered' && o.status !== 'shipping') throw rule(`Đơn nhập này đã được xử lý (trạng thái: ${o.status}).`);
  const items = await importItems(env, o.id);
  const totalQty = items.reduce((s, r) => s + r.quantity, 0);
  const book = await ProductBook.load(env, o.store_id, items.map((r) => r.product_id));
  const tx = new Tx(env.DB, actor, o.store_id);
  for (const r of items) {
    const unitCost = toNumber(
      unitCostRational(r.unit_price_cny_x100, o.exchange_rate_x10000, o.domestic_shipping_cny_x100, totalQty, gramsToKg(r.weight_g), o.consignment_per_kg_vnd ?? 0),
    );
    const p = book.get(r.product_id);
    const newAvg = toNumber(
      roundHalfAway(BigInt(p.stock_quantity) * BigInt(p.avg_cost_vnd) + BigInt(r.quantity) * BigInt(unitCost), BigInt(p.stock_quantity + r.quantity)),
    );
    book.move({ productId: p.id, type: 'import', delta: r.quantity, unitCost, newAvg, importOrderId: o.id, note: `Nhập kho ${o.import_code}` });
    tx.add('UPDATE import_order_items SET unit_cost_vnd = ? WHERE id = ?', unitCost, r.id);
  }
  const now = nowIso();
  guardImport(tx, o, "status = 'received', received_at = ?, updated_at = ?", now, now);
  book.flush(tx, o.store_id);
  await tx.commit();
}

export async function setImportStatus(env: Env, actor: string, o: ImportRow, status: 'ordered' | 'shipping'): Promise<void> {
  if (o.status !== 'ordered' && o.status !== 'shipping') throw rule('Đơn đã nhập kho hoặc đã hủy, không đổi được trạng thái.');
  const tx = new Tx(env.DB, actor, o.store_id);
  guardImport(tx, o, 'status = ?, version = ?, updated_at = ?', status, o.version + 1, nowIso());
  await tx.commit();
}

export async function cancelImport(env: Env, actor: string, o: ImportRow): Promise<void> {
  if (o.status !== 'ordered' && o.status !== 'shipping') throw rule('Chỉ hủy được đơn nhập chưa nhập kho.');
  const tx = new Tx(env.DB, actor, o.store_id);
  guardImport(tx, o, "status = 'cancelled', updated_at = ?", nowIso());
  await tx.commit();
}

export async function updateImportFees(env: Env, actor: string, o: ImportRow, p: Row): Promise<void> {
  const expected = v.optInt(p.expected_version, 'expected_version');
  if (expected !== null && o.version !== expected) throw versionConflict('đơn nhập');
  const consignment = v.optInt(p.consignment_shipping_vnd, 'Phí ký gửi');
  const home = v.optInt(p.warehouse_to_home_shipping_vnd, 'Ship kho về nhà');
  const weight = p.total_weight_kg === null || p.total_weight_kg === undefined || p.total_weight_kg === '' ? null : toScaled(p.total_weight_kg, 3, 'Tổng cân', 7);
  if ((consignment !== null && consignment < 0) || (home !== null && home < 0) || (weight !== null && weight < 0)) {
    throw invalid('Phí / cân nặng không được âm.');
  }
  const tx = new Tx(env.DB, actor, o.store_id);
  guardImport(
    tx, o,
    'consignment_shipping_vnd = ?, warehouse_to_home_shipping_vnd = ?, total_weight_g = ?, version = ?, updated_at = ?',
    consignment, home, weight, o.version + 1, nowIso(),
  );
  await tx.commit();
}

export async function recostImport(env: Env, actor: string, o: ImportRow, p: Row): Promise<void> {
  const expected = v.optInt(p.expected_version, 'expected_version');
  if (expected !== null && o.version !== expected) throw versionConflict('đơn nhập');
  if (o.status !== 'received') throw rule('Chỉ tính lại giá vốn cho đơn đã nhập kho.');
  if (p.consignment_per_kg_vnd === null || p.consignment_per_kg_vnd === undefined) throw invalid('Giá cân/kg không hợp lệ.');
  const perKg = v.int(p.consignment_per_kg_vnd, 'Giá cân/kg');
  if (perKg < 0) throw invalid('Giá cân/kg không hợp lệ.');
  if (!Array.isArray(p.weights)) throw invalid('Thiếu cân nặng sản phẩm.');
  const weights = new Map<string, Rational>();
  for (const raw of p.weights) {
    const w = v.obj(raw);
    const itemId = v.uuid(w.item_id, 'Dòng hàng');
    const kg = parseDecimal(w.weight_kg, 'Cân nặng');
    const prev = weights.get(itemId);
    // max() of duplicates, like the original SQL
    if (!prev || kg.n * prev.d > prev.n * kg.d) weights.set(itemId, kg);
  }
  const items = await importItems(env, o.id);
  const totalQty = items.reduce((s, r) => s + r.quantity, 0);
  const book = await ProductBook.load(env, o.store_id, items.map((r) => r.product_id));
  const tx = new Tx(env.DB, actor, o.store_id);
  for (const r of items) {
    const w = weights.get(r.id) ?? { n: 0n, d: 1n };
    if (w.n < 0n) throw invalid('Cân nặng không được âm.');
    const unitCost = toNumber(unitCostRational(r.unit_price_cny_x100, o.exchange_rate_x10000, o.domestic_shipping_cny_x100, totalQty, w, perKg));
    const delta = BigInt(unitCost - (r.unit_cost_vnd ?? 0));
    const prod = book.get(r.product_id);
    if (prod.stock_quantity > 0 && delta !== 0n) {
      const share = roundHalfAway(delta * BigInt(Math.min(r.quantity, prod.stock_quantity)), BigInt(prod.stock_quantity));
      book.setAvg(prod.id, Math.max(0, prod.avg_cost_vnd + toNumber(share)));
    }
    const grams = toScaled(ratToString(w), 3, 'Cân nặng', 7);
    tx.add('UPDATE import_order_items SET unit_cost_vnd = ?, weight_g = ? WHERE id = ?', unitCost, grams, r.id);
  }
  guardImport(tx, o, 'consignment_per_kg_vnd = ?, version = ?, updated_at = ?', perKg, o.version + 1, nowIso());
  book.flush(tx, o.store_id, items.map((r) => r.product_id));
  await tx.commit();
}

/** Exact decimal string of a rational whose denominator is a power of ten. */
function ratToString(r: Rational): string {
  const scale = r.d.toString().length - 1;
  const neg = r.n < 0n;
  const digits = (neg ? -r.n : r.n).toString().padStart(scale + 1, '0');
  const s = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return neg ? `-${s}` : s;
}

export async function deleteImport(env: Env, actor: string, o: ImportRow): Promise<void> {
  const store = await first<{ allow_delete_imports: number }>(env, 'SELECT allow_delete_imports FROM stores WHERE id = ?', o.store_id);
  if (store?.allow_delete_imports !== 1) {
    throw rule('Chức năng xóa đơn nhập đang tắt. Chủ cửa hàng bật lại trong Cài đặt > Cửa hàng.');
  }
  const items = await importItems(env, o.id);
  const snapshot = await all<Row>(env, 'SELECT * FROM import_order_items WHERE import_order_id = ? ORDER BY created_at, id', o.id);
  const book = await ProductBook.load(env, o.store_id, items.map((r) => r.product_id));
  const tx = new Tx(env.DB, actor, o.store_id);
  if (o.status === 'received') {
    for (const r of items) {
      const p = book.get(r.product_id);
      if (p.stock_quantity < r.quantity) {
        throw rule(
          `Không xóa được đơn ${o.import_code}: "${r.product_name_snapshot}" chỉ còn ${p.stock_quantity} trong kho nhưng đơn này đã nhập ${r.quantity} (hàng đã bán hoặc đã điều chỉnh giảm).`,
        );
      }
      const newStock = p.stock_quantity - r.quantity;
      const newAvg =
        newStock === 0
          ? p.avg_cost_vnd
          : Math.max(
              0,
              toNumber(
                roundHalfAway(
                  BigInt(p.stock_quantity) * BigInt(p.avg_cost_vnd) - BigInt(r.quantity) * BigInt(r.unit_cost_vnd ?? p.avg_cost_vnd),
                  BigInt(newStock),
                ),
              ),
            );
      book.move({ productId: p.id, type: 'adjustment', delta: -r.quantity, unitCost: r.unit_cost_vnd, newAvg, note: `Xóa đơn nhập ${o.import_code} (hoàn nhập kho)` });
    }
  }
  const { rev: _rev, ...orderData } = o;
  void _rev;
  tx.add(
    `INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data) VALUES (?, 'import_orders', ?, 'DELETE_ORDER', ?, ?)`,
    o.store_id, o.id, actor, JSON.stringify({ order: orderData, items: snapshot }),
  );
  guardImport(tx, o);
  book.flush(tx, o.store_id);
  tx.add('DELETE FROM import_orders WHERE id = ?', o.id);
  await tx.commit();
}
