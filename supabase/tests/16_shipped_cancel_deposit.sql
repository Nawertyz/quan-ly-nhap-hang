-- Migration 007: cờ "đã gửi hàng" + hủy đơn xử lý tiền cọc. Chạy sau 15.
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
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); -- owner của cửa hàng A

do $$
declare
  v_store uuid := '00000000-0000-0000-0000-00000000000a';
  v_p uuid; v_s0 int;
  v_o1 uuid; v_o2 uuid; v_o3 uuid; v_o4 uuid;
  v_items jsonb;
begin
  select id, stock_quantity into v_p, v_s0 from public.products where sku = 'P1';
  v_items := jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1, 'selling_price_vnd', 1000));

  -- Đơn mới chưa có shipped_at
  v_o1 := public.save_sales_order(jsonb_build_object('store_id', v_store, 'customer_name', 'Khách mất cọc', 'delivery_method', 'ghn',
     'deposit_amount_vnd', 90000, 'items', v_items));
  perform pg_temp.must((select shipped_at from public.sales_orders where id = v_o1) is null, 'đơn mới chưa gửi hàng');

  -- Hủy trước khi gửi + giữ cọc: không có shipped_at, có khoản giữ lại đúng bằng cọc, tồn kho không đổi
  perform public.cancel_sales_order(v_o1, 'khách bỏ', false, 'keep');
  perform pg_temp.must((select delivery_status from public.sales_orders where id = v_o1) = 'cancelled', 'đơn đã hủy');
  perform pg_temp.must((select shipped_at from public.sales_orders where id = v_o1) is null, 'hủy chưa gửi: shipped_at trống');
  perform pg_temp.must((select count(*) from public.payments where sales_order_id = v_o1 and kind = 'forfeit' and amount_vnd = 90000) = 1, 'giữ lại đúng 90.000 tiền cọc');
  perform pg_temp.must((select count(*) from public.payments where sales_order_id = v_o1 and kind = 'refund') = 0, 'giữ cọc thì không có khoản hoàn');
  perform pg_temp.must((select stock_quantity from public.products where id = v_p) = v_s0, 'hủy đơn chưa giao không đụng tồn kho');

  -- Đơn đang giao rồi hủy + hoàn cọc: luôn là đã gửi
  v_o2 := public.save_sales_order(jsonb_build_object('store_id', v_store, 'customer_name', 'Khách hoàn cọc', 'delivery_method', 'ghn',
     'deposit_amount_vnd', 50000, 'items', v_items));
  perform public.mark_order_shipping(v_o2);
  perform pg_temp.must((select shipped_at from public.sales_orders where id = v_o2) is not null, 'chuyển Đang giao => đã gửi');
  perform public.cancel_sales_order(v_o2, 'không nhận', null, 'refund');
  perform pg_temp.must((select shipped_at from public.sales_orders where id = v_o2) is not null, 'hủy khi đang giao: vẫn đã gửi');
  perform pg_temp.must((select count(*) from public.payments where sales_order_id = v_o2 and kind = 'refund' and amount_vnd = 50000) = 1, 'hoàn đủ 50.000 cọc');
  perform pg_temp.must((select payment_status from public.sales_orders where id = v_o2) = 'refunded', 'trạng thái thanh toán: đã hoàn tiền');

  -- Đơn Chưa giao nhưng thực tế đã gửi: chọn p_shipped = true
  v_o3 := public.save_sales_order(jsonb_build_object('store_id', v_store, 'customer_name', 'Khách đã gửi', 'delivery_method', 'ghn',
     'items', v_items));
  perform public.cancel_sales_order(v_o3, 'hoàn hàng', true);
  perform pg_temp.must((select shipped_at from public.sales_orders where id = v_o3) is not null, 'hủy với p_shipped = true => đã gửi');

  -- Chỉnh lại cờ đã gửi của đơn đã hủy
  perform public.set_order_shipped(v_o3, false);
  perform pg_temp.must((select shipped_at from public.sales_orders where id = v_o3) is null, 'chỉnh lại thành chưa gửi');
  perform public.set_order_shipped(v_o3, true);
  perform pg_temp.must((select shipped_at from public.sales_orders where id = v_o3) is not null, 'chỉnh lại thành đã gửi');

  -- Không sửa trực tiếp shipped_at qua API, không chỉnh cờ của đơn chưa hủy
  perform pg_temp.must(pg_temp.blocked(format($q$update public.sales_orders set shipped_at = null where id = %L$q$, v_o3)), 'không sửa trực tiếp shipped_at');
  v_o4 := public.save_sales_order(jsonb_build_object('store_id', v_store, 'customer_name', 'Khách đang mở', 'delivery_method', 'ghn', 'items', v_items));
  perform pg_temp.must(pg_temp.blocked(format($q$select public.set_order_shipped(%L, true)$q$, v_o4)), 'không chỉnh cờ gửi của đơn chưa hủy');
  perform pg_temp.must(pg_temp.blocked(format($q$select public.cancel_sales_order(%L, 'x', false, 'bậy')$q$, v_o4)), 'từ chối cách xử lý cọc không hợp lệ');

  -- Không hủy hai lần
  perform pg_temp.must(pg_temp.blocked(format($q$select public.cancel_sales_order(%L)$q$, v_o1)), 'không hủy đơn đã hủy');
end $$;

reset role;
