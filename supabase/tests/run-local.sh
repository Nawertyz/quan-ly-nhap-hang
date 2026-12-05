#!/usr/bin/env bash
# Chạy toàn bộ kiểm thử SQL (nghiệp vụ, RLS, sửa đơn, đồng thời) trên một PostgreSQL thường.
# Cần: psql/createdb và một server PostgreSQL >= 14. Đặt PGHOST PGPORT PGUSER trước khi chạy.
# Không dùng cho database Supabase thật: file 00_stubs.sql chỉ giả lập schema auth/storage.
set -euo pipefail
cd "$(dirname "$0")/../.."
dropdb --if-exists naw_test >/dev/null 2>&1 || true
createdb naw_test
for f in supabase/tests/00_stubs.sql supabase/migrations/001_initial_schema.sql supabase/migrations/002_product_categories.sql supabase/migrations/003_import_shipping_status.sql supabase/migrations/004_lock_closed_orders.sql supabase/migrations/005_delete_import_order.sql supabase/migrations/006_equal_domestic_shipping.sql supabase/migrations/007_shipped_flag_cancel_deposit.sql supabase/tests/10_business_and_rls.sql supabase/tests/11_edit_flows.sql supabase/tests/12_returns_members.sql supabase/tests/13_attacks.sql supabase/tests/14_closed_orders_import_status.sql supabase/tests/15_delete_import_order.sql supabase/tests/16_shipped_cancel_deposit.sql; do
  psql -d naw_test -q -v ON_ERROR_STOP=1 -f "$f" 2>&1 | grep -E "FAIL|ERROR|PASSED|NOTICE:  OK" || true
done
bash supabase/tests/20_concurrency.sh
dropdb naw_test
