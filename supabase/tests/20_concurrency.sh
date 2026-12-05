#!/usr/bin/env bash
# Kiểm thử "hai thiết bị cùng thao tác": nhiều phiên giao đồng thời cho 2 đơn cạnh tranh 1 sản phẩm tồn 1.
# Dùng PostgreSQL thường (xem README mục Kiểm thử). Biến: PGHOST PGPORT PGUSER.
set -euo pipefail
cd "$(dirname "$0")/../.."
dropdb --if-exists naw_conc >/dev/null 2>&1 || true
createdb naw_conc
psql -d naw_conc -q -v ON_ERROR_STOP=1 -f supabase/tests/00_stubs.sql -f supabase/migrations/001_initial_schema.sql >/dev/null
U=00000000-0000-0000-0000-0000000000c1
psql -d naw_conc -q -v ON_ERROR_STOP=1 >/dev/null <<SQL
insert into auth.users(id,email) values ('$U','c@test');
insert into public.stores(id,name) values ('00000000-0000-0000-0000-0000000000cc','C');
insert into public.store_members values ('00000000-0000-0000-0000-0000000000cc','$U','owner',now());
insert into public.products(store_id,sku,name,selling_price_vnd) values ('00000000-0000-0000-0000-0000000000cc','X','X',1000);
insert into public.customers(store_id,name) values ('00000000-0000-0000-0000-0000000000cc','K');
select set_config('request.jwt.claim.sub','$U',false);
do \$\$ declare st uuid := '00000000-0000-0000-0000-0000000000cc'; p uuid; c uuid; i uuid; begin
  select id into p from products; select id into c from customers;
  i := public.save_import_order(jsonb_build_object('store_id',st,'exchange_rate_vnd_per_cny',3500,'items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1,'unit_price_cny',10))));
  perform public.receive_import_order(i);
  perform public.save_sales_order(jsonb_build_object('store_id',st,'order_code','A','customer_id',c,'delivery_method','pickup','items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1,'selling_price_vnd',1000))));
  perform public.save_sales_order(jsonb_build_object('store_id',st,'order_code','B','customer_id',c,'delivery_method','pickup','items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1,'selling_price_vnd',1000))));
end \$\$;
SQL
deliver() { psql -d naw_conc -q -c "select set_config('request.jwt.claim.sub','$U',false)" -c "select public.deliver_sales_order(id) from sales_orders where order_code='$1'" >/dev/null 2>&1 || true; }
deliver A & deliver B & deliver A & deliver B & wait
STOCK=$(psql -d naw_conc -Atc "select stock_quantity from products")
SALES=$(psql -d naw_conc -Atc "select count(*) from stock_movements where movement_type='sale'")
DELIVERED=$(psql -d naw_conc -Atc "select count(*) from sales_orders where delivery_status='delivered'")
echo "tồn=$STOCK, bản ghi bán=$SALES, đơn đã giao=$DELIVERED"
[ "$STOCK" = "0" ] && [ "$SALES" = "1" ] && [ "$DELIVERED" = "1" ] && echo "CONCURRENCY OK: chỉ một đơn thắng, tồn không âm, không trừ trùng" || { echo "CONCURRENCY FAIL"; exit 1; }
dropdb naw_conc
