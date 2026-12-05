-- Xóa đơn nhập (migration 005). Chạy sau 14.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u)::text end, false);
end $$;
create function pg_temp.blocked(q text) returns boolean language plpgsql as $$
declare n bigint;
begin
  begin execute q; get diagnostics n = row_count; exception when others then return true; end;
  return n = 0;
end $$;
create function pg_temp.must(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'OK  %', msg; end $$;

reset role;
create temp table t_ids (k text primary key, v uuid);
grant all on t_ids to authenticated;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); -- owner A

-- 0) Công tắc mặc định TẮT: owner cũng không xóa được; staff không bật được; owner bật được
do $$
declare v_store uuid; v_p uuid; v_i uuid;
begin
  select store_id, id into v_store, v_p from public.products where sku = 'P1';
  perform pg_temp.must(not (select allow_delete_imports from public.stores where id = v_store), 'công tắc xóa đơn nhập mặc định TẮT');
  v_i := public.save_import_order(jsonb_build_object('store_id', v_store, 'exchange_rate_vnd_per_cny', 3500, 'domestic_shipping_cny', 0,
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1, 'unit_price_cny', 5))));
  perform pg_temp.must(pg_temp.blocked(format($q$select public.delete_import_order(%L)$q$, v_i)), 'công tắc tắt: owner cũng không xóa được');
  perform pg_temp.must(exists (select 1 from public.import_orders where id = v_i), 'công tắc tắt: đơn vẫn còn');
  insert into t_ids values ('off', v_i);
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2'); -- staff A
do $$ begin
  perform pg_temp.must(pg_temp.blocked($q$update public.stores set allow_delete_imports = true where id = (select store_id from public.products where sku = 'P1')$q$), 'staff không bật được công tắc xóa');
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); -- owner A
update public.stores set allow_delete_imports = true where id = (select store_id from public.products where sku = 'P1');
do $$ begin
  perform pg_temp.must((select allow_delete_imports from public.stores where id = (select store_id from public.products where sku = 'P1')), 'owner bật được công tắc xóa');
end $$;

-- 1) Đơn đã nhập kho: xóa sẽ hoàn tồn và giá vốn về đúng giá trị trước khi nhập
do $$
declare v_store uuid; v_p uuid; v_i uuid; s0 int; a0 bigint; mv0 int;
begin
  select store_id, id, stock_quantity, avg_cost_vnd into v_store, v_p, s0, a0 from public.products where sku = 'P1';
  select count(*) into mv0 from public.stock_movements where product_id = v_p;
  v_i := public.save_import_order(jsonb_build_object('store_id', v_store, 'exchange_rate_vnd_per_cny', 3500, 'domestic_shipping_cny', 0,
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 4, 'unit_price_cny', 20))));
  perform public.receive_import_order(v_i);
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = s0 + 4, 'đã nhập kho +4');
  insert into t_ids values ('recv', v_i);
  perform public.delete_import_order(v_i);
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = s0, 'xóa đơn đã nhập: tồn về như cũ');
  perform pg_temp.must(abs((select avg_cost_vnd from public.products where id = v_p) - a0) <= 1, 'xóa đơn đã nhập: giá vốn bình quân về như cũ');
  perform pg_temp.must(not exists (select 1 from public.import_orders where id = v_i), 'đơn nhập đã bị xóa');
  perform pg_temp.must(not exists (select 1 from public.import_order_items where import_order_id = v_i), 'dòng hàng đã bị xóa theo');
  perform pg_temp.must((select count(*) from public.stock_movements where product_id = v_p) = mv0 + 2, 'lịch sử kho giữ lại + thêm dòng hoàn nhập');
  perform pg_temp.must(exists (select 1 from public.stock_movements where product_id = v_p and movement_type = 'adjustment' and quantity_delta = -4 and stock_after = s0 and note like 'Xóa đơn nhập%'), 'dòng hoàn nhập có số lượng -4 và tồn sau đúng');
end $$;
reset role;
do $$ begin
  perform pg_temp.must((select count(*) from public.audit_logs where action = 'DELETE_ORDER' and (old_data -> 'items') is not null and jsonb_array_length(old_data -> 'items') = 1) >= 1, 'nhật ký lưu nội dung đơn + dòng hàng');
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');

-- 2) Đơn chưa nhập kho: xóa không đổi tồn
do $$
declare v_store uuid; v_p uuid; v_i uuid; s0 int;
begin
  select store_id, id, stock_quantity into v_store, v_p, s0 from public.products where sku = 'P1';
  v_i := public.save_import_order(jsonb_build_object('store_id', v_store, 'exchange_rate_vnd_per_cny', 3500, 'domestic_shipping_cny', 0,
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 7, 'unit_price_cny', 5))));
  perform public.delete_import_order(v_i);
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = s0, 'xóa đơn chưa nhập: tồn không đổi');
  perform pg_temp.must(not exists (select 1 from public.import_orders where id = v_i), 'đơn chưa nhập đã bị xóa');
end $$;

-- 3) Đơn đã nhập nhưng hàng đã bán/giảm bớt: từ chối, không đổi gì
do $$
declare v_store uuid; v_p uuid; v_i uuid; s0 int;
begin
  select store_id, id into v_store, v_p from public.products where sku = 'P1';
  v_i := public.save_import_order(jsonb_build_object('store_id', v_store, 'exchange_rate_vnd_per_cny', 3500, 'domestic_shipping_cny', 0,
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 5, 'unit_price_cny', 10))));
  perform public.receive_import_order(v_i);
  perform public.adjust_stock(v_p, -(select stock_quantity from public.products where id = v_p) + 2, 'giả lập đã bán');
  select stock_quantity into s0 from public.products where id = v_p;
  perform pg_temp.must(pg_temp.blocked(format($q$select public.delete_import_order(%L)$q$, v_i)), 'tồn không đủ: từ chối xóa');
  perform pg_temp.must(exists (select 1 from public.import_orders where id = v_i), 'tồn không đủ: đơn vẫn còn');
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = s0, 'tồn không đủ: tồn không đổi');
  insert into t_ids values ('kept', v_i);
end $$;

-- 4) Phân quyền
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2'); -- staff A
do $$ begin
  perform pg_temp.must(pg_temp.blocked(format($q$select public.delete_import_order(%L)$q$, (select v from t_ids where k = 'kept'))), 'staff không xóa được đơn nhập');
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3'); -- viewer A
do $$ begin
  perform pg_temp.must(pg_temp.blocked(format($q$select public.delete_import_order(%L)$q$, (select v from t_ids where k = 'kept'))), 'viewer không xóa được đơn nhập');
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1'); -- owner B
do $$ begin
  perform pg_temp.must(pg_temp.blocked(format($q$select public.delete_import_order(%L)$q$, (select v from t_ids where k = 'kept'))), 'owner cửa hàng khác không xóa được');
end $$;
-- 5) Tắt công tắc lại: không xóa được nữa
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); -- owner A
update public.stores set allow_delete_imports = false where id = (select store_id from public.products where sku = 'P1');
do $$ begin
  perform pg_temp.must(pg_temp.blocked(format($q$select public.delete_import_order(%L)$q$, (select v from t_ids where k = 'off'))), 'tắt công tắc lại: owner không xóa được');
end $$;
select pg_temp.as_user(null);
do $$ begin
  perform pg_temp.must(pg_temp.blocked(format($q$select public.delete_import_order(%L)$q$, (select v from t_ids where k = 'kept'))), 'chưa đăng nhập không xóa được');
  perform pg_temp.must(pg_temp.blocked(format($q$delete from public.import_orders where id = %L$q$, (select v from t_ids where k = 'kept'))), 'không xóa thẳng bằng DELETE qua API');
  raise notice 'ALL DELETE-IMPORT TESTS PASSED';
end $$;
