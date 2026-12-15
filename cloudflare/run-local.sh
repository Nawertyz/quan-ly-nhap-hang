#!/usr/bin/env bash
# PostgreSQL cluster must be disposable. Auth and Storage use the repository stubs.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${PGHOST:-}" in
  localhost|127.0.0.1|/*) ;;
  *) echo "Set PGHOST to a local test server." >&2; exit 2 ;;
esac
unset PGHOSTADDR PGSERVICE
export PGDATABASE="naw_d1_${RANDOM}_$$"
tmp=$(mktemp -d)
createdb "$PGDATABASE"
trap 'rm -f "$tmp/rows.jsonl"; rmdir "$tmp"; dropdb "$PGDATABASE"' EXIT
for file in supabase/tests/00_stubs.sql supabase/migrations/0*.sql; do
  psql -Xq -v ON_ERROR_STOP=1 -f "$file"
done

# Retain the successful fixture in this throwaway DB for the read-only export.
psql -Xq -v ON_ERROR_STOP=1 -v keep_fixture=1 -f supabase/tests/21_reservations.sql
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
begin;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-000000000103','second@example.invalid');
insert into stores(id,name) values ('00000000-0000-0000-0000-000000000104','B');
insert into store_members(store_id,user_id,role)
values ('00000000-0000-0000-0000-000000000104','00000000-0000-0000-0000-000000000103','owner');
insert into suppliers(store_id,name) select id,'Đối tác QA' from stores where name='Kiểm thử';
-- The amount must survive a round trip outside JavaScript's safe integer range.
insert into expenses(store_id,category,amount_vnd) select id,'QA',9007199254740993 from stores where name='Kiểm thử';
insert into payments(store_id,sales_order_id,amount_vnd) select store_id,id,50000 from sales_orders where order_code='QA3';
commit;
SQL
python3 cloudflare/export.py "$tmp/rows.jsonl"
node cloudflare/rehearse.mjs "$tmp/rows.jsonl"
