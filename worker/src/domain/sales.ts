/**
 * Sales orders: ports of save_sales_order, sync_order_stock, mark_order_shipping, deliver_sales_order,
 * cancel_sales_order, set_order_shipped, return_sales_items, recalc_payment_status and the payment triggers
 * (supabase/migrations 001–012). Business rules, messages and error codes are kept identical.
 */
import type { Env } from '../env';
import { all, first, newId, Tx, type Row } from '../lib/db';
import { forbidden, invalid, notFound, rule, versionConflict } from '../lib/errors';
import { nowIso, vnCodeDay, vnToday } from '../lib/time';
import * as v from '../lib/validate';
import { ProductBook } from './stock';

export interface OrderRow {
  id: string;
  store_id: string;
  order_code: string;
  customer_id: string;
  order_date: string;
  delivery_status: 'pending' | 'shipping' | 'delivered' | 'cancelled';
  payment_status: string;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  version: number;
  rev: number;
}

export interface ItemRow {
  id: string;
  product_id: string;
  product_name_snapshot: string;
  quantity: number;
  returned_quantity: number;
  selling_price_vnd: number;
  unit_cost_vnd_snapshot: number | null;
}

export const DELIVERY_METHODS = ['self', 'ghn', 'ghtk', 'shopee_express', 'other', 'pickup'] as const;
export const PAYMENT_KINDS = ['payment', 'refund', 'forfeit'] as const;
export const PAYMENT_METHODS = ['cash', 'transfer', 'other'] as const;

export async function loadOrder(env: Env, id: string): Promise<OrderRow> {
  const o = await first<OrderRow>(env, 'SELECT * FROM sales_orders WHERE id = ?', id);
  if (!o) throw notFound('Không tìm thấy đơn hàng.');
  return o;
}

/** Guards the order row: the batch aborts if another request changed the order since it was read. */
function guardOrder(tx: Tx, o: OrderRow, set = '', ...params: unknown[]): void {
  tx.add(`UPDATE sales_orders SET ${set}${set ? ', ' : ''}rev = rev + 1 WHERE id = ? AND rev = ?`, ...params, o.id, o.rev).expectChanged();
}

/**
 * recalc_payment_status(): one statement appended at the end of every batch that changes payments,
 * items, the shipping fee or the delivery status of an order.
 */
export function recalcPaymentStatus(tx: Tx, orderId: string): void {
  tx.add(
    `UPDATE sales_orders SET payment_status = s.st, updated_at = ?
       FROM (
         SELECT o.id AS oid,
           CASE WHEN o.delivery_status = 'cancelled' THEN
                  CASE WHEN p.collected - p.refunded - p.forfeit > 0 THEN 'refund_due'
                       WHEN p.collected > 0 THEN 'refunded' ELSE 'unpaid' END
                ELSE
                  CASE WHEN p.collected - p.refunded - p.forfeit <= 0 THEN 'unpaid'
                       WHEN p.collected - p.refunded - p.forfeit < g.goods + o.customer_shipping_fee_vnd THEN 'partial'
                       WHEN p.collected - p.refunded - p.forfeit = g.goods + o.customer_shipping_fee_vnd THEN 'paid'
                       ELSE 'overpaid' END
           END AS st
         FROM sales_orders o,
           (SELECT COALESCE(SUM(CASE WHEN kind = 'payment' THEN amount_vnd END), 0) AS collected,
                   COALESCE(SUM(CASE WHEN kind = 'refund' THEN amount_vnd END), 0) AS refunded,
                   COALESCE(SUM(CASE WHEN kind = 'forfeit' THEN amount_vnd END), 0) AS forfeit
              FROM payments WHERE sales_order_id = ?) p,
           (SELECT COALESCE(SUM((quantity - returned_quantity) * selling_price_vnd), 0) AS goods
              FROM sales_order_items WHERE sales_order_id = ?) g
         WHERE o.id = ?
       ) s
     WHERE sales_orders.id = s.oid AND sales_orders.payment_status <> s.st`,
    nowIso(),
    orderId,
    orderId,
    orderId,
  );
}

/** order_unrestored_qty() for every product of an order: sold out minus returned back, never negative. */
export async function heldByProduct(env: Env, orderId: string): Promise<Map<string, number>> {
  const rows = await all<{ product_id: string; sold: number; returned: number }>(
    env,
    `SELECT product_id,
            COALESCE(-SUM(CASE WHEN movement_type = 'sale' THEN quantity_delta END), 0) AS sold,
            COALESCE(SUM(CASE WHEN movement_type = 'return' THEN quantity_delta END), 0) AS returned
       FROM stock_movements WHERE sales_order_id = ? GROUP BY product_id`,
    orderId,
  );
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.product_id, Math.max(r.sold - r.returned, 0));
  return m;
}

/**
 * sync_order_stock(p_order, p_strict): makes the stock held by an order equal to the quantities on its lines.
 * strict = true refuses to oversell (unless the store allows it); the stock never goes below zero.
 */
export function syncOrderStock(
  book: ProductBook,
  held: Map<string, number>,
  lines: { product_id: string; quantity: number }[],
  order: { id: string; order_code: string },
  strict: boolean,
  allowOversell: boolean,
): void {
  const needed = new Map<string, number>();
  for (const l of lines) needed.set(l.product_id, (needed.get(l.product_id) ?? 0) + l.quantity);
  const pids = [...new Set([...needed.keys(), ...held.keys()])].sort();
  for (const pid of pids) {
    const p = book.get(pid);
    const diff = (needed.get(pid) ?? 0) - (held.get(pid) ?? 0);
    if (diff > 0) {
      if (strict && p.stock_quantity < diff && !allowOversell) {
        throw rule(`Không đủ tồn kho cho "${p.name}" (còn ${p.stock_quantity}, cần thêm ${diff}).`);
      }
      const take = Math.min(diff, p.stock_quantity);
      if (take > 0) {
        book.move({ productId: pid, type: 'sale', delta: -take, unitCost: p.avg_cost_vnd, salesOrderId: order.id, note: `Giữ hàng đơn ${order.order_code}` });
        held.set(pid, (held.get(pid) ?? 0) + take);
      }
    } else if (diff < 0) {
      book.move({ productId: pid, type: 'return', delta: -diff, unitCost: p.avg_cost_vnd, salesOrderId: order.id, note: `Hoàn giữ hàng (sửa đơn ${order.order_code})` });
      held.set(pid, (held.get(pid) ?? 0) + diff);
    }
  }
}

/** next_code(): PREFIX-YYMMDD-NNN per store and day (Vietnam time). */
export async function nextCode(env: Env, storeId: string, prefix: 'DH' | 'NH'): Promise<string> {
  const base = `${prefix}-${vnCodeDay()}-`;
  const [table, column] = prefix === 'DH' ? ['sales_orders', 'order_code'] : ['import_orders', 'import_code'];
  // Highest existing number + 1 (the original used count + 1, which repeats a code after an import was deleted).
  const row = await first<{ n: number | null }>(
    env,
    `SELECT MAX(CAST(substr(${column}, ?) AS INTEGER)) AS n FROM ${table}
      WHERE store_id = ? AND ${column} LIKE ? AND substr(${column}, ?) GLOB '[0-9]*'`,
    base.length + 1,
    storeId,
    `${base}%`,
    base.length + 1,
  );
  return base + String((row?.n ?? 0) + 1).padStart(3, '0');
}

async function allowOversell(env: Env, storeId: string): Promise<boolean> {
  const s = await first<{ allow_oversell: number }>(env, 'SELECT allow_oversell FROM stores WHERE id = ?', storeId);
  return s?.allow_oversell === 1;
}

async function orderItems(env: Env, orderId: string): Promise<ItemRow[]> {
  return all<ItemRow>(env, 'SELECT * FROM sales_order_items WHERE sales_order_id = ? ORDER BY position, rowid', orderId);
}

export interface SaveOrderResult {
  id: string;
  autoCode: boolean;
}

/** save_sales_order(p_payload). Returns the order id. */
export async function saveSalesOrder(env: Env, actor: string, storeId: string, p: Row): Promise<SaveOrderResult> {
  const items = v.array(p.items, 'items');
  if (items.length === 0) throw invalid('Đơn hàng phải có ít nhất một sản phẩm.');
  const lines = items.map((raw, i) => {
    const it = v.obj(raw);
    return {
      product_id: v.uuid(it.product_id, `Sản phẩm dòng ${i + 1}`),
      quantity: v.int(it.quantity, `Số lượng dòng ${i + 1}`, { min: 1, max: 1_000_000 }),
      selling_price_vnd: v.int(it.selling_price_vnd, `Giá bán dòng ${i + 1}`, { min: 0 }),
    };
  });
  const id = v.optUuid(p.id, 'id');
  const method = v.oneOf(p.delivery_method, DELIVERY_METHODS, 'Hình thức giao hàng');
  const fee = v.optInt(p.customer_shipping_fee_vnd, 'Phí ship khách trả', { min: 0 }) ?? 0;
  const deposit = v.optInt(p.deposit_amount_vnd, 'Tiền cọc', { min: 0 }) ?? 0;
  const actualCost = v.optInt(p.actual_shipping_cost_vnd, 'Phí ship thực tế', { min: 0 });
  const orderDate = v.optYmd(p.order_date, 'Ngày đặt');
  const carrier = v.optText(p.carrier_name, 200);
  const tracking = v.optText(p.tracking_number, 200);
  const notes = v.optText(p.notes);
  const depositMethod = p.deposit_method ? v.oneOf(p.deposit_method, PAYMENT_METHODS, 'Hình thức nhận cọc') : 'cash';
  const now = nowIso();
  const tx = new Tx(env.DB, actor, storeId);

  // Customer: existing one of this store, or a new one from the typed name.
  let customerId = v.optUuid(p.customer_id, 'Khách hàng');
  if (customerId === null) {
    const name = v.optText(p.customer_name, 200);
    if (!name) throw invalid('Cần chọn khách hàng hoặc nhập tên khách mới.');
    customerId = newId();
    tx.add(
      'INSERT INTO customers (id, store_id, name, phone, address, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      customerId,
      storeId,
      name,
      v.optText(p.customer_phone, 50),
      v.optText(p.customer_address, 500),
      now,
      now,
    );
  } else if (!(await first(env, 'SELECT 1 AS x FROM customers WHERE id = ? AND store_id = ?', customerId, storeId))) {
    throw forbidden('Khách hàng không thuộc cửa hàng này.');
  }

  let order: { id: string; order_code: string };
  let held = new Map<string, number>();
  let autoCode = false;
  if (id === null) {
    const given = v.optText(p.order_code, 60);
    autoCode = given === null;
    order = { id: newId(), order_code: given ?? (await nextCode(env, storeId, 'DH')) };
    const date = orderDate ?? vnToday();
    tx.add(
      `INSERT INTO sales_orders (id, store_id, order_code, customer_id, order_date, delivery_method, carrier_name, tracking_number,
         customer_shipping_fee_vnd, actual_shipping_cost_vnd, deposit_amount_vnd, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      order.id, storeId, order.order_code, customerId, date, method, carrier, tracking, fee, actualCost, deposit, notes, now, now,
    );
    if (deposit > 0) {
      tx.add(
        `INSERT INTO payments (id, store_id, sales_order_id, kind, is_deposit, amount_vnd, payment_method, payment_date, note, created_by, created_at)
         VALUES (?, ?, ?, 'payment', 1, ?, ?, ?, 'Tiền cọc', ?, ?)`,
        newId(), storeId, order.id, deposit, depositMethod, date, actor, now,
      );
    }
  } else {
    const o = await first<OrderRow>(env, 'SELECT * FROM sales_orders WHERE id = ? AND store_id = ?', id, storeId);
    if (!o) throw notFound('Không tìm thấy đơn hàng.');
    if (o.delivery_status !== 'pending') throw rule('Chỉ sửa được đơn chưa giao.');
    const expected = v.optInt(p.expected_version, 'expected_version');
    if (expected !== null && o.version !== expected) throw versionConflict('đơn hàng');
    order = o;
    held = await heldByProduct(env, o.id);
    guardOrder(
      tx, o,
      `customer_id = ?, order_date = ?, delivery_method = ?, carrier_name = ?, tracking_number = ?,
       customer_shipping_fee_vnd = ?, actual_shipping_cost_vnd = ?, notes = ?, version = ?, updated_at = ?`,
      customerId, orderDate ?? o.order_date, method, carrier, tracking, fee, actualCost, notes, o.version + 1, now,
    );
    tx.add('DELETE FROM sales_order_items WHERE sales_order_id = ?', o.id);
  }

  const book = await ProductBook.load(env, storeId, [...lines.map((l) => l.product_id), ...held.keys()]);
  lines.forEach((l, i) => {
    if (!book.has(l.product_id)) throw forbidden('Sản phẩm không tồn tại trong cửa hàng.');
    const prod = book.get(l.product_id);
    tx.add(
      `INSERT INTO sales_order_items (id, store_id, sales_order_id, product_id, product_name_snapshot, sku_snapshot, quantity, selling_price_vnd, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId(), storeId, order.id, prod.id, prod.name, prod.sku, l.quantity, l.selling_price_vnd, i, now,
    );
  });
  syncOrderStock(book, held, lines, order, true, await allowOversell(env, storeId));
  // Item snapshots copy name/sku: guard those products too so a concurrent rename/stock change re-runs the save.
  book.flush(tx, storeId, lines.map((l) => l.product_id));
  recalcPaymentStatus(tx, order.id);
  await tx.commit();
  return { id: order.id, autoCode };
}

export async function markShipping(env: Env, actor: string, o: OrderRow): Promise<void> {
  if (o.delivery_status !== 'pending') throw rule('Chỉ chuyển sang "Đang giao" từ trạng thái "Chưa giao".');
  const tx = new Tx(env.DB, actor, o.store_id);
  const now = nowIso();
  guardOrder(tx, o, "delivery_status = 'shipping', shipped_at = COALESCE(shipped_at, ?), updated_at = ?", now, now);
  await tx.commit();
}

export async function deliverOrder(env: Env, actor: string, o: OrderRow): Promise<void> {
  if (o.delivery_status !== 'pending' && o.delivery_status !== 'shipping') {
    throw rule(`Đơn đã ở trạng thái "${o.delivery_status}": không thể giao thêm lần nữa.`);
  }
  const items = await orderItems(env, o.id);
  const held = await heldByProduct(env, o.id);
  const book = await ProductBook.load(env, o.store_id, [...items.map((i) => i.product_id), ...held.keys()]);
  const tx = new Tx(env.DB, actor, o.store_id);
  syncOrderStock(book, held, items, o, false, await allowOversell(env, o.store_id));
  // Snapshot the cost of goods at delivery (average cost after the stock sync).
  for (const pid of new Set(items.map((i) => i.product_id))) {
    tx.add('UPDATE sales_order_items SET unit_cost_vnd_snapshot = ? WHERE sales_order_id = ? AND product_id = ?', book.get(pid).avg_cost_vnd, o.id, pid);
  }
  const now = nowIso();
  guardOrder(tx, o, "delivery_status = 'delivered', delivered_at = ?, shipped_at = COALESCE(shipped_at, ?), updated_at = ?", now, now, now);
  book.flush(tx, o.store_id, items.map((i) => i.product_id));
  recalcPaymentStatus(tx, o.id);
  await tx.commit();
}

export async function cancelOrder(
  env: Env,
  actor: string,
  o: OrderRow,
  reason: string | null,
  shipped: boolean | null,
  depositAction: 'keep' | 'refund' | null,
): Promise<void> {
  if (o.delivery_status === 'cancelled') throw rule('Đơn đã được hủy trước đó.');
  const items = await orderItems(env, o.id);
  const held = await heldByProduct(env, o.id);
  const book = await ProductBook.load(env, o.store_id, items.map((i) => i.product_id));
  const tx = new Tx(env.DB, actor, o.store_id);

  const groups = new Map<string, { qty: number; cost: number | null }>();
  for (const it of items) {
    const g = groups.get(it.product_id) ?? { qty: 0, cost: null };
    g.qty += it.quantity - it.returned_quantity;
    if (it.unit_cost_vnd_snapshot !== null) g.cost = g.cost === null ? it.unit_cost_vnd_snapshot : Math.max(g.cost, it.unit_cost_vnd_snapshot);
    groups.set(it.product_id, g);
  }
  for (const pid of [...groups.keys()].sort()) {
    const g = groups.get(pid)!;
    const restore = Math.min(g.qty, held.get(pid) ?? 0);
    if (restore > 0) {
      const p = book.get(pid);
      book.move({ productId: pid, type: 'return', delta: restore, unitCost: g.cost ?? p.avg_cost_vnd, salesOrderId: o.id, note: `Hoàn hàng do hủy đơn ${o.order_code}` });
    }
  }

  const isShipped = o.shipped_at !== null || o.delivery_status === 'shipping' || o.delivery_status === 'delivered' || shipped === true;
  const now = nowIso();
  guardOrder(
    tx, o,
    "delivery_status = 'cancelled', cancelled_at = ?, cancel_reason = ?, shipped_at = CASE WHEN ? THEN COALESCE(shipped_at, ?) ELSE NULL END, updated_at = ?",
    now, reason, isShipped ? 1 : 0, now, now,
  );

  if (depositAction !== null) {
    const pay = await first<{ held: number }>(
      env,
      `SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount_vnd ELSE -amount_vnd END), 0) AS held FROM payments WHERE sales_order_id = ?`,
      o.id,
    );
    const amount = pay?.held ?? 0;
    if (amount > 0) {
      tx.add(
        `INSERT INTO payments (id, store_id, sales_order_id, kind, is_deposit, amount_vnd, payment_method, payment_date, note, created_by, created_at)
         VALUES (?, ?, ?, ?, 0, ?, 'other', ?, ?, ?, ?)`,
        newId(), o.store_id, o.id, depositAction === 'keep' ? 'forfeit' : 'refund', amount, vnToday(),
        depositAction === 'keep' ? 'Hủy đơn: khách mất cọc' : 'Hủy đơn: hoàn tiền cho khách', actor, now,
      );
    }
  }
  book.flush(tx, o.store_id);
  recalcPaymentStatus(tx, o.id);
  await tx.commit();
}

export async function setShipped(env: Env, actor: string, o: OrderRow, shipped: boolean): Promise<void> {
  if (o.delivery_status !== 'cancelled') throw rule('Chỉ chỉnh "đã gửi hàng" cho đơn đã hủy.');
  if (o.delivered_at !== null && !shipped) throw rule('Đơn từng giao thành công nên luôn được coi là đã gửi hàng.');
  const tx = new Tx(env.DB, actor, o.store_id);
  const now = nowIso();
  guardOrder(tx, o, 'shipped_at = CASE WHEN ? THEN COALESCE(shipped_at, ?) ELSE NULL END, updated_at = ?', shipped ? 1 : 0, now, now);
  await tx.commit();
}

export async function returnItems(env: Env, actor: string, o: OrderRow, rawItems: unknown, note: string | null): Promise<void> {
  if (o.delivery_status !== 'delivered') throw rule('Chỉ trả hàng một phần cho đơn đã giao thành công.');
  const list = Array.isArray(rawItems) ? rawItems : null;
  if (!list || list.length === 0) throw invalid('Chưa chọn sản phẩm trả lại.');
  const items = new Map((await orderItems(env, o.id)).map((i) => [i.id, { ...i }]));
  const held = await heldByProduct(env, o.id);
  const book = await ProductBook.load(env, o.store_id, [...items.values()].map((i) => i.product_id));
  const tx = new Tx(env.DB, actor, o.store_id);
  const base = note ?? 'Khách trả hàng';
  for (const raw of list) {
    const it = v.obj(raw);
    const q = typeof it.quantity === 'number' && Number.isSafeInteger(it.quantity) ? it.quantity : null;
    if (q === null || q <= 0) throw invalid('Số lượng trả phải lớn hơn 0.');
    const itemId = typeof it.item_id === 'string' ? it.item_id.toLowerCase() : '';
    const r = items.get(itemId);
    if (!r) throw forbidden('Dòng hàng không thuộc đơn này.');
    if (r.returned_quantity + q > r.quantity) throw rule(`Số lượng trả vượt số đã mua (${r.product_name_snapshot}).`);
    r.returned_quantity += q;
    tx.add('UPDATE sales_order_items SET returned_quantity = ? WHERE id = ?', r.returned_quantity, r.id);
    const restore = Math.min(q, held.get(r.product_id) ?? 0);
    if (restore > 0) {
      book.move({ productId: r.product_id, type: 'return', delta: restore, unitCost: r.unit_cost_vnd_snapshot, salesOrderId: o.id, note: `${base} – đơn ${o.order_code}` });
      held.set(r.product_id, (held.get(r.product_id) ?? 0) - restore);
    }
  }
  guardOrder(tx, o);
  book.flush(tx, o.store_id);
  recalcPaymentStatus(tx, o.id);
  await tx.commit();
}

/** Direct payment insert (payments_insert policy + payment triggers). */
export async function addPayment(env: Env, actor: string, o: OrderRow, p: Row): Promise<void> {
  const kind = v.oneOf(p.kind ?? 'payment', PAYMENT_KINDS, 'Loại thanh toán');
  const amount = v.int(p.amount_vnd, 'Số tiền', { min: 1 });
  const method = v.oneOf(p.payment_method ?? 'cash', PAYMENT_METHODS, 'Hình thức thanh toán');
  const date = v.optYmd(p.payment_date, 'Ngày thanh toán') ?? vnToday();
  const tx = new Tx(env.DB, actor, o.store_id);
  // Validation triggers (guard_payment_*) run inside the batch, so concurrent refunds cannot exceed the paid amount.
  tx.add(
    `INSERT INTO payments (id, store_id, sales_order_id, kind, is_deposit, amount_vnd, payment_method, payment_date, note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(), o.store_id, o.id, kind, p.is_deposit === true ? 1 : 0, amount, method, date, v.optText(p.note, 500), actor, nowIso(),
  );
  recalcPaymentStatus(tx, o.id);
  await tx.commit();
}

/** Shipping info / notes edit with optimistic version (allowed on every status, like the original guard). */
export async function updateShippingInfo(env: Env, actor: string, o: OrderRow, p: Row): Promise<void> {
  const expected = v.int(p.expected_version, 'expected_version');
  if (o.version !== expected) throw versionConflict('đơn hàng');
  const tx = new Tx(env.DB, actor, o.store_id);
  guardOrder(
    tx, o,
    'carrier_name = ?, tracking_number = ?, actual_shipping_cost_vnd = ?, notes = ?, version = version + 1, updated_at = ?',
    v.optText(p.carrier_name, 200), v.optText(p.tracking_number, 200), v.optInt(p.actual_shipping_cost_vnd, 'Phí ship thực tế', { min: 0 }),
    v.optText(p.notes), nowIso(),
  );
  await tx.commit();
}
