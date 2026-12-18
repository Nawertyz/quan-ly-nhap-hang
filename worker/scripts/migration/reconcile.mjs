#!/usr/bin/env node
/**
 * Đối soát dữ liệu sau khi nhập: so số dòng, checksum từng bảng và các tổng nghiệp vụ (tồn kho, giá trị tồn,
 * tiền thu/hoàn, chi phí...) giữa manifest của bản xuất và database D1.
 *
 *   node scripts/migration/reconcile.mjs --manifest naw-d1-import.sql.manifest.json --d1-file <file .sqlite cục bộ>
 *   node scripts/migration/reconcile.mjs --manifest ... --d1-json dump.json   (kết quả truy vấn D1 remote, xem MIGRATION_REPORT)
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { checksum, TABLES } from './export-supabase.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const manifest = JSON.parse(readFileSync(args.manifest, 'utf8'));
void TABLES;

export const TOTALS_SQL = `SELECT
  (SELECT COALESCE(SUM(stock_quantity), 0) FROM products) AS stock_units,
  (SELECT COALESCE(SUM(stock_quantity * avg_cost_vnd), 0) FROM products) AS stock_value_vnd,
  (SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount_vnd ELSE -amount_vnd END), 0) FROM payments) AS net_payments_vnd,
  (SELECT COALESCE(SUM((quantity - returned_quantity) * selling_price_vnd), 0) FROM sales_order_items i JOIN sales_orders o ON o.id = i.sales_order_id WHERE o.delivery_status <> 'cancelled') AS open_goods_vnd,
  (SELECT COALESCE(SUM(amount_vnd), 0) FROM expenses) AS expenses_vnd,
  (SELECT COALESCE(SUM(quantity_delta), 0) FROM stock_movements) AS movement_units`;

let rowsOf;
let totals;
if (args['d1-file']) {
  const db = new DatabaseSync(args['d1-file'], { readOnly: true });
  rowsOf = (table, cols) => db.prepare(`SELECT ${cols.join(', ')} FROM ${table}`).all();
  totals = db.prepare(TOTALS_SQL).get();
} else {
  const dump = JSON.parse(readFileSync(args['d1-json'], 'utf8'));
  rowsOf = (table) => dump.tables[table];
  totals = dump.totals;
}

let failed = 0;
const report = [];
for (const [table, info] of Object.entries(manifest.tables)) {
  const rows = rowsOf(table, info.columns);
  const sum = checksum(rows, info.columns);
  const ok = rows.length === info.rows && sum === info.checksum;
  if (!ok) failed++;
  report.push({ table, source_rows: info.rows, d1_rows: rows.length, checksum: ok ? 'MATCH' : 'DIFF' });
}
for (const [k, v] of Object.entries(manifest.totals)) {
  const d = String(totals[k]);
  const ok = BigInt(d) === BigInt(String(v).split('.')[0]) && !String(v).includes('.');
  if (!ok) failed++;
  report.push({ table: `TOTAL ${k}`, source_rows: v, d1_rows: d, checksum: ok ? 'MATCH' : 'DIFF' });
}
console.table(report);
console.log(failed ? `KẾT QUẢ: ${failed} mục KHÔNG khớp` : 'KẾT QUẢ: tất cả bảng và tổng nghiệp vụ KHỚP');
process.exit(failed ? 1 : 0);
