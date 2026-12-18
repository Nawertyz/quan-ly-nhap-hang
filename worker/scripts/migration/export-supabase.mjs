#!/usr/bin/env node
/**
 * Xuất toàn bộ dữ liệu Naw Store từ PostgreSQL (Supabase) thành một file SQL nhập vào Cloudflare D1.
 *
 *   SOURCE_DATABASE_URL=postgres://...  node scripts/migration/export-supabase.mjs --out naw-d1-import.sql
 *
 * - Chỉ ĐỌC dữ liệu nguồn (một giao dịch READ ONLY, REPEATABLE READ: ảnh chụp nhất quán).
 * - Giữ nguyên mọi ID (uuid), mã đơn, phiên bản, thời điểm; đổi đơn vị theo quy ước của D1:
 *   CNY ×100, tỷ giá ×10000, kg -> gram, boolean -> 0/1, thời điểm -> ISO 8601 UTC (ms).
 * - Mật khẩu: giữ nguyên hash bcrypt của Supabase Auth (Worker chấp nhận khi ALLOW_LEGACY_BCRYPT=1
 *   và tự đổi sang PBKDF2 ở lần đăng nhập đầu). Tài khoản không có hash sẽ phải đặt mật khẩu mới.
 * - Ảnh trong Supabase Storage không nằm trong PostgreSQL: dùng upload-legacy-images.mjs sau khi nhập.
 * - File kết quả chứa dữ liệu thật (email, hash mật khẩu): KHÔNG commit, lưu ở nơi riêng tư.
 * - Ghi kèm <out>.manifest.json: số dòng và checksum từng bảng để đối soát (reconcile.mjs).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const url = process.env.SOURCE_DATABASE_URL ?? args.pg;
const out = args.out ?? 'naw-d1-import.sql';

const TS = (c) => `to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const B = (c) => `(case when ${c} then 1 else 0 end)`;
const SCALE = (c, k) => `(round(${c} * ${k}))::bigint`;

/** D1 table -> SELECT on the source producing exactly the D1 columns, in dependency order. */
export const TABLES = [
  ['users', `select u.id, lower(u.email) as email, coalesce(nullif(u.__pw, ''), '!no-password') as password_hash,
     0 as disabled, ${TS('coalesce(u.__created, now())')} as password_changed_at, ${TS('coalesce(u.__created, now())')} as created_at
     from (select id, email, __PW__ as __pw, __CREATED__ as __created from auth.users) u where u.email is not null order by u.id`],
  ['profiles', `select id, display_name, avatar_url, ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.profiles order by id`],
  ['stores', `select id, name, ${B('is_demo')} as is_demo, default_low_stock_threshold, costing_method, ${B('allow_oversell')} as allow_oversell,
     ${B('allow_delete_imports')} as allow_delete_imports, ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.stores order by id`],
  ['store_members', `select store_id, user_id, role, ${TS('created_at')} as created_at from public.store_members order by store_id, user_id`],
  ['suppliers', `select id, store_id, name, contact, notes, ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.suppliers order by id`],
  ['product_categories', `select id, store_id, name, ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.product_categories order by id`],
  ['products', `select id, store_id, sku, name, category, image_url, ${SCALE('reference_price_cny', 100)} as reference_price_cny_x100,
     ${SCALE('reference_rate_vnd_per_cny', 10000)} as reference_rate_x10000, selling_price_vnd, avg_cost_vnd, stock_quantity, low_stock_threshold,
     ${B('is_active')} as is_active, version, 0 as rev, ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.products order by id`],
  ['customers', `select id, store_id, name, phone, address, notes, version, ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.customers order by id`],
  ['import_orders', `select id, store_id, import_code, supplier_id, supplier_name, ${D('ordered_at')} as ordered_at, ${SCALE('exchange_rate_vnd_per_cny', 10000)} as exchange_rate_x10000,
     ${SCALE('domestic_shipping_cny', 100)} as domestic_shipping_cny_x100, consignment_shipping_vnd, consignment_per_kg_vnd, warehouse_to_home_shipping_vnd,
     ${SCALE('total_weight_kg', 1000)} as total_weight_g, status, ${TS('received_at')} as received_at, notes, version, 0 as rev,
     ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.import_orders order by id`],
  ['import_order_items', `select id, store_id, import_order_id, product_id, product_name_snapshot, sku_snapshot, variant, quantity,
     ${SCALE('unit_price_cny', 100)} as unit_price_cny_x100, unit_cost_vnd, ${SCALE('weight_kg', 1000)} as weight_g,
     (row_number() over (partition by import_order_id order by created_at, id) - 1) as position, ${TS('created_at')} as created_at
     from public.import_order_items order by id`],
  ['sales_orders', `select id, store_id, order_code, customer_id, ${D('order_date')} as order_date, delivery_method, carrier_name, tracking_number,
     customer_shipping_fee_vnd, actual_shipping_cost_vnd, deposit_amount_vnd, payment_status, delivery_status, ${TS('delivered_at')} as delivered_at,
     ${TS('shipped_at')} as shipped_at, ${TS('cancelled_at')} as cancelled_at, cancel_reason, notes, version, 0 as rev,
     ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.sales_orders order by id`],
  ['sales_order_items', `select id, store_id, sales_order_id, product_id, product_name_snapshot, sku_snapshot, quantity, selling_price_vnd,
     unit_cost_vnd_snapshot, returned_quantity, (row_number() over (partition by sales_order_id order by created_at, id) - 1) as position,
     ${TS('created_at')} as created_at from public.sales_order_items order by id`],
  ['payments', `select id, store_id, sales_order_id, kind, ${B('is_deposit')} as is_deposit, amount_vnd, payment_method, ${D('payment_date')} as payment_date,
     note, created_by, ${TS('created_at')} as created_at from public.payments order by created_at, id`],
  ['expenses', `select id, store_id, category, amount_vnd, ${D('expense_date')} as expense_date, related_import_order_id, related_sales_order_id, note,
     ${TS('created_at')} as created_at, ${TS('updated_at')} as updated_at from public.expenses order by id`],
  ['stock_movements', `select id, store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, import_order_id, sales_order_id, note,
     created_by, ${TS('created_at')} as created_at, row_number() over (order by created_at, id) as seq from public.stock_movements order by created_at, id`],
  ['audit_logs', `select id, store_id, table_name, record_id::text as record_id, action, actor, old_data::text as old_data, new_data::text as new_data,
     ${TS('created_at')} as created_at from public.audit_logs order by id`],
];

const lit = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (typeof v === 'boolean') return v ? '1' : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
};

/**
 * Canonical checksum of rows, independent of row order (same function is used on the D1 side by
 * reconcile.mjs): every value as text, one JSON line per row, lines sorted.
 */
export function checksum(rows, cols) {
  const lines = rows.map((r) => JSON.stringify(cols.map((c) => (r[c] === null || r[c] === undefined ? null : String(r[c]))))).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

async function main() {
  if (!url) {
    console.error('Thiếu SOURCE_DATABASE_URL (chuỗi kết nối PostgreSQL nguồn).');
    process.exit(2);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query('begin isolation level repeatable read read only');
  const has = async (col) => (await client.query(`select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = $1`, [col])).rowCount > 0;
  const pwCol = (await has('encrypted_password')) ? 'encrypted_password' : 'null::text';
  const createdCol = (await has('created_at')) ? 'created_at' : 'null::timestamptz';

  const schemaSql = readFileSync(new URL('../../migrations/0001_initial_schema.sql', import.meta.url), 'utf8');
  const triggers = [...schemaSql.matchAll(/CREATE TRIGGER (\w+)[\s\S]*?\bEND;/g)].map((m) => ({ name: m[1], sql: m[0] }));

  const lines = [
    '-- Naw Store: dữ liệu chuyển từ PostgreSQL (Supabase) sang Cloudflare D1. Chứa dữ liệu thật, không commit.',
    `-- Tạo lúc ${new Date().toISOString()}. Chỉ nhập vào database D1 MỚI đã chạy migrations/0001.`,
    // Fails (and stops the import) if the target already holds data.
    "INSERT INTO _assert (ok, reason) SELECT (SELECT COUNT(*) FROM users) + (SELECT COUNT(*) FROM stores) = 0, 'target not empty';",
    '-- Tắt trigger trong lúc nhập dữ liệu lịch sử (trigger kiểm tra nghiệp vụ / audit / loại mặc định); bật lại ở cuối file.',
    ...triggers.map((t) => `DROP TRIGGER ${t.name};`),
  ];
  const manifest = { created_at: new Date().toISOString(), tables: {} };
  for (const [table, sqlTemplate] of TABLES) {
    const sql = sqlTemplate.replace('__PW__', pwCol).replace('__CREATED__', createdCol);
    const res = await client.query(sql);
    const cols = res.fields.map((f) => f.name);
    for (const r of res.rows) lines.push(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => lit(r[c])).join(', ')});`);
    manifest.tables[table] = { rows: res.rows.length, checksum: checksum(res.rows, cols), columns: cols };
    if (table === 'users') manifest.users_without_password = res.rows.filter((r) => r.password_hash === '!no-password').map((r) => r.email);
  }
  lines.push("INSERT INTO store_changes (store_id, seq) SELECT id, 0 FROM stores WHERE id NOT IN (SELECT store_id FROM store_changes);");
  lines.push("INSERT INTO _assert (ok, reason) SELECT (SELECT COUNT(*) FROM _assert WHERE ok = 0) = 0, 'cleanup';");
  lines.push('DELETE FROM _assert;');
  lines.push(...triggers.map((t) => t.sql));
  // Business totals for reconciliation.
  const totals = await client.query(`select
      (select coalesce(sum(stock_quantity), 0) from products) as stock_units,
      (select coalesce(sum(stock_quantity::numeric * avg_cost_vnd), 0) from products) as stock_value_vnd,
      (select coalesce(sum(case kind when 'payment' then amount_vnd else -amount_vnd end), 0) from payments) as net_payments_vnd,
      (select coalesce(sum((quantity - returned_quantity) * selling_price_vnd), 0) from sales_order_items i join sales_orders o on o.id = i.sales_order_id where o.delivery_status <> 'cancelled') as open_goods_vnd,
      (select coalesce(sum(amount_vnd), 0) from expenses) as expenses_vnd,
      (select coalesce(sum(quantity_delta), 0) from stock_movements) as movement_units`);
  manifest.totals = Object.fromEntries(Object.entries(totals.rows[0]).map(([k, v]) => [k, String(v)]));
  await client.query('rollback');
  await client.end();
  writeFileSync(out, lines.join('\n') + '\n');
  writeFileSync(`${out}.manifest.json`, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ out, tables: Object.fromEntries(Object.entries(manifest.tables).map(([k, v]) => [k, v.rows])), users_without_password: manifest.users_without_password, totals: manifest.totals }, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
