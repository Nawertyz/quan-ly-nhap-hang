# Kết quả kiểm tra · Naw Store

**Naw Store · 15/12/2026 · qa/cloudflare-readiness**

[Nguồn main](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/89479e3a65714c97a457a46d3a87ae71a64ddb7f) `89479e3a65714c97a457a46d3a87ae71a64ddb7f`
[Mã được kiểm tra](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/3b46d6e639148ca9e4e735e7ac72644ba6d23418) `3b46d6e639148ca9e4e735e7ac72644ba6d23418`

[GitHub Actions](https://github.com/Nawertyz/quan-ly-nhap-hang/actions/runs/49457765202) — success

Linux x64. Công cụ áp dụng theo dự án gồm Node 24.24.0, Python 3.12.16, .NET 8, PostgreSQL 17.12 và Miniflare 5.20261208.1. Mẫu riêng, không truy cập dữ liệu production.

7 nhóm kiểm tra có mã, 6 PASS, 0 FAIL, 1 BLOCKED. Tỷ lệ đạt trong nhóm đã chạy 100.0%. Tỷ lệ thực thi nhóm 85.7%. Không dùng các tỷ lệ này để suy ra độ bao phủ hệ thống.

## Chiến lược

Dùng PostgreSQL 17 cục bộ riêng với quyền tạo DB và role thử nghiệm. Đặt PGHOST=127.0.0.1, PGPORT và PGUSER phù hợp. Sau `npm ci`, `npm run build` và `npm ci --prefix cloudflare --ignore-scripts`, chạy `bash supabase/tests/run-current.sh` rồi `bash cloudflare/run-local.sh`. Bộ thứ hai dùng Python 3.12, Node 24 và Miniflare. Không trỏ đến production. `bash supabase/tests/run-local.sh` chỉ kiểm tra logic lịch sử đến 007. Dùng `wrangler deploy --dry-run --config wrangler.qa.jsonc` để kiểm tra đóng gói.

Ưu tiên các ca trong [ma trận](TRACEABILITY_MATRIX.md). Chặn phát hành nếu còn ca bắt buộc chưa đạt hoặc thiếu bằng chứng thực tế. Chưa có mutation score hay phép đo p95 production. Coverage chỉ áp dụng khi log có ghi.

## Trích log đã lọc

```text
npm warn Unknown env config "http-proxy". This will stop working in the next major version of npm. See `npm help npmrc` for supported config options.

> naw-store@1.0.0 test
> vitest run


 RUN  v5.0.5 quan-ly-nhap-hang

Not implemented: Window's scrollTo() method

 Test Files  11 passed (11)
      Tests  103 passed (103)
   Start at  10:43:28
   Duration  3.57s (environment 73%, transform 9%, import 7%, setup 7%, tests 4%, worker 1%)

Environment  jsdom was created 11 times · 14.01s total, 73% of tracked time
             create it once per worker with pool: 'vmThreads' (keeps per-file isolation) or isolate: false (shares it across files)
             learn more: https://vitest.dev/guide/improving-performance#test-environments

psql:supabase/migrations/002_product_categories.sql:22: NOTICE:  policy "product_categories_select" for relation "public.product_categories" does not exist, skipping
psql:supabase/migrations/002_product_categories.sql:23: NOTICE:  policy "product_categories_insert" for relation "public.product_categories" does not exist, skipping
psql:supabase/migrations/002_product_categories.sql:24: NOTICE:  policy "product_categories_update" for relation "public.product_categories" does not exist, skipping
psql:supabase/migrations/002_product_categories.sql:25: NOTICE:  policy "product_categories_delete" for relation "public.product_categories" does not exist, skipping
psql:supabase/migrations/002_product_categories.sql:34: NOTICE:  trigger "touch_product_categories" for relation "public.product_categories" does not exist, skipping
psql:supabase/migrations/002_product_categories.sql:36: NOTICE:  trigger "audit_product_categories" for relation "public.product_categories" does not exist, skipping
psql:supabase/migrations/002_product_categories.sql:49: NOTICE:  trigger "guard_product_categories" for relation "public.product_categories" does not exist, skipping
psql:supabase/migrations/002_product_categories.sql:125: NOTICE:  trigger "seed_categories" for relation "public.stores" does not exist, skipping
psql:supabase/migrations/011_reserve_stock_on_create.sql:161: NOTICE:  function public.cancel_sales_order(uuid,text) does not exist, skipping
              set_config
--------------------------------------
 00000000-0000-0000-0000-000000000101
(1 row)

psql:supabase/tests/21_reservations.sql:55: NOTICE:  OK reservation, oversell rollback, cancellation, delivery, Shopee Express
auth_identities 2 2 MATCH
profiles 2 2 MATCH
stores 2 2 MATCH
store_members 2 2 MATCH
suppliers 1 1 MATCH
product_categories 6 6 MATCH
products 1 1 MATCH
customers 1 1 MATCH
import_orders 1 1 MATCH
import_order_items 1 1 MATCH
sales_orders 2 2 MATCH
sales_order_items 2 2 MATCH
payments 1 1 MATCH
expenses 1 1 MATCH
stock_movements 4 4 MATCH
audit_logs 26 26 MATCH
Worker D1 check and SPA navigation OK
FK, member read, cross-store denial, batch rollback OK
waiting for server to start.... done
server started
All exported fields match after pg_restore
93
waiting for server to shut down.... done
server stopped
✨ Read 62 files from the assets directory quan-ly-nhap-hang/dist
Total Upload: 0.61 KiB / gzip: 0.39 KiB
env.DB (naw-store-qa-20261215)          D1 Database
env.ASSETS                              Assets
--dry-run: exiting now.
tồn=0, bản ghi bán=1, đơn đã giao=1
CONCURRENCY OK: chỉ một đơn thắng, tồn không âm, không trừ trùng
```

Bảo toàn RLS, Auth, Storage, logic tồn kho và RPC. Cần đối soát toàn bộ dữ liệu thật, xác minh binding Worker từ xa và phục hồi với dữ liệu mới. Audit npm còn 2 High và 5 Moderate.
