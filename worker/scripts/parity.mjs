#!/usr/bin/env node
/**
 * Parity test: runs the same random sequence of business operations against
 *   (1) the ORIGINAL PostgreSQL backend (supabase/migrations 001–012, PL/pgSQL functions, RLS), and
 *   (2) the NEW Cloudflare Worker + D1 (wrangler dev, local D1 = real SQLite),
 * then compares every operation's outcome (success / failure + message) and the full business state
 * (stock, average cost, orders, items, payments, imports, stock movements) after every step.
 *
 * Usage: node scripts/parity.mjs --api http://127.0.0.1:8799 --d1-file <sqlite> --pg postgres://... [--steps 400] [--seed 1]
 * The PostgreSQL database must be freshly created from supabase/tests/00_stubs.sql + migrations 001–012,
 * and the D1 database freshly migrated; both are seeded here with identical ids.
 */
import { DatabaseSync } from 'node:sqlite';
import { webcrypto as crypto } from 'node:crypto';
import pg from 'pg';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1] ?? '1']] : acc), []));
const API = args.api;
const STEPS = Number(args.steps ?? 400);
let seed = Number(args.seed ?? 1);
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

const STORE = '00000000-0000-4000-8000-0000000000aa';
const U = { owner: '00000000-0000-4000-8000-0000000000a1', staff: '00000000-0000-4000-8000-0000000000a2', viewer: '00000000-0000-4000-8000-0000000000a3' };
const EMAIL = { owner: 'owner@parity.vn', staff: 'staff@parity.vn', viewer: 'viewer@parity.vn' };
const PRODUCTS = Array.from({ length: 5 }, (_, i) => `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`);
const CUSTOMERS = Array.from({ length: 3 }, (_, i) => `00000000-0000-4000-8000-0000000002${String(i).padStart(2, '0')}`);
const PASSWORD = 'Parity123';

// ------------------------------------------------------------------ backends
const pgc = args['print-seed'] ? null : new pg.Client({ connectionString: args.pg });
if (pgc) await pgc.connect();
// workerd keeps its own connection open; a fresh read-only connection per step sees the latest commits.
let d1conn = null;
const d1 = {
  prepare(sql) {
    return d1conn.prepare(sql);
  },
};
function refreshD1() {
  d1conn?.close();
  d1conn = new DatabaseSync(args['d1-file'], { readOnly: true });
}
const cookies = {};

async function pbkdf2(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1000 }, key, 256));
  return `pbkdf2-sha256$1000$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`;
}

export async function seedSql() {
  const hash = await pbkdf2(PASSWORD);
  const lines = [];
  for (const k of Object.keys(U)) {
    lines.push(`INSERT INTO users (id, email, password_hash) VALUES ('${U[k]}', '${EMAIL[k]}', '${hash}');`);
    lines.push(`INSERT INTO profiles (id, display_name) VALUES ('${U[k]}', '${k}');`);
  }
  lines.push(`INSERT INTO stores (id, name) VALUES ('${STORE}', 'Parity');`);
  lines.push(`INSERT INTO store_members (store_id, user_id, role) VALUES ('${STORE}', '${U.owner}', 'owner'), ('${STORE}', '${U.staff}', 'staff'), ('${STORE}', '${U.viewer}', 'viewer');`);
  PRODUCTS.forEach((p, i) => lines.push(`INSERT INTO products (id, store_id, sku, name, selling_price_vnd) VALUES ('${p}', '${STORE}', 'SKU${i}', 'Sản phẩm ${i}', ${(i + 1) * 50000});`));
  CUSTOMERS.forEach((c, i) => lines.push(`INSERT INTO customers (id, store_id, name) VALUES ('${c}', '${STORE}', 'Khách ${i}');`));
  return lines.join('\n');
}

if (args['print-seed']) {
  console.log(await seedSql());
  process.exit(0);
}

async function seedPg() {
  await pgc.query(`insert into auth.users (id, email) values ${Object.keys(U).map((k) => `('${U[k]}', '${EMAIL[k]}')`).join(', ')}`);
  await pgc.query(`insert into public.stores (id, name) values ('${STORE}', 'Parity')`);
  await pgc.query(`insert into public.store_members (store_id, user_id, role) values ('${STORE}', '${U.owner}', 'owner'), ('${STORE}', '${U.staff}', 'staff'), ('${STORE}', '${U.viewer}', 'viewer')`);
  for (const [i, p] of PRODUCTS.entries()) await pgc.query(`insert into public.products (id, store_id, sku, name, selling_price_vnd) values ($1, $2, $3, $4, $5)`, [p, STORE, `SKU${i}`, `Sản phẩm ${i}`, (i + 1) * 50000]);
  for (const [i, c] of CUSTOMERS.entries()) await pgc.query(`insert into public.customers (id, store_id, name) values ($1, $2, $3)`, [c, STORE, `Khách ${i}`]);
}

async function asPg(role, fn) {
  await pgc.query('begin');
  try {
    await pgc.query('set local role authenticated');
    await pgc.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [U[role], JSON.stringify({ sub: U[role] })]);
    const r = await fn();
    await pgc.query('commit');
    return { ok: true, value: r };
  } catch (e) {
    await pgc.query('rollback');
    return { ok: false, code: e.code, message: e.message };
  }
}

async function api(role, method, path, body) {
  if (!cookies[role]) {
    const r = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-naw-client': '1' }, body: JSON.stringify({ email: EMAIL[role], password: PASSWORD }) });
    if (r.status !== 200) throw new Error(`login ${role}: ${r.status} ${await r.text()}`);
    cookies[role] = r.headers.get('set-cookie').split(';')[0];
  }
  const r = await fetch(`${API}${path}`, { method, headers: { 'content-type': 'application/json', 'x-naw-client': '1', cookie: cookies[role] }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await r.json().catch(() => null);
  return r.status < 300 ? { ok: true, value: json } : { ok: false, code: json?.code, message: json?.message, status: r.status };
}

// ------------------------------------------------------------------ id lookups in both systems
const pgOne = async (sql, params) => (await pgc.query(sql, params)).rows[0] ?? null;
const d1One = (sql, ...params) => d1.prepare(sql).get(...params) ?? null;
const ZERO = '00000000-0000-4000-8000-000000000000';
const ids = {
  order: async (code) => [(await pgOne('select id from sales_orders where order_code = $1', [code]))?.id ?? ZERO, d1One('select id from sales_orders where order_code = ?', code)?.id ?? ZERO],
  imp: async (code) => [(await pgOne('select id from import_orders where import_code = $1', [code]))?.id ?? ZERO, d1One('select id from import_orders where import_code = ?', code)?.id ?? ZERO],
  orderItem: async (code, pid) => [
    (await pgOne('select i.id from sales_order_items i join sales_orders o on o.id = i.sales_order_id where o.order_code = $1 and i.product_id = $2', [code, pid]))?.id,
    d1One('select i.id from sales_order_items i join sales_orders o on o.id = i.sales_order_id where o.order_code = ? and i.product_id = ?', code, pid)?.id,
  ],
  importItem: async (code, pid) => [
    (await pgOne('select i.id from import_order_items i join import_orders o on o.id = i.import_order_id where o.import_code = $1 and i.product_id = $2', [code, pid]))?.id,
    d1One('select i.id from import_order_items i join import_orders o on o.id = i.import_order_id where o.import_code = ? and i.product_id = ?', code, pid)?.id,
  ],
};

// ------------------------------------------------------------------ state snapshots (normalized)
const n = (v) => (v === null || v === undefined ? null : Number(v));
const isSet = (v) => v !== null && v !== undefined;
async function snapshot() {
  const P = {
    products: (await pgc.query('select id, stock_quantity, avg_cost_vnd, version, category, image_url from products order by id')).rows.map((r) => [r.id, r.stock_quantity, n(r.avg_cost_vnd), r.version, r.category]),
    orders: (await pgc.query(`select o.order_code, o.delivery_status, o.payment_status, o.version, o.deposit_amount_vnd, o.customer_shipping_fee_vnd, o.actual_shipping_cost_vnd,
        o.shipped_at, o.delivered_at, o.cancelled_at, o.cancel_reason, o.delivery_method, o.notes, o.carrier_name, c.name as cname
        from sales_orders o join customers c on c.id = o.customer_id order by o.order_code`)).rows.map((r) => [r.order_code, r.delivery_status, r.payment_status, r.version, n(r.deposit_amount_vnd), n(r.customer_shipping_fee_vnd), n(r.actual_shipping_cost_vnd), isSet(r.shipped_at), isSet(r.delivered_at), isSet(r.cancelled_at), r.cancel_reason, r.delivery_method, r.notes, r.carrier_name, r.cname]),
    items: (await pgc.query(`select o.order_code, i.product_id, i.quantity, i.returned_quantity, i.selling_price_vnd, i.unit_cost_vnd_snapshot, i.product_name_snapshot
        from sales_order_items i join sales_orders o on o.id = i.sales_order_id order by 1, 2, 3`)).rows.map((r) => [r.order_code, r.product_id, r.quantity, r.returned_quantity, n(r.selling_price_vnd), n(r.unit_cost_vnd_snapshot), r.product_name_snapshot]),
    payments: (await pgc.query(`select o.order_code, p.kind, p.is_deposit, p.amount_vnd, p.payment_method, p.payment_date::text, p.note
        from payments p join sales_orders o on o.id = p.sales_order_id order by 1, 2, 4, 6, 7`)).rows.map((r) => [r.order_code, r.kind, r.is_deposit, n(r.amount_vnd), r.payment_method, r.payment_date, r.note]),
    imports: (await pgc.query(`select import_code, status, version, exchange_rate_vnd_per_cny, domestic_shipping_cny, consignment_shipping_vnd, consignment_per_kg_vnd,
        warehouse_to_home_shipping_vnd, total_weight_kg, received_at, supplier_name, notes from import_orders order by import_code`)).rows.map((r) => [r.import_code, r.status, r.version, n(r.exchange_rate_vnd_per_cny), n(r.domestic_shipping_cny), n(r.consignment_shipping_vnd), n(r.consignment_per_kg_vnd), n(r.warehouse_to_home_shipping_vnd), n(r.total_weight_kg), isSet(r.received_at), r.supplier_name, r.notes]),
    importItems: (await pgc.query(`select o.import_code, i.product_id, i.quantity, i.unit_price_cny, i.unit_cost_vnd, i.weight_kg, i.variant
        from import_order_items i join import_orders o on o.id = i.import_order_id order by 1, 2`)).rows.map((r) => [r.import_code, r.product_id, r.quantity, n(r.unit_price_cny), n(r.unit_cost_vnd), n(r.weight_kg), r.variant]),
    movements: (await pgc.query(`select m.product_id, m.movement_type, m.quantity_delta, m.unit_cost_vnd, m.stock_after, m.note, o.order_code, io.import_code
        from stock_movements m left join sales_orders o on o.id = m.sales_order_id left join import_orders io on io.id = m.import_order_id`)).rows
      .map((r) => [r.product_id, r.movement_type, r.quantity_delta, n(r.unit_cost_vnd), r.stock_after, r.note, r.order_code, r.import_code]),
    customers: (await pgc.query('select name, phone from customers order by name, phone')).rows.map((r) => [r.name, r.phone]),
    store: (await pgc.query('select allow_oversell, allow_delete_imports from stores')).rows.map((r) => [r.allow_oversell, r.allow_delete_imports]),
  };
  const all = (sql) => d1.prepare(sql).all();
  const b = (v) => v === 1;
  const D = {
    products: all('select id, stock_quantity, avg_cost_vnd, version, category from products order by id').map((r) => [r.id, r.stock_quantity, r.avg_cost_vnd, r.version, r.category]),
    orders: all(`select o.order_code, o.delivery_status, o.payment_status, o.version, o.deposit_amount_vnd, o.customer_shipping_fee_vnd, o.actual_shipping_cost_vnd,
        o.shipped_at, o.delivered_at, o.cancelled_at, o.cancel_reason, o.delivery_method, o.notes, o.carrier_name, c.name as cname
        from sales_orders o join customers c on c.id = o.customer_id order by o.order_code`).map((r) => [r.order_code, r.delivery_status, r.payment_status, r.version, r.deposit_amount_vnd, r.customer_shipping_fee_vnd, r.actual_shipping_cost_vnd, isSet(r.shipped_at), isSet(r.delivered_at), isSet(r.cancelled_at), r.cancel_reason, r.delivery_method, r.notes, r.carrier_name, r.cname]),
    items: all(`select o.order_code, i.product_id, i.quantity, i.returned_quantity, i.selling_price_vnd, i.unit_cost_vnd_snapshot, i.product_name_snapshot
        from sales_order_items i join sales_orders o on o.id = i.sales_order_id order by 1, 2, 3`).map((r) => [r.order_code, r.product_id, r.quantity, r.returned_quantity, r.selling_price_vnd, r.unit_cost_vnd_snapshot, r.product_name_snapshot]),
    payments: all(`select o.order_code, p.kind, p.is_deposit, p.amount_vnd, p.payment_method, p.payment_date, p.note
        from payments p join sales_orders o on o.id = p.sales_order_id order by 1, 2, 4, 6, 7`).map((r) => [r.order_code, r.kind, b(r.is_deposit), r.amount_vnd, r.payment_method, r.payment_date, r.note]),
    imports: all(`select import_code, status, version, exchange_rate_x10000, domestic_shipping_cny_x100, consignment_shipping_vnd, consignment_per_kg_vnd,
        warehouse_to_home_shipping_vnd, total_weight_g, received_at, supplier_name, notes from import_orders order by import_code`).map((r) => [r.import_code, r.status, r.version, r.exchange_rate_x10000 / 10000, r.domestic_shipping_cny_x100 / 100, r.consignment_shipping_vnd, r.consignment_per_kg_vnd, r.warehouse_to_home_shipping_vnd, r.total_weight_g === null ? null : r.total_weight_g / 1000, isSet(r.received_at), r.supplier_name, r.notes]),
    importItems: all(`select o.import_code, i.product_id, i.quantity, i.unit_price_cny_x100, i.unit_cost_vnd, i.weight_g, i.variant
        from import_order_items i join import_orders o on o.id = i.import_order_id order by 1, 2`).map((r) => [r.import_code, r.product_id, r.quantity, r.unit_price_cny_x100 / 100, r.unit_cost_vnd, r.weight_g / 1000, r.variant]),
    movements: all(`select m.product_id, m.movement_type, m.quantity_delta, m.unit_cost_vnd, m.stock_after, m.note, o.order_code, io.import_code
        from stock_movements m left join sales_orders o on o.id = m.sales_order_id left join import_orders io on io.id = m.import_order_id`).map((r) => [r.product_id, r.movement_type, r.quantity_delta, r.unit_cost_vnd, r.stock_after, r.note, r.order_code, r.import_code]),
    customers: all('select name, phone from customers order by name, phone').map((r) => [r.name, r.phone]),
    store: all('select allow_oversell, allow_delete_imports from stores').map((r) => [b(r.allow_oversell), b(r.allow_delete_imports)]),
  };
  const sortRows = (rows) => rows.map((r) => JSON.stringify(r)).sort();
  // rows that may tie on the ORDER BY columns are compared as sorted sets
  for (const k of ['payments', 'items', 'importItems']) {
    P[k] = sortRows(P[k]);
    D[k] = sortRows(D[k]);
  }
  P.movements = sortRows(P.movements);
  D.movements = sortRows(D.movements);
  // customers: SQLite and PostgreSQL collate Vietnamese differently -> compare as sets
  P.customers = sortRows(P.customers);
  D.customers = sortRows(D.customers);
  return { P, D };
}

// ------------------------------------------------------------------ operation generator
let orderSeq = 0;
let importSeq = 0;
const orders = [];
const importsList = [];
const money = () => pick([0, 1000, 15000, 49999, 100000, 250000, 333333]);
const rates = [3500, 3612.5, 3650.1234, 3700, 3333.3333];
const cnys = [0, 0.01, 5, 9.99, 12.5, 33.33, 120.45];
const weights = [0, 0.25, 1.375, 0.333, 2, 0.001];
const role = () => pick(['owner', 'owner', 'owner', 'owner', 'staff', 'staff', 'viewer']);
const distinctProducts = (k) => [...PRODUCTS].sort(() => rnd() - 0.5).slice(0, k);

async function pgVersion(table, codeCol, code) {
  return (await pgOne(`select version from ${table} where ${codeCol} = $1`, [code]))?.version ?? 1;
}

const ops = {
  async importNew() {
    const code = `N${String(++importSeq).padStart(4, '0')}`;
    importsList.push(code);
    const payload = {
      import_code: code,
      supplier_name: pick([null, 'NCC Quảng Châu', '  Taobao  ']),
      ordered_at: '2026-12-01',
      exchange_rate_vnd_per_cny: pick(rates),
      domestic_shipping_cny: pick(cnys),
      consignment_shipping_vnd: pick([null, 50000, 0]),
      consignment_per_kg_vnd: pick([null, 0, 25000, 31500]),
      warehouse_to_home_shipping_vnd: pick([null, 30000]),
      total_weight_kg: pick([null, 1.5, 3.125]),
      notes: pick([null, 'Ghi chú', '']),
      items: distinctProducts(int(1, 3)).map((pid) => ({ product_id: pid, variant: pick([null, 'Đỏ', ' Xanh ']), quantity: int(1, 20), unit_price_cny: pick(cnys), weight_kg: pick(weights) })),
    };
    return { desc: `importNew ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.save_import_order($1)', [{ ...payload, store_id: STORE }])), (r) => api(r, 'POST', `/api/stores/${STORE}/imports/save`, payload)] };
  },
  async importEdit() {
    const code = pick(importsList);
    if (!code) return null;
    const [pid, did] = await ids.imp(code);
    const v = await pgVersion('import_orders', 'import_code', code);
    const payload = {
      id: null, expected_version: pick([v, v, v, v - 1]), import_code: code, exchange_rate_vnd_per_cny: pick(rates), domestic_shipping_cny: pick(cnys),
      consignment_per_kg_vnd: pick([null, 20000]), ordered_at: '2026-12-02', notes: 'sửa',
      items: distinctProducts(int(1, 3)).map((p) => ({ product_id: p, quantity: int(1, 10), unit_price_cny: pick(cnys), weight_kg: pick(weights) })),
    };
    return { desc: `importEdit ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.save_import_order($1)', [{ ...payload, id: pid, store_id: STORE }])), (r) => api(r, 'POST', `/api/stores/${STORE}/imports/save`, { ...payload, id: did })] };
  },
  async importReceive() {
    const code = pick(importsList);
    if (!code) return null;
    const [pid, did] = await ids.imp(code);
    return { desc: `receive ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.receive_import_order($1)', [pid])), (r) => api(r, 'POST', `/api/imports/${did}/receive`)] };
  },
  async importStatus() {
    const code = pick(importsList);
    if (!code) return null;
    const [pid, did] = await ids.imp(code);
    const s = pick(['ordered', 'shipping']);
    return { desc: `importStatus ${code} ${s}`, run: [(r) => asPg(r, () => pgc.query('select public.set_import_status($1, $2)', [pid, s])), (r) => api(r, 'POST', `/api/imports/${did}/status`, { status: s })] };
  },
  async importFees() {
    const code = pick(importsList);
    if (!code) return null;
    const [pid, did] = await ids.imp(code);
    const v = await pgVersion('import_orders', 'import_code', code);
    const a = [pick([null, 70000]), pick([null, 20000]), pick([v, v, v + 3]), pick([null, 2.5])];
    return { desc: `importFees ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.update_import_fees($1, $2, $3, $4, $5)', [pid, ...a])), (r) => api(r, 'POST', `/api/imports/${did}/fees`, { consignment_shipping_vnd: a[0], warehouse_to_home_shipping_vnd: a[1], expected_version: a[2], total_weight_kg: a[3] })] };
  },
  async importRecost() {
    const code = pick(importsList);
    if (!code) return null;
    const [pid, did] = await ids.imp(code);
    const v = await pgVersion('import_orders', 'import_code', code);
    const perKg = pick([0, 28000, 33333]);
    const its = (await pgc.query('select product_id from import_order_items i join import_orders o on o.id = i.import_order_id where o.import_code = $1', [code])).rows;
    const pw = [];
    const dw = [];
    for (const it of its) {
      const w = pick([0, 0.5, 1.2345, 0.777]);
      const [a, b] = await ids.importItem(code, it.product_id);
      pw.push({ item_id: a, weight_kg: w });
      dw.push({ item_id: b, weight_kg: w });
    }
    return { desc: `recost ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.recost_import_order($1, $2, $3, $4)', [pid, perKg, JSON.stringify(pw), v])), (r) => api(r, 'POST', `/api/imports/${did}/recost`, { consignment_per_kg_vnd: perKg, weights: dw, expected_version: v })] };
  },
  async importCancel() {
    const code = pick(importsList);
    if (!code) return null;
    const [pid, did] = await ids.imp(code);
    return { desc: `importCancel ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.cancel_import_order($1)', [pid])), (r) => api(r, 'POST', `/api/imports/${did}/cancel`)] };
  },
  async importDelete() {
    const code = pick(importsList);
    if (!code) return null;
    const [pid, did] = await ids.imp(code);
    return { desc: `importDelete ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.delete_import_order($1)', [pid])), (r) => api(r, 'DELETE', `/api/imports/${did}`)] };
  },
  async settings() {
    const s = { name: 'Parity', default_low_stock_threshold: 3, allow_oversell: rnd() < 0.3, allow_delete_imports: rnd() < 0.6 };
    return {
      desc: `settings oversell=${s.allow_oversell} delete=${s.allow_delete_imports}`,
      run: [
        (r) => asPg(r, async () => {
          const res = await pgc.query('update public.stores set name = $1, default_low_stock_threshold = $2, allow_oversell = $3, allow_delete_imports = $4 where id = $5', [s.name, s.default_low_stock_threshold, s.allow_oversell, s.allow_delete_imports, STORE]);
          if (res.rowCount === 0) throw Object.assign(new Error('0 rows (RLS)'), { code: '42501' });
        }),
        (r) => api(r, 'PATCH', `/api/stores/${STORE}`, s),
      ],
    };
  },
  async orderNew() {
    const code = `D${String(++orderSeq).padStart(4, '0')}`;
    orders.push(code);
    const newCustomer = rnd() < 0.3;
    const payload = {
      order_code: code,
      customer_id: newCustomer ? null : pick(CUSTOMERS),
      customer_name: newCustomer ? `Khách mới ${code}` : null,
      customer_phone: newCustomer ? pick([null, '0909 123 456']) : null,
      customer_address: null,
      order_date: '2026-12-10',
      delivery_method: pick(['self', 'ghn', 'ghtk', 'shopee_express', 'other', 'pickup']),
      carrier_name: pick([null, 'GHN']),
      tracking_number: pick([null, 'TRK1']),
      customer_shipping_fee_vnd: pick([0, 20000, 35000]),
      actual_shipping_cost_vnd: pick([null, 30000]),
      deposit_amount_vnd: pick([0, 0, 50000, 100000]),
      deposit_method: pick(['cash', 'transfer']),
      notes: pick([null, 'giao giờ hành chính']),
      items: distinctProducts(int(1, 3)).map((pid) => ({ product_id: pid, quantity: int(1, 6), selling_price_vnd: money() })),
    };
    return { desc: `orderNew ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.save_sales_order($1)', [{ ...payload, store_id: STORE }])), (r) => api(r, 'POST', `/api/stores/${STORE}/orders/save`, payload)] };
  },
  async orderEdit() {
    const code = pick(orders);
    if (!code) return null;
    const [pid, did] = await ids.order(code);
    const v = await pgVersion('sales_orders', 'order_code', code);
    const cust = (await pgOne('select customer_id from sales_orders where order_code = $1', [code]))?.customer_id;
    const custD = d1One('select customer_id from sales_orders where order_code = ?', code)?.customer_id;
    const payload = {
      expected_version: pick([v, v, v, v - 1]), delivery_method: 'pickup', customer_shipping_fee_vnd: pick([0, 15000]), order_date: '2026-12-11',
      items: distinctProducts(int(1, 3)).map((p) => ({ product_id: p, quantity: int(1, 8), selling_price_vnd: money() })),
    };
    return { desc: `orderEdit ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.save_sales_order($1)', [{ ...payload, id: pid, customer_id: cust, store_id: STORE }])), (r) => api(r, 'POST', `/api/stores/${STORE}/orders/save`, { ...payload, id: did, customer_id: custD })] };
  },
  async ship() {
    const code = pick(orders);
    if (!code) return null;
    const [pid, did] = await ids.order(code);
    return { desc: `ship ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.mark_order_shipping($1)', [pid])), (r) => api(r, 'POST', `/api/orders/${did}/ship`)] };
  },
  async deliver() {
    const code = pick(orders);
    if (!code) return null;
    const [pid, did] = await ids.order(code);
    return { desc: `deliver ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.deliver_sales_order($1)', [pid])), (r) => api(r, 'POST', `/api/orders/${did}/deliver`)] };
  },
  async cancel() {
    const code = pick(orders);
    if (!code) return null;
    const [pid, did] = await ids.order(code);
    const reason = pick([null, 'khách đổi ý', '  ']);
    const shipped = pick([null, true, false]);
    const action = pick([null, 'keep', 'refund']);
    return { desc: `cancel ${code} ${action}`, run: [(r) => asPg(r, () => pgc.query('select public.cancel_sales_order($1, $2, $3, $4)', [pid, reason, shipped, action])), (r) => api(r, 'POST', `/api/orders/${did}/cancel`, { reason, shipped, deposit_action: action })] };
  },
  async setShipped() {
    const code = pick(orders);
    if (!code) return null;
    const [pid, did] = await ids.order(code);
    const s = rnd() < 0.5;
    return { desc: `setShipped ${code} ${s}`, run: [(r) => asPg(r, () => pgc.query('select public.set_order_shipped($1, $2)', [pid, s])), (r) => api(r, 'POST', `/api/orders/${did}/shipped`, { shipped: s })] };
  },
  async payment() {
    const code = pick(orders);
    if (!code) return null;
    const [pid, did] = await ids.order(code);
    const p = { kind: pick(['payment', 'payment', 'refund', 'forfeit']), amount_vnd: pick([5000, 50000, 100000, 300000, 2000000]), payment_method: pick(['cash', 'transfer', 'other']), payment_date: '2026-12-12', note: pick([null, 'CK']) };
    return {
      desc: `payment ${code} ${p.kind} ${p.amount_vnd}`,
      run: [
        (r) => asPg(r, () => pgc.query('insert into public.payments (store_id, sales_order_id, kind, amount_vnd, payment_method, payment_date, note) values ($1, $2, $3, $4, $5, $6, $7)', [STORE, pid, p.kind, p.amount_vnd, p.payment_method, p.payment_date, p.note])),
        (r) => api(r, 'POST', `/api/orders/${did}/payments`, p),
      ],
    };
  },
  async returns() {
    const code = pick(orders);
    if (!code) return null;
    const [pid, did] = await ids.order(code);
    const its = (await pgc.query('select i.product_id from sales_order_items i join sales_orders o on o.id = i.sales_order_id where o.order_code = $1', [code])).rows;
    if (its.length === 0) return null;
    const chosen = its.slice(0, int(1, its.length));
    const pl = [];
    const dl = [];
    for (const it of chosen) {
      const q = int(1, 4);
      const [a, b] = await ids.orderItem(code, it.product_id);
      pl.push({ item_id: a, quantity: q });
      dl.push({ item_id: b, quantity: q });
    }
    const note = pick([null, 'Lỗi màu']);
    return { desc: `returns ${code}`, run: [(r) => asPg(r, () => pgc.query('select public.return_sales_items($1, $2, $3)', [pid, JSON.stringify(pl), note])), (r) => api(r, 'POST', `/api/orders/${did}/returns`, { items: dl, note })] };
  },
  async adjust() {
    const p = pick(PRODUCTS);
    const delta = pick([-5, -1, 1, 3, 10, 0]);
    return { desc: `adjust ${p.slice(-3)} ${delta}`, run: [(r) => asPg(r, () => pgc.query('select public.adjust_stock($1, $2, $3)', [p, delta, 'Kiểm kê'])), (r) => api(r, 'POST', `/api/products/${p}/adjust`, { delta, note: 'Kiểm kê' })] };
  },
  async shippingInfo() {
    const code = pick(orders);
    if (!code) return null;
    const [pid, did] = await ids.order(code);
    const v = await pgVersion('sales_orders', 'order_code', code);
    const patch = { carrier_name: pick([null, 'GHTK']), tracking_number: pick([null, 'X9']), actual_shipping_cost_vnd: pick([null, 27000]), notes: pick([null, 'sửa ship']) };
    const ev = pick([v, v, v - 1]);
    return {
      desc: `shippingInfo ${code}`,
      run: [
        (r) => asPg(r, async () => {
          const res = await pgc.query('update public.sales_orders set carrier_name = $1, tracking_number = $2, actual_shipping_cost_vnd = $3, notes = $4 where id = $5 and version = $6', [patch.carrier_name, patch.tracking_number, patch.actual_shipping_cost_vnd, patch.notes, pid, ev]);
          if (res.rowCount === 0) {
            // PostgREST reports 0 updated rows for RLS denial, a missing row or a stale version alike;
            // classify like the Worker does (permission / not found / version conflict).
            if (r === 'viewer') throw Object.assign(new Error('RLS'), { code: '42501' });
            if (pid === ZERO) throw Object.assign(new Error('Không tìm thấy đơn hàng.'), { code: 'P0002' });
            throw Object.assign(new Error('VERSION_CONFLICT: đơn hàng đã được cập nhật ở thiết bị khác'), { code: '40001' });
          }
        }),
        (r) => api(r, 'PATCH', `/api/orders/${did}/shipping-info`, { ...patch, expected_version: ev }),
      ],
    };
  },
};

const weightsOps = [
  ['importNew', 10], ['importEdit', 4], ['importReceive', 10], ['importStatus', 3], ['importFees', 3], ['importRecost', 4], ['importCancel', 2], ['importDelete', 3],
  ['settings', 2], ['orderNew', 14], ['orderEdit', 5], ['ship', 5], ['deliver', 8], ['cancel', 5], ['setShipped', 2], ['payment', 9], ['returns', 5], ['adjust', 4], ['shippingInfo', 3],
];
const totalW = weightsOps.reduce((s, [, w]) => s + w, 0);
function chooseOp() {
  let x = rnd() * totalW;
  for (const [name, w] of weightsOps) if ((x -= w) < 0) return name;
  return weightsOps[0][0];
}

// ------------------------------------------------------------------ main loop
await seedPg();
const stats = { steps: 0, bothOk: 0, bothFailSame: 0, bothFailPermission: 0, mismatches: 0, byOp: {} };
const ruleCodes = new Set(['23514', '22023', 'P0002', '40001', '23505']);
const failures = [];
for (let step = 1; step <= STEPS; step++) {
  const name = chooseOp();
  refreshD1();
  const op = await ops[name]();
  if (!op) continue;
  const r = role();
  const a = await op.run[0](r);
  const b = await op.run[1](r);
  stats.steps++;
  stats.byOp[name] = (stats.byOp[name] ?? 0) + 1;
  let outcome = 'ok';
  if (a.ok && b.ok) stats.bothOk++;
  else if (!a.ok && !b.ok) {
    // Permission failures may surface after a business check in PostgreSQL (BEFORE triggers run before RLS
    // WITH CHECK); the Worker checks permission first. Both are refusals.
    const permission = !ruleCodes.has(a.code) || a.code === '42501' || b.code === '42501';
    if (permission) stats.bothFailPermission++;
    else if (a.message === b.message) stats.bothFailSame++;
    else outcome = `different error: PG[${a.code}] "${a.message}" vs D1[${b.code}] "${b.message}"`;
  } else outcome = `outcome differs: PG ${a.ok ? 'OK' : `[${a.code}] ${a.message}`} vs D1 ${b.ok ? 'OK' : `[${b.code}] ${b.message}`}`;
  refreshD1();
  const { P, D } = await snapshot();
  const diffs = Object.keys(P).filter((k) => JSON.stringify(P[k]) !== JSON.stringify(D[k]));
  if (outcome !== 'ok' || diffs.length) {
    stats.mismatches++;
    const detail = diffs.map((k) => {
      const pa = P[k].map((x) => JSON.stringify(x));
      const da = D[k].map((x) => JSON.stringify(x));
      return `  ${k}: PG-only ${JSON.stringify(pa.filter((x) => !da.includes(x)).slice(0, 4))} D1-only ${JSON.stringify(da.filter((x) => !pa.includes(x)).slice(0, 4))}`;
    });
    failures.push(`step ${step} as ${r}: ${op.desc}\n  ${outcome}\n${detail.join('\n')}`);
    console.log(failures.at(-1));
    if (failures.length >= 5) break;
  }
}
refreshD1();
const final = await snapshot();
console.log(JSON.stringify({ ...stats, finalCounts: Object.fromEntries(Object.entries(final.P).map(([k, v]) => [k, v.length])) }, null, 1));
await pgc.end();
process.exit(failures.length ? 1 : 0);
