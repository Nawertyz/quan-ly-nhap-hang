#!/usr/bin/env node
/**
 * Dữ liệu mẫu qua API (dùng cho môi trường demo / kiểm thử E2E, KHÔNG chạy trên production thật).
 * Cần sẵn tài khoản chủ cửa hàng (scripts/create-user.mjs). Tạo cửa hàng, nhân viên, sản phẩm, đơn nhập,
 * đơn bán ở nhiều trạng thái, thanh toán và chi phí.
 *   NAW_EMAIL=... NAW_PASSWORD=... node scripts/seed-demo.mjs --api http://127.0.0.1:8787
 */
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const API = String(args.api).replace(/\/$/, '');
let cookie = '';
async function call(method, path, body) {
  const r = await fetch(`${API}/api${path}`, { method, headers: { 'x-naw-client': '1', 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${j ? JSON.stringify(j) : text.slice(0, 300)} (cf-ray ${r.headers.get('cf-ray')})`);
  return j;
}
const today = new Date(Date.now() + 7 * 3600e3);
const day = (offset) => new Date(today.getTime() - offset * 86400e3).toISOString().slice(0, 10);

await call('POST', '/auth/login', { email: process.env.NAW_EMAIL, password: process.env.NAW_PASSWORD });
let m = await call('GET', '/me/membership');
if (!m) { await call('POST', '/stores', { name: 'Naw Store' }); m = await call('GET', '/me/membership'); }
const S = m.store.id;
await call('PATCH', `/stores/${S}`, { name: 'Naw Store', default_low_stock_threshold: 3, allow_oversell: false, allow_delete_imports: false });
await call('POST', `/stores/${S}/members`, { email: process.env.NAW_STAFF_EMAIL ?? 'nhanvien@nawstore.demo', role: 'staff', password: process.env.NAW_STAFF_PASSWORD ?? 'Nhanvien2026', display_name: 'Lan' });

const catalog = [
  ['XO-1801', 'Mô hình Mercedes G63 1:18', 'Xe ô tô', 1250000, 210, 2],
  ['XO-2401', 'Mô hình Porsche 911 GT3 1:24', 'Xe ô tô', 690000, 98, 3],
  ['XO-3201', 'Mô hình Toyota Supra 1:32', 'Xe ô tô', 320000, 42, 3],
  ['XM-1201', 'Mô hình Honda Dream 1:12', 'Xe máy', 450000, 65, 3],
  ['XM-1202', 'Mô hình Vespa Primavera 1:12', 'Xe máy', 520000, 72, 2],
  ['HO-0101', 'Hoa hồng sáp hộp quà', 'Hoa', 180000, 18.5, 5],
  ['HO-0102', 'Bó hoa len tulip 7 bông', 'Hoa', 260000, 26, 5],
];
const products = {};
for (const [sku, name, category, price, cny, thr] of catalog) {
  const p = await call('POST', `/stores/${S}/products`, { sku, name, category, selling_price_vnd: price, reference_price_cny: cny, reference_rate_vnd_per_cny: 3650, low_stock_threshold: thr, is_active: true });
  products[sku] = { id: p.id, price, cny };
}
const imp = async (code, date, rate, items, extra = {}) => {
  const r = await call('POST', `/stores/${S}/imports/save`, { import_code: code, supplier_name: 'Xưởng Quảng Châu', ordered_at: date, exchange_rate_vnd_per_cny: rate, domestic_shipping_cny: 15, consignment_per_kg_vnd: 32000, items: items.map(([sku, q, w]) => ({ product_id: products[sku].id, quantity: q, unit_price_cny: products[sku].cny, weight_kg: w })), ...extra });
  return r.id;
};
const i1 = await imp('NH-DEMO-001', day(40), 3620, [['XO-1801', 6, 1.2], ['XO-2401', 10, 0.6], ['XO-3201', 15, 0.25], ['XM-1201', 8, 0.5]]);
await call('POST', `/imports/${i1}/receive`);
const i2 = await imp('NH-DEMO-002', day(20), 3655.5, [['XM-1202', 6, 0.55], ['HO-0101', 20, 0.3], ['HO-0102', 12, 0.4]]);
await call('POST', `/imports/${i2}/receive`);
const i3 = await imp('NH-DEMO-003', day(3), 3670, [['XO-1801', 4, 1.2], ['HO-0102', 10, 0.4]]);
await call('POST', `/imports/${i3}/status`, { status: 'shipping' });

const order = async (date, customer, items, extra = {}) =>
  (await call('POST', `/stores/${S}/orders/save`, { customer_name: customer[0], customer_phone: customer[1], customer_address: customer[2], order_date: date, delivery_method: 'ghn', carrier_name: 'GHN', customer_shipping_fee_vnd: 30000, actual_shipping_cost_vnd: 28000, items: items.map(([sku, q]) => ({ product_id: products[sku].id, quantity: q, selling_price_vnd: products[sku].price })), ...extra })).id;
const o1 = await order(day(15), ['Nguyễn Minh Anh', '0912 345 678', '12 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội'], [['XO-1801', 1], ['XO-3201', 2]], { deposit_amount_vnd: 500000 });
await call('POST', `/orders/${o1}/deliver`);
await call('POST', `/orders/${o1}/payments`, { amount_vnd: 1420000, payment_method: 'transfer', payment_date: day(14) });
const o2 = await order(day(9), ['Trần Hoài Thu', '0987 111 222', '45 Nguyễn Trãi, Thanh Xuân, Hà Nội'], [['HO-0102', 2], ['HO-0101', 1]]);
await call('POST', `/orders/${o2}/ship`);
const o3 = await order(day(4), ['Lê Quang Huy', '0903 555 666', 'Q.7, TP. Hồ Chí Minh'], [['XM-1202', 1]], { deposit_amount_vnd: 200000, delivery_method: 'ghtk', carrier_name: 'GHTK' });
const o4 = await order(day(2), ['Phạm Thu Hà', '0977 888 999', 'Đà Nẵng'], [['XO-2401', 1]]);
await call('POST', `/orders/${o4}/cancel`, { reason: 'Khách đổi ý', shipped: false });
const o5 = await order(day(1), ['Nguyễn Minh Anh', '0912 345 678', '12 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội'], [['XM-1201', 2]], { delivery_method: 'pickup', carrier_name: null, customer_shipping_fee_vnd: 0, actual_shipping_cost_vnd: null });
await call('POST', `/orders/${o5}/deliver`);
await call('POST', `/orders/${o5}/payments`, { amount_vnd: 900000, payment_method: 'cash', payment_date: day(1) });
for (const [c, a, d] of [['Thuê kho', 1500000, day(25)], ['Quảng cáo Facebook', 800000, day(10)], ['Bao bì, hộp quà', 350000, day(5)]]) {
  await call('POST', `/stores/${S}/expenses`, { category: c, amount_vnd: a, expense_date: d });
}
console.log(JSON.stringify({ store: S, products: Object.keys(products).length, imports: 3, orders: 5, pendingOrder: o3, shippingOrder: o2 }));
