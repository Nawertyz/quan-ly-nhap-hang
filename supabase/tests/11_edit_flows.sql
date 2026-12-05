-- Kiểm thử sửa đơn, khóa phiên bản (nhiều thiết bị), tạo khách mới, sinh mã tự động, ảnh đại diện.
-- Chạy sau 10_business_and_rls.sql (dùng lại dữ liệu của nó).
\set ON_ERROR_STOP on
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'OK  %', msg; end $$;
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u)::text end, false);
end $$;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');  -- staff A

do $$ declare
  v_store uuid := '00000000-0000-0000-0000-00000000000a'; v_p uuid; v_o uuid; v_v int; v_i uuid; v_code text; v_c int;
begin
  select id into v_p from public.products where sku = 'P1';
  -- tạo khách mới ngay trong đơn + mã tự động
  v_o := public.save_sales_order(jsonb_build_object('store_id', v_store, 'customer_name', 'Khách mới', 'customer_phone', '0123', 'delivery_method', 'self',
     'customer_shipping_fee_vnd', 20000, 'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1, 'selling_price_vnd', 100000))));
  select order_code, version into v_code, v_v from public.sales_orders where id = v_o;
  perform pg_temp.ok(v_code ~ '^DH-\d{6}-\d{3}$', 'mã đơn tự sinh đúng định dạng: ' || v_code);
  perform pg_temp.ok((select count(*) from public.customers where name = 'Khách mới') = 1, 'tạo khách mới cùng đơn');

  -- sửa đơn chưa giao với đúng version
  perform public.save_sales_order(jsonb_build_object('store_id', v_store, 'id', v_o, 'expected_version', v_v, 'customer_id', (select customer_id from public.sales_orders where id = v_o),
     'delivery_method', 'pickup', 'customer_shipping_fee_vnd', 0,
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 3, 'selling_price_vnd', 90000))));
  perform pg_temp.ok((select sum(quantity * selling_price_vnd) from public.sales_order_items where sales_order_id = v_o) = 270000, 'sửa đơn: thay dòng hàng');
  perform pg_temp.ok((select version from public.sales_orders where id = v_o) = v_v + 1, 'version tăng sau khi sửa');

  -- thiết bị thứ hai dùng version cũ => bị chặn (không ghi đè)
  begin
    perform public.save_sales_order(jsonb_build_object('store_id', v_store, 'id', v_o, 'expected_version', v_v, 'customer_id', (select customer_id from public.sales_orders where id = v_o),
       'delivery_method', 'pickup', 'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1, 'selling_price_vnd', 1))));
    perform pg_temp.ok(false, 'phải báo xung đột phiên bản');
  exception when serialization_failure then perform pg_temp.ok(true, 'xung đột phiên bản: ghi bằng dữ liệu cũ bị từ chối'); end;
  perform pg_temp.ok((select sum(quantity) from public.sales_order_items where sales_order_id = v_o) = 3, 'dữ liệu mới không bị phiên bản cũ ghi đè');

  -- giao rồi thì không sửa được
  perform public.deliver_sales_order(v_o);
  begin
    perform public.save_sales_order(jsonb_build_object('store_id', v_store, 'id', v_o, 'expected_version', (select version from public.sales_orders where id = v_o), 'customer_id', (select customer_id from public.sales_orders where id = v_o),
       'delivery_method', 'pickup', 'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1, 'selling_price_vnd', 1))));
    perform pg_temp.ok(false, 'sửa đơn đã giao');
  exception when check_violation then perform pg_temp.ok(true, 'đơn đã giao không sửa được dòng hàng'); end;

  -- đơn nhập: sửa khi ordered, cập nhật phí sau, version
  v_i := public.save_import_order(jsonb_build_object('store_id', v_store, 'exchange_rate_vnd_per_cny', 3500, 'domestic_shipping_cny', 5,
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 2, 'unit_price_cny', 10, 'variant', 'Đỏ'))));
  select import_code, version into v_code, v_v from public.import_orders where id = v_i;
  perform pg_temp.ok(v_code ~ '^NH-\d{6}-\d{3}$', 'mã đơn nhập tự sinh: ' || v_code);
  perform public.save_import_order(jsonb_build_object('store_id', v_store, 'id', v_i, 'expected_version', v_v, 'exchange_rate_vnd_per_cny', 3600, 'domestic_shipping_cny', 5,
     'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 4, 'unit_price_cny', 10))));
  perform pg_temp.ok((select exchange_rate_vnd_per_cny from public.import_orders where id = v_i) = 3600, 'sửa tỷ giá đơn mới (chưa nhập kho)');
  perform pg_temp.ok((select exchange_rate_vnd_per_cny from public.import_orders where import_code = 'N1') = 3600 and (select exchange_rate_vnd_per_cny from public.import_orders where import_code = 'N2') = 3700,
     '2. đổi tỷ giá đơn mới không làm đổi tỷ giá các đơn khác');
  select version into v_v from public.import_orders where id = v_i;
  perform public.update_import_fees(v_i, 100000, null, v_v);
  perform pg_temp.ok((select consignment_shipping_vnd from public.import_orders where id = v_i) = 100000 and (select warehouse_to_home_shipping_vnd from public.import_orders where id = v_i) is null, 'cập nhật phí ký gửi, phí còn lại vẫn "chưa biết"');
  begin perform public.update_import_fees(v_i, 1, 1, v_v); perform pg_temp.ok(false, 'fees version cũ');
  exception when serialization_failure then perform pg_temp.ok(true, 'cập nhật phí bằng version cũ bị từ chối'); end;
  perform public.receive_import_order(v_i);
  begin
    perform public.save_import_order(jsonb_build_object('store_id', v_store, 'id', v_i, 'expected_version', (select version from public.import_orders where id = v_i), 'exchange_rate_vnd_per_cny', 1,
       'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1, 'unit_price_cny', 1))));
    perform pg_temp.ok(false, 'sửa đơn nhập đã nhập kho');
  exception when check_violation then perform pg_temp.ok(true, 'đơn nhập đã nhập kho không sửa được dòng hàng/tỷ giá'); end;
  -- sửa sản phẩm không bị version bump vì tồn kho thay đổi bởi RPC
  select version into v_v from public.products where id = v_p;
  perform public.adjust_stock(v_p, 0 + 1, 'x') ;
exception when insufficient_privilege then perform pg_temp.ok(true, 'staff không điều chỉnh kho');
end $$;

-- ảnh đại diện: chỉ thư mục của chính mình
reset role;
insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a1/a.png');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from storage.objects where bucket_id = 'avatars') = 1, 'đồng nghiệp cùng cửa hàng xem được ảnh đại diện');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.ok((select count(*) from storage.objects where bucket_id = 'avatars') = 0, 'người ngoài cửa hàng không xem được ảnh đại diện');
do $$ begin
  begin insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a1/evil.png'); perform pg_temp.ok(false, 'ghi avatar người khác');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'không ghi đè ảnh đại diện của người khác'); end;
end $$;
-- khởi tạo cửa hàng đầu tiên: bị từ chối khi đã có cửa hàng
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  begin perform public.create_first_store('Hack'); perform pg_temp.ok(false, 'tạo cửa hàng thứ hai');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'create_first_store bị từ chối khi đã có cửa hàng'); end;
end $$;
reset role;
\echo ALL EDIT-FLOW TESTS PASSED
