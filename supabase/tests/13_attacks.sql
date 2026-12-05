-- Thử "tấn công": người ngoài, nhân viên, người chỉ xem cố làm điều không được phép. Chạy sau 12.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u)::text end, false);
end $$;
-- true nếu câu lệnh bị chặn: báo lỗi hoặc không tác động dòng nào
create function pg_temp.blocked(q text) returns boolean language plpgsql as $$
declare n bigint;
begin
  begin execute q; get diagnostics n = row_count; exception when others then return true; end;
  return n = 0;
end $$;
create function pg_temp.must(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'SECURITY FAIL: %', msg; end if; raise notice 'OK  %', msg; end $$;

\set A '00000000-0000-0000-0000-00000000000a'
set role authenticated;

-- 1. Người ngoài (đã đăng nhập nhưng không thuộc cửa hàng nào)
select pg_temp.as_user('99999999-9999-9999-9999-999999999999');
do $$ declare t text; n bigint; begin
  foreach t in array array['products','sales_orders','sales_order_items','payments','import_orders','import_order_items','customers','expenses','stock_movements','audit_logs','store_members','stores','suppliers'] loop
    execute format('select count(*) from public.%I', t) into n;
    perform pg_temp.must(n = 0, 'người ngoài không đọc được bảng ' || t);
  end loop;
  perform pg_temp.must(pg_temp.blocked($q$insert into public.products (store_id, sku, name, selling_price_vnd) values ('00000000-0000-0000-0000-00000000000a','HACK','x',1)$q$), 'người ngoài không thêm sản phẩm vào cửa hàng A');
  perform pg_temp.must(pg_temp.blocked($q$insert into public.store_members (store_id, user_id, role) values ('00000000-0000-0000-0000-00000000000a','99999999-9999-9999-9999-999999999999','owner')$q$), 'người ngoài không tự thêm mình làm owner');
  perform pg_temp.must(pg_temp.blocked($q$select public.create_first_store('Cua hang gia')$q$), 'không tạo cửa hàng thứ hai khi đã có cửa hàng');
  perform pg_temp.must(pg_temp.blocked($q$select public.adjust_stock((select id from public.products limit 1), 99, 'hack')$q$), 'người ngoài không chỉnh kho');
  perform pg_temp.must(pg_temp.blocked($q$select public.add_store_member('00000000-0000-0000-0000-00000000000a','owner-b@test','owner')$q$), 'người ngoài không thêm thành viên');
end $$;

-- 2. Chưa đăng nhập (anon / không có uid)
select pg_temp.as_user(null);
do $$ declare n bigint; begin
  select count(*) into n from public.products; perform pg_temp.must(n = 0, 'chưa đăng nhập không đọc được sản phẩm');
  select count(*) into n from public.sales_orders; perform pg_temp.must(n = 0, 'chưa đăng nhập không đọc được đơn hàng');
  perform pg_temp.must(pg_temp.blocked($q$select public.save_sales_order('{}'::jsonb)$q$), 'chưa đăng nhập không tạo đơn');
end $$;

-- 3. Nhân viên (staff của A) cố sửa thẳng các cột nhạy cảm
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
do $$
declare s0 int; c0 bigint; r text; st text;
begin
  select stock_quantity, avg_cost_vnd into s0, c0 from public.products where sku = 'P1';
  perform pg_temp.blocked($q$update public.products set stock_quantity = 99999 where sku = 'P1'$q$);
  perform pg_temp.blocked($q$update public.products set avg_cost_vnd = 1 where sku = 'P1'$q$);
  perform pg_temp.must((select stock_quantity from public.products where sku = 'P1') = s0, 'staff không sửa thẳng tồn kho');
  perform pg_temp.must((select avg_cost_vnd from public.products where sku = 'P1') = c0, 'staff không sửa thẳng giá vốn');
  select delivery_status into st from public.sales_orders where order_code = 'D1';
  perform pg_temp.blocked($q$update public.sales_orders set delivery_status = 'delivered' where order_code = 'D1'$q$);
  perform pg_temp.must((select delivery_status from public.sales_orders where order_code = 'D1') = st, 'staff không tự đổi trạng thái giao hàng');
  perform pg_temp.must(pg_temp.blocked($q$insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, stock_after) select store_id, id, 'adjust', 1000, 1000 from public.products limit 1$q$), 'staff không ghi thẳng lịch sử kho');
  perform pg_temp.must(pg_temp.blocked($q$insert into public.sales_order_items (sales_order_id, product_id, product_name_snapshot, sku_snapshot, quantity, selling_price_vnd) select id, (select id from public.products limit 1), 'x','x',1,1 from public.sales_orders limit 1$q$), 'staff không chèn thẳng dòng hàng');
  perform pg_temp.must(pg_temp.blocked($q$update public.audit_logs set action = 'xoa dau vet'$q$), 'không sửa được nhật ký thao tác');
  perform pg_temp.must(pg_temp.blocked($q$delete from public.audit_logs$q$), 'không xóa được nhật ký thao tác');
  perform pg_temp.must(pg_temp.blocked($q$delete from public.payments$q$), 'staff không xóa được thanh toán');
  perform pg_temp.must(pg_temp.blocked($q$delete from public.sales_orders$q$), 'staff không xóa được đơn hàng');
  perform pg_temp.must(pg_temp.blocked($q$delete from public.products$q$), 'staff không xóa được sản phẩm');
  perform pg_temp.must(pg_temp.blocked($q$update public.store_members set role = 'owner' where user_id = '00000000-0000-0000-0000-0000000000a2'$q$), 'staff không tự nâng quyền owner');
  perform pg_temp.must(pg_temp.blocked($q$insert into public.store_members (store_id, user_id, role) values ('00000000-0000-0000-0000-00000000000a','99999999-9999-9999-9999-999999999999','owner')$q$), 'staff không tự thêm thành viên');
  perform pg_temp.must(pg_temp.blocked($q$update public.stores set allow_oversell = true, name = 'doi ten'$q$), 'staff không đổi cài đặt cửa hàng');
  -- thử bật cờ nội bộ từ phía client
  perform set_config('naw.trusted_rpc', '1', false);
  perform pg_temp.blocked($q$update public.products set stock_quantity = 77777 where sku = 'P1'$q$);
  perform pg_temp.must((select stock_quantity from public.products where sku = 'P1') = s0, 'tự đặt cờ nội bộ cũng không vượt được kiểm soát');
  perform set_config('naw.trusted_rpc', '', false);
end $$;

-- 4. Staff A cố thao tác lên dữ liệu cửa hàng B
do $$ begin
  perform pg_temp.must(pg_temp.blocked($q$update public.products set name = 'hack' where store_id = '00000000-0000-0000-0000-00000000000b'$q$), 'staff A không sửa sản phẩm cửa hàng B');
  perform pg_temp.must(pg_temp.blocked($q$insert into public.customers (store_id, name) values ('00000000-0000-0000-0000-00000000000b','hack')$q$), 'staff A không thêm khách vào cửa hàng B');
end $$;

-- 5. Người chỉ xem
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  perform pg_temp.must(pg_temp.blocked($q$insert into public.customers (store_id, name) values ('00000000-0000-0000-0000-00000000000a','x')$q$), 'viewer không thêm khách');
  perform pg_temp.must(pg_temp.blocked($q$update public.products set name = 'x'$q$), 'viewer không sửa sản phẩm');
  perform pg_temp.must(pg_temp.blocked($q$insert into public.payments (store_id, sales_order_id, amount_vnd) select store_id, id, 1 from public.sales_orders limit 1$q$), 'viewer không ghi thanh toán');
  perform pg_temp.must(pg_temp.blocked($q$select public.adjust_stock((select id from public.products limit 1), 5, 'x')$q$), 'viewer không chỉnh kho');
end $$;
reset role;
\echo ALL ATTACK TESTS PASSED
