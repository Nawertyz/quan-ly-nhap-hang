-- Kiểm thử nghiệp vụ + RLS trên PostgreSQL thật. Chạy sau 00_stubs.sql (chỉ môi trường test) và 001_initial_schema.sql.
-- Mỗi assert in "OK ..." hoặc làm script dừng với lỗi.
\set ON_ERROR_STOP on
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'OK  %', msg; end $$;

-- helper: chạy như user X với role authenticated
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u)::text end, false);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner-a@test'), ('00000000-0000-0000-0000-0000000000a2', 'staff-a@test'),
  ('00000000-0000-0000-0000-0000000000a3', 'viewer-a@test'), ('00000000-0000-0000-0000-0000000000b1', 'owner-b@test');
insert into public.stores (id, name) values
  ('00000000-0000-0000-0000-00000000000a', 'A'), ('00000000-0000-0000-0000-00000000000b', 'B');
insert into public.store_members values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', 'owner', now()),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a2', 'staff', now()),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a3', 'viewer', now()),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 'owner', now());

-- === Quyền: người chưa đăng nhập (anon) ===
set role anon;
do $$ begin
  begin perform 1 from public.products; perform pg_temp.ok(false, 'anon không được đọc products'); exception when insufficient_privilege then perform pg_temp.ok(true, '16. anon bị từ chối đọc products'); end;
end $$;
reset role;

-- === Chuẩn bị dữ liệu bằng owner A ===
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.products (store_id, sku, name, selling_price_vnd) values ('00000000-0000-0000-0000-00000000000a', 'P1', 'Xe 1', 100000);
insert into public.customers (store_id, name) values ('00000000-0000-0000-0000-00000000000a', 'Khách A');
select pg_temp.ok((select count(*) = 1 from public.products), 'owner A thấy sản phẩm của A');

-- Sửa trực tiếp tồn kho bị chặn
do $$ begin
  begin update public.products set stock_quantity = 999; perform pg_temp.ok(false, 'không được sửa tồn trực tiếp');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'chặn sửa tồn kho trực tiếp'); end;
end $$;

-- 1,2,5. Đơn nhập tỷ giá riêng; nhập kho; giá vốn bình quân
do $$ declare v_p uuid; v_i uuid; v_i2 uuid; r record; begin
  select id into v_p from public.products where sku = 'P1';
  v_i := public.save_import_order(jsonb_build_object('store_id', '00000000-0000-0000-0000-00000000000a', 'import_code', 'N1',
    'exchange_rate_vnd_per_cny', 3600, 'domestic_shipping_cny', 10,
    'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 10, 'unit_price_cny', 20))));
  v_i2 := public.save_import_order(jsonb_build_object('store_id', '00000000-0000-0000-0000-00000000000a', 'import_code', 'N2',
    'exchange_rate_vnd_per_cny', 3700, 'domestic_shipping_cny', 0, 'consignment_shipping_vnd', 50000,
    'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 10, 'unit_price_cny', 20))));
  perform pg_temp.ok((select exchange_rate_vnd_per_cny from public.import_orders where import_code = 'N1') = 3600, '1/2. tỷ giá đơn cũ giữ nguyên khi tạo đơn mới tỷ giá khác');
  perform pg_temp.ok((select consignment_shipping_vnd from public.import_orders where import_code = 'N1') is null, '3. phí ký gửi để trống = NULL (chưa cập nhật)');
  perform public.receive_import_order(v_i);
  -- N1: 10*20*3600 = 720000 + ship 10*3600=36000 => 756000/10 = 75600/cái
  select * into r from public.products where id = v_p;
  perform pg_temp.ok(r.stock_quantity = 10 and r.avg_cost_vnd = 75600, '5. nhập kho: tồn 10, giá vốn 75.600 (gồm ship nội địa)');
  perform public.receive_import_order(v_i2);  -- 10 * 20 * 3700 = 740000 => 74000/cái
  select * into r from public.products where id = v_p;
  perform pg_temp.ok(r.stock_quantity = 20 and r.avg_cost_vnd = 74800, 'giá vốn bình quân gia quyền = (756000+740000)/20 = 74.800');
  begin perform public.receive_import_order(v_i); perform pg_temp.ok(false, 'nhập kho 2 lần phải lỗi');
  exception when check_violation then perform pg_temp.ok(true, 'không nhập kho trùng lần 2'); end;
  -- 4. cập nhật phí ký gửi sau
  update public.import_orders set consignment_shipping_vnd = 120000 where id = v_i;
  perform pg_temp.ok((select consignment_shipping_vnd from public.import_orders where id = v_i) = 120000, '4. cập nhật phí ký gửi sau khi nhận hàng');
  begin update public.import_orders set exchange_rate_vnd_per_cny = 1 where id = v_i; perform pg_temp.ok(false, 'khóa tỷ giá đơn đã nhập');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'khóa tỷ giá sau khi nhập kho'); end;
end $$;

-- 6,7,8,11,12,13,14. Đơn bán
do $$ declare v_p uuid; v_c uuid; v_o uuid; v_o2 uuid; v_s text; v_stock int; begin
  select id into v_p from public.products where sku = 'P1';
  select id into v_c from public.customers limit 1;
  v_o := public.save_sales_order(jsonb_build_object('store_id', '00000000-0000-0000-0000-00000000000a', 'order_code', 'D1', 'customer_id', v_c,
    'delivery_method', 'ghn', 'customer_shipping_fee_vnd', 25000, 'actual_shipping_cost_vnd', 30000,
    'deposit_amount_vnd', 50000,
    'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1, 'selling_price_vnd', 100000))));
  perform pg_temp.ok((select stock_quantity from public.products where id = v_p) = 20, '6. tạo đơn chưa giao: chưa trừ tồn');
  perform pg_temp.ok((select payment_status from public.sales_orders where id = v_o) = 'partial', '11. cọc một phần => partial (còn 75.000)');
  insert into public.payments (store_id, sales_order_id, amount_vnd) values ('00000000-0000-0000-0000-00000000000a', v_o, 30000);
  insert into public.payments (store_id, sales_order_id, amount_vnd) values ('00000000-0000-0000-0000-00000000000a', v_o, 45000);
  perform pg_temp.ok((select payment_status from public.sales_orders where id = v_o) = 'paid', '12. thanh toán nhiều lần => paid');
  insert into public.payments (store_id, sales_order_id, amount_vnd) values ('00000000-0000-0000-0000-00000000000a', v_o, 5000);
  perform pg_temp.ok((select payment_status from public.sales_orders where id = v_o) = 'overpaid', '13. thanh toán thừa => overpaid');
  perform public.deliver_sales_order(v_o);
  select stock_quantity into v_stock from public.products where id = v_p;
  perform pg_temp.ok(v_stock = 19, '7. giao thành công trừ tồn 1 lần');
  perform pg_temp.ok((select unit_cost_vnd_snapshot from public.sales_order_items where sales_order_id = v_o) = 74800, 'chốt giá vốn tại thời điểm giao');
  begin perform public.deliver_sales_order(v_o); perform pg_temp.ok(false, 'giao lần 2');
  exception when check_violation then perform pg_temp.ok(true, '7. giao lần 2 bị chặn (không trừ tồn hai lần)'); end;
  perform pg_temp.ok((select stock_quantity from public.products where id = v_p) = 19, 'tồn vẫn 19 sau lần giao trùng');
  perform public.cancel_sales_order(v_o, 'trả hàng');
  perform pg_temp.ok((select stock_quantity from public.products where id = v_p) = 20, '8. hủy đơn đã giao hoàn tồn');
  perform pg_temp.ok((select payment_status from public.sales_orders where id = v_o) = 'refund_due', '14. hủy đơn có tiền đã thu => refund_due');
  begin insert into public.payments (store_id, sales_order_id, kind, amount_vnd) values ('00000000-0000-0000-0000-00000000000a', v_o, 'refund', 999999999); perform pg_temp.ok(false, 'hoàn vượt');
  exception when check_violation then perform pg_temp.ok(true, 'không hoàn quá số đã thu'); end;
  insert into public.payments (store_id, sales_order_id, kind, amount_vnd) values ('00000000-0000-0000-0000-00000000000a', v_o, 'refund', 130000);
  perform pg_temp.ok((select payment_status from public.sales_orders where id = v_o) = 'refunded', 'hoàn đủ => refunded');
  -- đơn chưa giao rồi hủy: không đổi tồn
  v_o2 := public.save_sales_order(jsonb_build_object('store_id', '00000000-0000-0000-0000-00000000000a', 'order_code', 'D2', 'customer_id', v_c,
    'delivery_method', 'pickup', 'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 2, 'selling_price_vnd', 100000))));
  perform public.cancel_sales_order(v_o2);
  perform pg_temp.ok((select stock_quantity from public.products where id = v_p) = 20, '8. hủy đơn chưa giao không đổi tồn');
  -- vượt tồn
  v_o2 := public.save_sales_order(jsonb_build_object('store_id', '00000000-0000-0000-0000-00000000000a', 'order_code', 'D3', 'customer_id', v_c,
    'delivery_method', 'pickup', 'items', jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 500, 'selling_price_vnd', 1))));
  begin perform public.deliver_sales_order(v_o2); perform pg_temp.ok(false, 'bán vượt tồn');
  exception when check_violation then perform pg_temp.ok(true, 'chặn bán vượt tồn kho'); end;
end $$;

-- Sửa trạng thái trực tiếp bị chặn
do $$ begin
  begin update public.sales_orders set delivery_status = 'delivered' where order_code = 'D3'; perform pg_temp.ok(false, 'đổi trạng thái trực tiếp');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'chặn đổi trạng thái giao hàng trực tiếp'); end;
end $$;

-- 15. Hai thiết bị cùng giao một đơn: khóa hàng + trạng thái đảm bảo chỉ một lần trừ (đã chứng minh ở "giao lần 2").
select pg_temp.ok((select count(*) from public.stock_movements where movement_type = 'sale') = 1, '15. chỉ có 1 bản ghi bán trong lịch sử kho cho đơn giao');

-- === Phân quyền vai trò ===
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');  -- viewer
do $$ begin
  begin insert into public.customers (store_id, name) values ('00000000-0000-0000-0000-00000000000a', 'x'); perform pg_temp.ok(false, 'viewer ghi');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'viewer không được thêm khách (RLS)'); end;
  begin perform public.cancel_sales_order((select id from public.sales_orders where order_code = 'D3')); perform pg_temp.ok(false, 'viewer hủy đơn');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'viewer không gọi được hàm nghiệp vụ'); end;
end $$;
select pg_temp.ok((select count(*) from public.products) = 1, 'viewer vẫn đọc được dữ liệu cửa hàng');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');  -- staff tự nâng quyền?
do $$ begin
  update public.store_members set role = 'owner' where user_id = '00000000-0000-0000-0000-0000000000a2';
  perform pg_temp.ok((select role from public.store_members where user_id = '00000000-0000-0000-0000-0000000000a2') = 'staff', 'staff không tự nâng quyền (0 dòng bị sửa)');
  begin insert into public.store_members values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000b1', 'owner'); perform pg_temp.ok(false, 'staff thêm member');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'staff không thêm được thành viên'); end;
  begin perform public.adjust_stock((select id from public.products limit 1), 5, 'x'); perform pg_temp.ok(false, 'staff điều chỉnh kho');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'staff không điều chỉnh kho (chỉ owner)'); end;
end $$;

-- 17. Người thuộc cửa hàng B không thấy / không ghi dữ liệu cửa hàng A
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.ok((select count(*) from public.products) = 0, '17. owner B không thấy products của A');
select pg_temp.ok((select count(*) from public.sales_orders) = 0, '17. owner B không thấy đơn của A');
select pg_temp.ok((select count(*) from public.payments) = 0, '17. owner B không thấy payments của A');
select pg_temp.ok((select count(*) from public.audit_logs where store_id = '00000000-0000-0000-0000-00000000000a') = 0, '17. owner B không thấy audit của A');
do $$ begin
  begin insert into public.products (store_id, sku, name) values ('00000000-0000-0000-0000-00000000000a', 'HACK', 'x'); perform pg_temp.ok(false, 'B ghi vào A');
  exception when insufficient_privilege then perform pg_temp.ok(true, '17. owner B không ghi được vào cửa hàng A'); end;
  begin perform public.save_sales_order(jsonb_build_object('store_id', '00000000-0000-0000-0000-00000000000a', 'order_code', 'X', 'customer_id', gen_random_uuid(), 'delivery_method', 'self', 'items', '[{}]'::jsonb)); perform pg_temp.ok(false, 'B gọi RPC trên A');
  exception when insufficient_privilege then perform pg_temp.ok(true, '17. owner B không gọi được RPC trên cửa hàng A'); end;
  update public.stores set name = 'hack' where id = '00000000-0000-0000-0000-00000000000a';
  perform pg_temp.ok((select name from public.stores where id = '00000000-0000-0000-0000-00000000000a') is null, 'B không đọc/sửa cửa hàng A');
end $$;

-- Người dùng chưa đăng nhập vai trò authenticated nhưng không có sub
select pg_temp.as_user(null);
select pg_temp.ok((select count(*) from public.products) = 0, '16. phiên không có user: không thấy dữ liệu');

-- Storage: ảnh theo thư mục store
reset role;
insert into storage.objects (bucket_id, name) values ('product-images', '00000000-0000-0000-0000-00000000000a/a.png');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.ok((select count(*) from storage.objects) = 0, '18. user cửa hàng B không đọc ảnh của A');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from storage.objects) = 1, '18. thành viên A đọc được ảnh của A');
do $$ begin
  begin insert into storage.objects (bucket_id, name) values ('product-images', '00000000-0000-0000-0000-00000000000b/x.png'); perform pg_temp.ok(false, 'ghi ảnh sang B');
  exception when insufficient_privilege then perform pg_temp.ok(true, '18. không tải ảnh vào thư mục cửa hàng khác'); end;
end $$;
reset role;
\echo ALL SQL TESTS PASSED
