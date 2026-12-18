import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { as, login, ok, orderRow, product, seed, stockOf, OWNER_A, OWNER_B, STAFF_A, STORE_A, STORE_B, VIEWER_A } from './helpers';

beforeAll(seed);

async function receive(productId: string, qty: number, priceCny = 20, rate = 3600, extra: Record<string, unknown> = {}) {
  const r = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/imports/save`, {
    exchange_rate_vnd_per_cny: rate,
    domestic_shipping_cny: 0,
    items: [{ product_id: productId, quantity: qty, unit_price_cny: priceCny }],
    ...extra,
  });
  await ok(OWNER_A, 'POST', `/api/imports/${r.id}/receive`);
  return r.id as string;
}

async function customer(name = 'Khách test') {
  return (await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/customers`, { name })).id as string;
}

describe('imports and average cost (supabase/tests/10, 11)', () => {
  it('keeps each import rate, computes landed cost and the weighted average', async () => {
    const p = await product(STORE_A, OWNER_A, 'IMP1');
    const n1 = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/imports/save`, {
      import_code: 'T-N1', exchange_rate_vnd_per_cny: 3600, domestic_shipping_cny: 10, items: [{ product_id: p, quantity: 10, unit_price_cny: 20 }],
    });
    const n2 = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/imports/save`, {
      import_code: 'T-N2', exchange_rate_vnd_per_cny: 3700, domestic_shipping_cny: 0, consignment_shipping_vnd: 50000, items: [{ product_id: p, quantity: 10, unit_price_cny: 20 }],
    });
    const before = await ok(OWNER_A, 'GET', `/api/imports/${n1.id}`);
    expect(before.exchange_rate_vnd_per_cny).toBe(3600);
    expect(before.consignment_shipping_vnd).toBeNull();
    expect(before.import_order_items[0].unit_price_cny).toBe(20);
    await ok(OWNER_A, 'POST', `/api/imports/${n1.id}/receive`);
    expect(await stockOf(p)).toEqual({ stock_quantity: 10, avg_cost_vnd: 75600 });
    await ok(OWNER_A, 'POST', `/api/imports/${n2.id}/receive`);
    expect(await stockOf(p)).toEqual({ stock_quantity: 20, avg_cost_vnd: 74800 });
    const again = await as(OWNER_A, 'POST', `/api/imports/${n1.id}/receive`);
    expect(again.status).toBe(409);
    expect(again.body.message).toBe('Đơn nhập này đã được xử lý (trạng thái: received).');
    const edit = await as(OWNER_A, 'POST', `/api/stores/${STORE_A}/imports/save`, { id: n1.id, exchange_rate_vnd_per_cny: 1, items: [{ product_id: p, quantity: 1, unit_price_cny: 1 }] });
    expect(edit.body.code).toBe('23514');
  });

  it('generates NH-YYMMDD-NNN codes and rejects stale fee updates', async () => {
    const p = await product(STORE_A, OWNER_A, 'IMP2');
    const r = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/imports/save`, { exchange_rate_vnd_per_cny: 3500, domestic_shipping_cny: 5, items: [{ product_id: p, quantity: 2, unit_price_cny: 10, variant: 'Đỏ' }] });
    const imp = await ok(OWNER_A, 'GET', `/api/imports/${r.id}`);
    expect(imp.import_code).toMatch(/^NH-\d{6}-\d{3}$/);
    await ok(OWNER_A, 'POST', `/api/imports/${r.id}/fees`, { consignment_shipping_vnd: 100000, warehouse_to_home_shipping_vnd: null, expected_version: imp.version });
    const stale = await as(OWNER_A, 'POST', `/api/imports/${r.id}/fees`, { consignment_shipping_vnd: 1, warehouse_to_home_shipping_vnd: 1, expected_version: imp.version });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('40001');
  });

  it('deletes a received import only when allowed and stock is still there', async () => {
    const p = await product(STORE_A, OWNER_A, 'IMP3');
    const id = await receive(p, 5);
    const off = await as(OWNER_A, 'DELETE', `/api/imports/${id}`);
    expect(off.body.message).toContain('Chức năng xóa đơn nhập đang tắt');
    await ok(OWNER_A, 'PATCH', `/api/stores/${STORE_A}`, { name: 'A', default_low_stock_threshold: 3, allow_oversell: false, allow_delete_imports: true });
    expect((await as(STAFF_A, 'DELETE', `/api/imports/${id}`)).status).toBe(403);
    await ok(OWNER_A, 'DELETE', `/api/imports/${id}`);
    expect(await stockOf(p)).toEqual({ stock_quantity: 0, avg_cost_vnd: 72000 });
    const audit = await env.DB.prepare("SELECT old_data FROM audit_logs WHERE action = 'DELETE_ORDER' AND record_id = ?").bind(id).first<{ old_data: string }>();
    expect(JSON.parse(audit!.old_data).items).toHaveLength(1);
    await ok(OWNER_A, 'PATCH', `/api/stores/${STORE_A}`, { name: 'A', default_low_stock_threshold: 3, allow_oversell: false, allow_delete_imports: false });
  });
});

describe('sales orders (supabase/tests/10, 11, 12, 16 + migration 011)', () => {
  it('reserves stock on create, tracks payments and delivers once', async () => {
    const p = await product(STORE_A, OWNER_A, 'SALE1');
    await receive(p, 20, 20, 3740);
    const c = await customer();
    const o = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/orders/save`, {
      order_code: 'T-D1', customer_id: c, delivery_method: 'ghn', customer_shipping_fee_vnd: 25000, actual_shipping_cost_vnd: 30000,
      deposit_amount_vnd: 50000, items: [{ product_id: p, quantity: 1, selling_price_vnd: 100000 }],
    });
    expect((await stockOf(p)).stock_quantity).toBe(19); // held on create (migration 011)
    expect((await orderRow(o.id)).payment_status).toBe('partial');
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/payments`, { amount_vnd: 30000 });
    await ok(STAFF_A, 'POST', `/api/orders/${o.id}/payments`, { amount_vnd: 45000 });
    expect((await orderRow(o.id)).payment_status).toBe('paid');
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/payments`, { amount_vnd: 5000 });
    expect((await orderRow(o.id)).payment_status).toBe('overpaid');
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/deliver`);
    expect((await stockOf(p)).stock_quantity).toBe(19);
    const items = await env.DB.prepare('SELECT unit_cost_vnd_snapshot FROM sales_order_items WHERE sales_order_id = ?').bind(o.id).first<{ unit_cost_vnd_snapshot: number }>();
    expect(items!.unit_cost_vnd_snapshot).toBe(74800);
    const twice = await as(OWNER_A, 'POST', `/api/orders/${o.id}/deliver`);
    expect(twice.body.message).toBe('Đơn đã ở trạng thái "delivered": không thể giao thêm lần nữa.');
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/cancel`, { reason: 'trả hàng' });
    expect((await stockOf(p)).stock_quantity).toBe(20);
    expect((await orderRow(o.id)).payment_status).toBe('refund_due');
    const tooMuch = await as(OWNER_A, 'POST', `/api/orders/${o.id}/payments`, { kind: 'refund', amount_vnd: 999999999 });
    expect(tooMuch.body.message).toBe('Số tiền hoàn/giữ lại vượt quá số tiền khách đã thanh toán.');
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/payments`, { kind: 'refund', amount_vnd: 130000 });
    expect((await orderRow(o.id)).payment_status).toBe('refunded');
    const sales = await env.DB.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE sales_order_id = ? AND movement_type = 'sale'").bind(o.id).first<{ n: number }>();
    expect(sales!.n).toBe(1);
  });

  it('creates a customer with the order, edits with version check and refuses overselling', async () => {
    const p = await product(STORE_A, OWNER_A, 'SALE2');
    await receive(p, 5);
    const o = await ok(STAFF_A, 'POST', `/api/stores/${STORE_A}/orders/save`, {
      customer_name: 'Khách mới', customer_phone: '0123', delivery_method: 'self', customer_shipping_fee_vnd: 20000,
      items: [{ product_id: p, quantity: 1, selling_price_vnd: 100000 }],
    });
    const full = await ok(STAFF_A, 'GET', `/api/orders/${o.id}`);
    expect(full.order_code).toMatch(/^DH-\d{6}-\d{3}$/);
    expect(full.customers.name).toBe('Khách mới');
    expect(full.sales_order_items).toHaveLength(1);
    const v = full.version;
    await ok(STAFF_A, 'POST', `/api/stores/${STORE_A}/orders/save`, {
      id: o.id, expected_version: v, customer_id: full.customer_id, delivery_method: 'pickup', items: [{ product_id: p, quantity: 3, selling_price_vnd: 90000 }],
    });
    expect((await stockOf(p)).stock_quantity).toBe(2);
    expect((await orderRow(o.id)).version).toBe(v + 1);
    const stale = await as(STAFF_A, 'POST', `/api/stores/${STORE_A}/orders/save`, {
      id: o.id, expected_version: v, customer_id: full.customer_id, delivery_method: 'pickup', items: [{ product_id: p, quantity: 1, selling_price_vnd: 1 }],
    });
    expect(stale.body.code).toBe('40001');
    const over = await as(STAFF_A, 'POST', `/api/stores/${STORE_A}/orders/save`, {
      customer_id: full.customer_id, delivery_method: 'pickup', items: [{ product_id: p, quantity: 500, selling_price_vnd: 1 }],
    });
    expect(over.body.message).toBe('Không đủ tồn kho cho "SALE2" (còn 2, cần thêm 500).');
    const foreign = await product(STORE_B, OWNER_B, 'B-ONLY');
    const cross = await as(STAFF_A, 'POST', `/api/stores/${STORE_A}/orders/save`, {
      customer_id: full.customer_id, delivery_method: 'pickup', items: [{ product_id: foreign, quantity: 1, selling_price_vnd: 1 }],
    });
    expect(cross.status).toBe(403);
  });

  it('partial returns restore stock and recompute payment status (12)', async () => {
    const p = await product(STORE_A, OWNER_A, 'RET1');
    await receive(p, 10);
    const o = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/orders/save`, { customer_name: 'Trả hàng', delivery_method: 'pickup', items: [{ product_id: p, quantity: 2, selling_price_vnd: 100000 }] });
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/payments`, { amount_vnd: 200000 });
    const early = await as(OWNER_A, 'POST', `/api/orders/${o.id}/returns`, { items: [{ item_id: o.id, quantity: 1 }] });
    expect(early.body.message).toBe('Chỉ trả hàng một phần cho đơn đã giao thành công.');
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/deliver`);
    const item = await env.DB.prepare('SELECT id FROM sales_order_items WHERE sales_order_id = ?').bind(o.id).first<{ id: string }>();
    expect((await as(VIEWER_A, 'POST', `/api/orders/${o.id}/returns`, { items: [{ item_id: item!.id, quantity: 1 }] })).status).toBe(403);
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/returns`, { items: [{ item_id: item!.id, quantity: 1 }], note: 'Lỗi' });
    expect((await stockOf(p)).stock_quantity).toBe(9);
    expect((await orderRow(o.id)).payment_status).toBe('overpaid');
    const tooMany = await as(OWNER_A, 'POST', `/api/orders/${o.id}/returns`, { items: [{ item_id: item!.id, quantity: 5 }] });
    expect(tooMany.body.message).toBe('Số lượng trả vượt số đã mua (RET1).');
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/payments`, { kind: 'refund', amount_vnd: 100000 });
    expect((await orderRow(o.id)).payment_status).toBe('paid');
  });

  it('cancel keeps or refunds the deposit and records the shipped flag (16)', async () => {
    const p = await product(STORE_A, OWNER_A, 'CAN1');
    await receive(p, 4);
    const o = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/orders/save`, { customer_name: 'Hủy', delivery_method: 'ghtk', deposit_amount_vnd: 50000, items: [{ product_id: p, quantity: 2, selling_price_vnd: 80000 }] });
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/cancel`, { reason: 'Khách bùng', shipped: true, deposit_action: 'keep' });
    const row = await orderRow(o.id);
    expect(row.delivery_status).toBe('cancelled');
    expect(row.shipped_at).not.toBeNull();
    expect(row.payment_status).toBe('refunded');
    const forfeit = await env.DB.prepare("SELECT amount_vnd, note FROM payments WHERE sales_order_id = ? AND kind = 'forfeit'").bind(o.id).first();
    expect(forfeit).toEqual({ amount_vnd: 50000, note: 'Hủy đơn: khách mất cọc' });
    expect((await stockOf(p)).stock_quantity).toBe(4);
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/shipped`, { shipped: false });
    expect((await orderRow(o.id)).shipped_at).toBeNull();
    const payAfter = await as(OWNER_A, 'POST', `/api/orders/${o.id}/payments`, { amount_vnd: 1000 });
    expect(payAfter.body.message).toBe('Đơn đã hủy: không ghi nhận thu thêm.');
  });

  it('shipping info on a delivered order uses the version lock', async () => {
    const p = await product(STORE_A, OWNER_A, 'SHIP1');
    await receive(p, 2);
    const o = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/orders/save`, { customer_name: 'Ship', delivery_method: 'ghn', items: [{ product_id: p, quantity: 1, selling_price_vnd: 1000 }] });
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/ship`);
    await ok(OWNER_A, 'POST', `/api/orders/${o.id}/deliver`);
    const v = (await orderRow(o.id)).version;
    await ok(OWNER_A, 'PATCH', `/api/orders/${o.id}/shipping-info`, { carrier_name: 'GHN', tracking_number: 'X1', actual_shipping_cost_vnd: 32000, notes: null, expected_version: v });
    const stale = await as(OWNER_A, 'PATCH', `/api/orders/${o.id}/shipping-info`, { carrier_name: 'x', tracking_number: null, actual_shipping_cost_vnd: null, notes: null, expected_version: v });
    expect(stale.body.code).toBe('40001');
  });
});

describe('concurrency (supabase/tests/20_concurrency.sh)', () => {
  it('parallel orders competing for the last unit: exactly one wins, stock never negative', async () => {
    const p = await product(STORE_A, OWNER_A, 'RACE1');
    await receive(p, 1);
    const c = await customer('Race');
    const cookie = await login(OWNER_A);
    const send = () =>
      exports.default.fetch(
        new Request(`https://naw.test/api/stores/${STORE_A}/orders/save`, {
          method: 'POST',
          headers: { cookie, 'x-naw-client': '1', 'content-type': 'application/json' },
          body: JSON.stringify({ customer_id: c, delivery_method: 'pickup', items: [{ product_id: p, quantity: 1, selling_price_vnd: 1000 }] }),
        }),
      );
    const results = await Promise.all([send(), send(), send(), send(), send()]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await stockOf(p)).stock_quantity).toBe(0);
    const sales = await env.DB.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE product_id = ? AND movement_type = 'sale'").bind(p).first<{ n: number }>();
    expect(sales!.n).toBe(1);
    const codes = await env.DB.prepare('SELECT COUNT(DISTINCT order_code) AS n, COUNT(*) AS t FROM sales_orders WHERE store_id = ?').bind(STORE_A).first<{ n: number; t: number }>();
    expect(codes!.n).toBe(codes!.t);
  });

  it('parallel deliveries of one order deliver it once', async () => {
    const p = await product(STORE_A, OWNER_A, 'RACE2');
    await receive(p, 3);
    const o = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/orders/save`, { customer_name: 'Race 2', delivery_method: 'pickup', items: [{ product_id: p, quantity: 2, selling_price_vnd: 1000 }] });
    const cookie = await login(OWNER_A);
    const send = () => exports.default.fetch(new Request(`https://naw.test/api/orders/${o.id}/deliver`, { method: 'POST', headers: { cookie, 'x-naw-client': '1' } }));
    const results = await Promise.all([send(), send(), send(), send()]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await stockOf(p)).stock_quantity).toBe(1);
  });

  it('parallel auto-numbered orders get distinct codes', async () => {
    const p = await product(STORE_A, OWNER_A, 'RACE3');
    await receive(p, 10);
    const cookie = await login(OWNER_A);
    const send = () =>
      exports.default.fetch(
        new Request(`https://naw.test/api/stores/${STORE_A}/orders/save`, {
          method: 'POST',
          headers: { cookie, 'x-naw-client': '1', 'content-type': 'application/json' },
          body: JSON.stringify({ customer_name: 'Song song', delivery_method: 'pickup', items: [{ product_id: p, quantity: 1, selling_price_vnd: 1000 }] }),
        }),
      );
    const results = await Promise.all([send(), send(), send()]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect((await stockOf(p)).stock_quantity).toBe(7);
  });
});

describe('catalog, categories, customers, reports, change feed', () => {
  it('products: duplicate SKU, version lock, image ownership, bulk all-or-nothing', async () => {
    const p = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/products`, { sku: 'CAT1', name: 'Hoa hồng', reference_price_cny: 12.5, reference_rate_vnd_per_cny: 3650.1234, selling_price_vnd: 150000 });
    expect(p.reference_price_cny).toBe(12.5);
    expect(p.reference_rate_vnd_per_cny).toBe(3650.1234);
    expect(p.is_active).toBe(true);
    expect((await as(OWNER_A, 'POST', `/api/stores/${STORE_A}/products`, { sku: 'CAT1', name: 'dup' })).body.code).toBe('23505');
    const upd = await ok(STAFF_A, 'PATCH', `/api/products/${p.id}`, { ...p, name: 'Hoa hồng đỏ', expected_version: p.version });
    expect(upd.version).toBe(p.version + 1);
    expect((await as(STAFF_A, 'PATCH', `/api/products/${p.id}`, { ...p, expected_version: p.version })).body.code).toBe('40001');
    expect((await as(STAFF_A, 'PATCH', `/api/products/${p.id}`, { ...upd, image_url: `${STORE_B}/x.jpg`, expected_version: upd.version })).status).toBe(403);
    const bulkBad = await as(OWNER_A, 'POST', `/api/stores/${STORE_A}/products/bulk`, { products: [{ sku: 'BULK1', name: 'a' }, { sku: 'CAT1', name: 'dup' }] });
    expect(bulkBad.status).toBe(409);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM products WHERE sku = 'BULK1'").first()).toEqual({ n: 0 });
    await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/products/bulk`, { products: [{ sku: 'BULK1', name: 'a', selling_price_vnd: 1, low_stock_threshold: 2 }, { sku: 'BULK2', name: 'b' }] });
    const moves = await ok(VIEWER_A, 'GET', `/api/products/${p.id}/movements`);
    expect(moves).toEqual([]);
  });

  it('categories: Vietnamese case-insensitive names, rename and delete update products', async () => {
    const cats = await ok(OWNER_A, 'GET', `/api/stores/${STORE_A}/categories`);
    expect(cats.map((c: { name: string }) => c.name).sort()).toEqual(['Hoa', 'Xe máy', 'Xe ô tô']);
    expect((await as(OWNER_A, 'POST', `/api/stores/${STORE_A}/categories`, { name: 'XE Ô TÔ' })).body.code).toBe('23505');
    const car = cats.find((c: { name: string }) => c.name === 'Xe ô tô');
    const p = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/products`, { sku: 'CAR1', name: 'Mô hình', category: 'XE Ô TÔ ' });
    await ok(OWNER_A, 'PATCH', `/api/categories/${car.id}`, { name: 'Ô tô mô hình' });
    expect((await env.DB.prepare('SELECT category FROM products WHERE id = ?').bind(p.id).first<{ category: string }>())!.category).toBe('Ô tô mô hình');
    const del = await ok(OWNER_A, 'DELETE', `/api/categories/${car.id}`);
    expect(del.affected).toBe(1);
    expect((await env.DB.prepare('SELECT category FROM products WHERE id = ?').bind(p.id).first<{ category: string | null }>())!.category).toBeNull();
  });

  it('report data and notifications have the frontend shapes; change counter moves', async () => {
    const before = (await ok(VIEWER_A, 'GET', `/api/stores/${STORE_A}/changes`)).seq;
    await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/expenses`, { category: 'Thuê kho', amount_vnd: 500000, expense_date: '2026-12-05', note: ' ' });
    expect((await ok(VIEWER_A, 'GET', `/api/stores/${STORE_A}/changes`)).seq).toBeGreaterThan(before);
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const rep = await ok(VIEWER_A, 'GET', `/api/stores/${STORE_A}/reports/period?from=2026-12-01&to=${today}`);
    expect(Object.keys(rep).sort()).toEqual(['expenses', 'imports', 'openOrders', 'orders', 'payments', 'pendingOrders', 'products']);
    expect(rep.expenses.some((e: { category: string; note: string | null }) => e.category === 'Thuê kho' && e.note === null)).toBe(true);
    expect(rep.orders.length).toBeGreaterThan(0);
    expect(rep.orders[0]).toHaveProperty('sales_order_items');
    expect(typeof rep.imports[0].exchange_rate_vnd_per_cny).toBe('number');
    const notes = await ok(VIEWER_A, 'GET', `/api/stores/${STORE_A}/notifications`);
    expect(notes).toHaveProperty('lowStock');
    expect(typeof notes.pendingOrders).toBe('number');
    expect((await as(VIEWER_A, 'GET', `/api/stores/${STORE_A}/reports/period?from=bad&to=2026-12-01`)).status).toBe(400);
  });

  it('audit log records the acting user for business changes', async () => {
    const c = await ok(STAFF_A, 'POST', `/api/stores/${STORE_A}/customers`, { name: 'Audit' });
    const row = await env.DB.prepare("SELECT actor, action FROM audit_logs WHERE table_name = 'customers' AND record_id = ?").bind(c.id).first();
    expect(row).toEqual({ actor: STAFF_A, action: 'INSERT' });
    const ctx = await env.DB.prepare('SELECT actor FROM _ctx').first();
    expect(ctx).toEqual({ actor: null });
  });
});

describe('images in D1 (replaces Supabase Storage)', () => {
  const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], 'a.png', { type: 'image/png' });

  async function upload(userId: string, bucket: string, scope: string, file: File) {
    const fd = new FormData();
    fd.set('scope', scope);
    fd.set('file', file);
    return as(userId, 'POST', `/api/files/${bucket}`, fd);
  }

  it('stores product images per store with the original access rules', async () => {
    const up = await upload(STAFF_A, 'product-images', STORE_A, png());
    expect(up.status).toBe(201);
    expect(up.body.path).toMatch(new RegExp(`^${STORE_A}/[0-9a-f-]+\\.png$`));
    expect((await upload(OWNER_B, 'product-images', STORE_A, png())).status).toBe(403);
    expect((await upload(VIEWER_A, 'product-images', STORE_A, png())).status).toBe(403);
    const fake = new File([new TextEncoder().encode('<svg onload=alert(1)>')], 'x.png', { type: 'image/png' });
    expect((await upload(OWNER_A, 'product-images', STORE_A, fake)).body.message).toBe('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.');
    const big = new File([new Uint8Array(1_900_001).fill(0xff)], 'big.jpg', { type: 'image/jpeg' });
    expect((await upload(OWNER_A, 'product-images', STORE_A, big)).status).toBe(400);
    const read = await as(VIEWER_A, 'GET', `/api/files/product-images/${up.body.path}`);
    expect(read.status).toBe(200);
    expect((await as(OWNER_B, 'GET', `/api/files/product-images/${up.body.path}`)).status).toBe(404);
    expect((await as(STAFF_A, 'DELETE', `/api/files/product-images/${up.body.path}`)).status).toBe(403);
    expect((await as(OWNER_A, 'DELETE', `/api/files/product-images/${up.body.path}`)).status).toBe(200);
  });

  it('avatars: only the user writes, teammates read, outsiders do not', async () => {
    const up = await upload(STAFF_A, 'avatars', STAFF_A, png());
    expect((await upload(STAFF_A, 'avatars', OWNER_A, png())).status).toBe(403);
    expect((await as(OWNER_A, 'GET', `/api/files/avatars/${up.body.path}`)).status).toBe(200);
    expect((await as(OWNER_B, 'GET', `/api/files/avatars/${up.body.path}`)).status).toBe(404);
    const prof = await ok(STAFF_A, 'PATCH', '/api/me/profile', { avatar_url: up.body.path });
    expect(prof.avatar_url).toBe(up.body.path);
    expect((await as(STAFF_A, 'PATCH', '/api/me/profile', { avatar_url: `${OWNER_A}/x.png` })).status).toBe(403);
    await ok(STAFF_A, 'PATCH', '/api/me/profile', { avatar_url: null });
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM files WHERE path = ?').bind(up.body.path).first()).toEqual({ n: 0 });
  });
});
