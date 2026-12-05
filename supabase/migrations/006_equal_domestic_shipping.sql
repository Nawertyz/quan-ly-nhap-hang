-- 006: Ship nội địa Trung Quốc chia ĐỀU THEO SỐ LƯỢNG (trước đây chia theo giá trị dòng).
--  Giá vốn đơn vị = giá nhập CNY × tỷ giá + (ship nội địa CNY × tỷ giá ÷ tổng số lượng cả đơn).
--  Chỉ áp dụng cho lần nhập kho từ nay; đơn đã nhập kho giữ nguyên giá vốn cũ.
--  Chạy một lần trong SQL Editor (idempotent: create or replace).
create or replace function public.receive_import_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.import_orders;
  v_total_qty numeric;
  r record;
  v_unit_cost bigint;
  v_share_vnd numeric;
  v_prod public.products;
  v_new_avg bigint;
begin
  select * into o from public.import_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.status not in ('ordered', 'shipping') then
    raise exception 'Đơn nhập này đã được xử lý (trạng thái: %).', o.status using errcode = '23514';
  end if;

  select coalesce(sum(quantity), 0) into v_total_qty from public.import_order_items where import_order_id = p_id;
  perform set_config('naw.trusted_rpc', '1', true);

  for r in select * from public.import_order_items where import_order_id = p_id order by product_id, id loop
    -- Ship nội địa TQ chia đều theo số lượng: mỗi cái gánh cùng một mức ship
    v_share_vnd := case when v_total_qty > 0
      then o.domestic_shipping_cny * o.exchange_rate_vnd_per_cny * r.quantity / v_total_qty
      else 0 end;
    v_unit_cost := round((r.quantity * r.unit_price_cny * o.exchange_rate_vnd_per_cny + v_share_vnd) / r.quantity);

    select * into v_prod from public.products where id = r.product_id for update;
    v_new_avg := round((v_prod.stock_quantity::numeric * v_prod.avg_cost_vnd + r.quantity::numeric * v_unit_cost)
                       / (v_prod.stock_quantity + r.quantity));
    update public.products set stock_quantity = stock_quantity + r.quantity, avg_cost_vnd = v_new_avg where id = v_prod.id;
    update public.import_order_items set unit_cost_vnd = v_unit_cost where id = r.id;
    insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, import_order_id, note)
    values (o.store_id, v_prod.id, 'import', r.quantity, v_unit_cost, v_prod.stock_quantity + r.quantity, o.id, 'Nhập kho ' || o.import_code);
  end loop;

  update public.import_orders set status = 'received', received_at = now() where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;
