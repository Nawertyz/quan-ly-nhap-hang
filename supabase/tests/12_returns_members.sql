-- Trả hàng một phần + thêm thành viên. Chạy sau 10/11 (dùng dữ liệu của chúng).
\set ON_ERROR_STOP on
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'OK  %', msg; end $$;
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u)::text end, false);
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ declare st uuid := '00000000-0000-0000-0000-00000000000a'; v_p uuid; v_c uuid; v_o uuid; v_item uuid; v_stock int; begin
  select id into v_p from public.products where sku = 'P1'; select id into v_c from public.customers limit 1;
  v_o := public.save_sales_order(jsonb_build_object('store_id', st, 'customer_id', v_c, 'delivery_method', 'pickup',
    'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 3, 'selling_price_vnd', 100000))));
  insert into public.payments (store_id, sales_order_id, amount_vnd) values (st, v_o, 300000);
  perform public.deliver_sales_order(v_o);
  select stock_quantity into v_stock from public.products where id = v_p;
  select id into v_item from public.sales_order_items where sales_order_id = v_o;
  perform public.return_sales_items(v_o, jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)), 'hỏng');
  perform pg_temp.ok((select stock_quantity from public.products where id = v_p) = v_stock + 1, 'trả 1 món: tồn kho +1');
  perform pg_temp.ok((select returned_quantity from public.sales_order_items where id = v_item) = 1, 'ghi nhận số lượng đã trả');
  perform pg_temp.ok((select payment_status from public.sales_orders where id = v_o) = 'overpaid', 'sau trả hàng khách đã trả dư => overpaid (cần hoàn 100.000)');
  insert into public.payments (store_id, sales_order_id, kind, amount_vnd) values (st, v_o, 'refund', 100000);
  perform pg_temp.ok((select payment_status from public.sales_orders where id = v_o) = 'paid', 'hoàn tiền xong => paid');
  begin perform public.return_sales_items(v_o, jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 5))); perform pg_temp.ok(false, 'trả quá');
  exception when check_violation then perform pg_temp.ok(true, 'không trả quá số lượng đã mua'); end;
  -- đơn chưa giao không trả được
  v_o := public.save_sales_order(jsonb_build_object('store_id', st, 'customer_id', v_c, 'delivery_method', 'pickup',
    'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1, 'selling_price_vnd', 1))));
  begin perform public.return_sales_items(v_o, jsonb_build_array(jsonb_build_object('item_id', (select id from public.sales_order_items where sales_order_id = v_o), 'quantity', 1))); perform pg_temp.ok(false, 'trả đơn chưa giao');
  exception when check_violation then perform pg_temp.ok(true, 'đơn chưa giao không trả hàng được'); end;
end $$;
-- viewer không trả hàng được
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  begin perform public.return_sales_items((select id from public.sales_orders where order_code = 'D1'), '[{"item_id":"00000000-0000-0000-0000-000000000000","quantity":1}]'::jsonb); perform pg_temp.ok(false, 'viewer trả hàng');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'viewer không trả hàng được'); end;
end $$;
-- thành viên: owner thêm theo email, staff không được
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
do $$ begin
  begin perform public.add_store_member('00000000-0000-0000-0000-00000000000a', 'owner-b@test', 'staff'); perform pg_temp.ok(false, 'staff thêm member');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'staff không thêm được thành viên'); end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  begin perform public.add_store_member('00000000-0000-0000-0000-00000000000a', 'khong-co@test', 'staff'); perform pg_temp.ok(false, 'email không tồn tại');
  exception when no_data_found then perform pg_temp.ok(true, 'email chưa có tài khoản => báo lỗi rõ ràng'); end;
  perform public.add_store_member('00000000-0000-0000-0000-00000000000a', 'owner-b@test', 'viewer');
  perform pg_temp.ok((select role from public.store_members where user_id = '00000000-0000-0000-0000-0000000000b1' and store_id = '00000000-0000-0000-0000-00000000000a') = 'viewer', 'owner thêm thành viên theo email');
  -- cửa hàng B vẫn không bị ảnh hưởng: owner A không thêm được vào B
  begin perform public.add_store_member('00000000-0000-0000-0000-00000000000b', 'staff-a@test', 'owner'); perform pg_temp.ok(false, 'owner A thêm vào B');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'owner A không thêm thành viên vào cửa hàng B'); end;
end $$;
do $$ begin
  begin perform public.remove_store_member('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1'); perform pg_temp.ok(false, 'tự gỡ');
  exception when check_violation then perform pg_temp.ok(true, 'không tự gỡ chính mình'); end;
  perform public.remove_store_member('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.ok(not exists (select 1 from public.store_members where user_id = '00000000-0000-0000-0000-0000000000b1' and store_id = '00000000-0000-0000-0000-00000000000a'), 'owner gỡ được thành viên');
end $$;
reset role;
\echo ALL RETURN/MEMBER TESTS PASSED
