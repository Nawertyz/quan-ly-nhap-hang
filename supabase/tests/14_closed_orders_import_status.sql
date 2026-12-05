-- Khóa đơn đã giao/đã hủy (migration 004) và chuyển trạng thái đơn nhập (migration 003). Chạy sau 13.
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
-- đơn đã giao có sẵn từ các test trước
create temp table t_ids as select (select id from public.sales_orders where delivery_status = 'delivered' order by created_at limit 1) as delivered_id;
grant select on t_ids to authenticated;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2'); -- staff của cửa hàng A

do $$
declare d uuid := (select delivered_id from t_ids);
begin
  perform pg_temp.must(d is not null, 'có đơn đã giao để thử');
  perform pg_temp.must(pg_temp.blocked(format($q$update public.sales_orders set delivery_method = 'pickup' where id = %L and delivery_method <> 'pickup'$q$, d)), 'không đổi đơn vị giao của đơn đã giao');
  perform pg_temp.must(pg_temp.blocked(format($q$update public.sales_orders set customer_shipping_fee_vnd = customer_shipping_fee_vnd + 1 where id = %L$q$, d)), 'không đổi phí ship khách trả của đơn đã giao');
  perform pg_temp.must(pg_temp.blocked(format($q$update public.sales_orders set order_date = order_date - 1 where id = %L$q$, d)), 'không đổi ngày của đơn đã giao');
  perform pg_temp.must(pg_temp.blocked(format($q$update public.sales_orders set customer_id = (select id from public.customers where id <> sales_orders.customer_id limit 1) where id = %L$q$, d)), 'không đổi khách của đơn đã giao');
  -- vẫn sửa được thông tin vận chuyển và ghi chú
  update public.sales_orders set notes = 'ghi chú sau giao', tracking_number = 'TRK1' where id = d;
  perform pg_temp.must((select notes from public.sales_orders where id = d) = 'ghi chú sau giao', 'vẫn sửa được ghi chú/mã vận đơn của đơn đã giao');
end $$;

-- Đơn nhập: Đã đặt <-> Đang giao, rồi nhập kho
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); -- owner của A
do $$
declare v_store uuid; v_p uuid; v_i uuid; v_stock0 int;
begin
  select store_id, id, stock_quantity into v_store, v_p, v_stock0 from public.products where sku = 'P1';
  v_i := public.save_import_order(jsonb_build_object('store_id', v_store, 'exchange_rate_vnd_per_cny', 3500, 'domestic_shipping_cny', 0,
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 3, 'unit_price_cny', 10))));
  perform public.set_import_status(v_i, 'shipping');
  perform pg_temp.must((select status from public.import_orders where id = v_i) = 'shipping', 'đơn nhập chuyển sang Đang giao');
  perform public.set_import_status(v_i, 'ordered');
  perform pg_temp.must((select status from public.import_orders where id = v_i) = 'ordered', 'đơn nhập quay lại Đã đặt');
  perform public.set_import_status(v_i, 'shipping');
  perform pg_temp.must(pg_temp.blocked(format($q$select public.set_import_status(%L, 'received')$q$, v_i)), 'không đặt thẳng trạng thái Đã nhập qua set_import_status');
  perform public.receive_import_order(v_i);
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = v_stock0 + 3, 'nhập kho từ Đang giao cộng đúng tồn kho');
  perform pg_temp.must(pg_temp.blocked(format($q$select public.set_import_status(%L, 'ordered')$q$, v_i)), 'đơn đã nhập kho không đổi trạng thái được nữa');
end $$;

-- Cho phép vượt tồn: hủy đơn đã giao chỉ hoàn phần đã thực sự trừ, không làm tồn tăng ảo
reset role;
update public.stores set allow_oversell = true where id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$
declare v_store uuid := '00000000-0000-0000-0000-00000000000a'; v_p uuid; v_s0 int; v_o uuid; v_item uuid; v_o2 uuid;
begin
  select id, stock_quantity into v_p, v_s0 from public.products where sku = 'P1';
  v_o := public.save_sales_order(jsonb_build_object('store_id', v_store, 'customer_name', 'Khách vượt tồn', 'delivery_method', 'pickup',
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', v_s0 + 2, 'selling_price_vnd', 1000))));
  perform public.deliver_sales_order(v_o);
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = 0, 'giao vượt tồn: tồn về 0, không âm');
  perform public.cancel_sales_order(v_o, 'thử');
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = v_s0, 'hủy đơn vượt tồn chỉ hoàn phần đã trừ (không tăng ảo +2)');

  -- trả hàng một phần cũng không hoàn quá số đã trừ
  v_o2 := public.save_sales_order(jsonb_build_object('store_id', v_store, 'customer_name', 'Khách vượt tồn 2', 'delivery_method', 'pickup',
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', v_s0 + 2, 'selling_price_vnd', 1000))));
  perform public.deliver_sales_order(v_o2);
  select id into v_item from public.sales_order_items where sales_order_id = v_o2;
  perform public.return_sales_items(v_o2, jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', v_s0 + 2)), 'trả hết');
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = v_s0, 'trả hàng đơn vượt tồn chỉ hoàn phần đã trừ');
end $$;
reset role;
do $$ begin raise notice 'ALL CLOSED-ORDER / IMPORT-STATUS TESTS PASSED'; end $$;
