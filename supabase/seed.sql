-- =============================================================================
-- NAW STORE - seed.sql  (DỮ LIỆU DEMO - KHÔNG chạy tự động, KHÔNG dùng cho production)
-- Tạo một cửa hàng riêng "Naw Store (DEMO)" cờ is_demo = true để xem thử giao diện.
-- Cách dùng: sửa v_email thành email của user đã tồn tại trong Authentication > Users,
-- rồi chạy file trong SQL Editor. Dữ liệu demo nằm trong cửa hàng riêng, tách khỏi cửa hàng thật.
-- Dữ liệu đi qua đúng các hàm nghiệp vụ (nhập kho, giao hàng...) nên số liệu nhất quán.
-- =============================================================================
do $$
declare
  v_email text := 'doi-thanh-email-cua-ban@example.com';   -- <<< SỬA DÒNG NÀY
  v_user uuid;
  v_store uuid;
  p_ae86 uuid; p_civic uuid; p_huracan uuid;
  v_imp uuid; v_c1 uuid; v_c2 uuid; v_o uuid;
begin
  select id into v_user from auth.users where email = v_email;
  if v_user is null then
    raise exception 'Không tìm thấy user với email %. Hãy tạo user trong Supabase Auth trước rồi sửa v_email.', v_email;
  end if;
  -- giả lập phiên của user này để các hàm nghiệp vụ kiểm tra quyền đúng như thực tế
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_user)::text, true);

  insert into public.stores (name, is_demo) values ('Naw Store (DEMO)', true) returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_user, 'owner');

  insert into public.products (store_id, sku, name, category, selling_price_vnd, low_stock_threshold, reference_price_cny)
    values (v_store, 'AE86-TRUENO', 'Toyota AE86 Trueno', 'Mô hình xe', 350000, 2, 45) returning id into p_ae86;
  insert into public.products (store_id, sku, name, category, selling_price_vnd, low_stock_threshold, reference_price_cny)
    values (v_store, 'CIVIC-TYPER', 'Honda Civic Type R', 'Mô hình xe', 420000, 2, 55) returning id into p_civic;
  insert into public.products (store_id, sku, name, category, selling_price_vnd, low_stock_threshold, reference_price_cny)
    values (v_store, 'HURACAN', 'Lamborghini Huracan', 'Mô hình xe', 690000, 2, 98) returning id into p_huracan;

  -- Đơn nhập mẫu: tỷ giá riêng 3.650, ship nội địa 20 CNY, phí ký gửi 150.000đ, ship kho về nhà CHƯA cập nhật
  v_imp := public.save_import_order(jsonb_build_object(
    'store_id', v_store, 'import_code', 'NH-DEMO-001', 'supplier_name', 'Shop Taobao Demo',
    'ordered_at', current_date - 20, 'exchange_rate_vnd_per_cny', 3650, 'domestic_shipping_cny', 20,
    'consignment_shipping_vnd', 150000,
    'items', jsonb_build_array(
      jsonb_build_object('product_id', p_ae86, 'quantity', 6, 'unit_price_cny', 45),
      jsonb_build_object('product_id', p_civic, 'quantity', 4, 'unit_price_cny', 55),
      jsonb_build_object('product_id', p_huracan, 'quantity', 3, 'unit_price_cny', 98))));
  perform public.receive_import_order(v_imp);

  insert into public.customers (store_id, name, phone, address) values (v_store, 'Nguyễn Minh Anh', '0900000001', 'Cầu Giấy, Hà Nội') returning id into v_c1;
  insert into public.customers (store_id, name, phone, address) values (v_store, 'Trần Quốc Bảo', '0900000002', 'Thanh Xuân, Hà Nội') returning id into v_c2;

  -- Đơn 1: thuê GHN. Tiền hàng 350.000, ship khách trả 25.000, cọc 100.000, ship thực tế 30.000 -> đã giao
  v_o := public.save_sales_order(jsonb_build_object(
    'store_id', v_store, 'order_code', 'DH-DEMO-001', 'customer_id', v_c1, 'order_date', current_date - 5,
    'delivery_method', 'ghn', 'carrier_name', 'Giao Hàng Nhanh', 'tracking_number', 'GHNDEMO001',
    'customer_shipping_fee_vnd', 25000, 'actual_shipping_cost_vnd', 30000,
    'deposit_amount_vnd', 100000, 'deposit_method', 'transfer',
    'items', jsonb_build_array(jsonb_build_object('product_id', p_ae86, 'quantity', 1, 'selling_price_vnd', 350000))));
  perform public.deliver_sales_order(v_o);
  insert into public.payments (store_id, sales_order_id, amount_vnd, payment_method, note) values (v_store, v_o, 275000, 'cash', 'Thanh toán khi nhận hàng');

  -- Đơn 2: tự đi ship (phí 25.000 là doanh thu giao hàng của cửa hàng), chưa giao, cọc 50.000
  v_o := public.save_sales_order(jsonb_build_object(
    'store_id', v_store, 'order_code', 'DH-DEMO-002', 'customer_id', v_c2, 'order_date', current_date - 1,
    'delivery_method', 'self', 'customer_shipping_fee_vnd', 25000, 'actual_shipping_cost_vnd', 10000,
    'deposit_amount_vnd', 50000, 'deposit_method', 'cash',
    'items', jsonb_build_array(jsonb_build_object('product_id', p_civic, 'quantity', 1, 'selling_price_vnd', 420000))));

  -- Đơn 3: khách tự đến lấy, đã giao, thanh toán đủ
  v_o := public.save_sales_order(jsonb_build_object(
    'store_id', v_store, 'order_code', 'DH-DEMO-003', 'customer_id', v_c1, 'order_date', current_date,
    'delivery_method', 'pickup',
    'items', jsonb_build_array(jsonb_build_object('product_id', p_huracan, 'quantity', 1, 'selling_price_vnd', 690000))));
  insert into public.payments (store_id, sales_order_id, amount_vnd, payment_method) values (v_store, v_o, 690000, 'cash');
  perform public.deliver_sales_order(v_o);

  -- Đơn 4: đã hủy, khách đã cọc 80.000 -> còn khoản cần hoàn
  v_o := public.save_sales_order(jsonb_build_object(
    'store_id', v_store, 'order_code', 'DH-DEMO-004', 'customer_id', v_c2, 'order_date', current_date - 2,
    'delivery_method', 'ghtk', 'carrier_name', 'Giao Hàng Tiết Kiệm', 'customer_shipping_fee_vnd', 30000,
    'deposit_amount_vnd', 80000, 'deposit_method', 'transfer',
    'items', jsonb_build_array(jsonb_build_object('product_id', p_ae86, 'quantity', 1, 'selling_price_vnd', 350000))));
  perform public.cancel_sales_order(v_o, 'Khách đổi ý (demo)');

  insert into public.expenses (store_id, category, amount_vnd, expense_date, note) values (v_store, 'Đóng gói', 45000, current_date - 3, 'Hộp, băng keo (demo)');
end $$;
