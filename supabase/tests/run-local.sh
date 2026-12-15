#!/usr/bin/env bash
# Chạy toàn bộ kiểm thử SQL (nghiệp vụ, RLS, sửa đơn, đồng thời) trên một PostgreSQL thường.
# Cần: psql/createdb và một server PostgreSQL >= 14. Đặt PGHOST PGPORT PGUSER trước khi chạy.
# Không dùng cho database Supabase thật: file 00_stubs.sql chỉ giả lập schema auth/storage.
set -euo pipefail
cd "$(dirname "$0")/../.."
# Historical contract through 007. Current reservations have a separate test suite.
case "${PGHOST:-}" in
  localhost|127.0.0.1|/*) ;;
  *) echo "Set PGHOST to a local test server." >&2; exit 2 ;;
esac
unset PGHOSTADDR PGSERVICE
db="naw_legacy_${RANDOM}_$$"
createdb "$db"
trap 'dropdb "$db"' EXIT
for f in supabase/tests/00_stubs.sql supabase/migrations/001_initial_schema.sql supabase/migrations/002_product_categories.sql supabase/migrations/003_import_shipping_status.sql supabase/migrations/004_lock_closed_orders.sql supabase/migrations/005_delete_import_order.sql supabase/migrations/006_equal_domestic_shipping.sql supabase/migrations/007_shipped_flag_cancel_deposit.sql supabase/tests/10_business_and_rls.sql supabase/tests/11_edit_flows.sql supabase/tests/12_returns_members.sql supabase/tests/13_attacks.sql supabase/tests/14_closed_orders_import_status.sql supabase/tests/15_delete_import_order.sql supabase/tests/16_shipped_cancel_deposit.sql; do
  psql -X -d "$db" -q -v ON_ERROR_STOP=1 -f "$f"
done
bash supabase/tests/20_concurrency.sh
