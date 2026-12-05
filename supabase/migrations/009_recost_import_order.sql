-- 009: Tính lại giá vốn của ĐƠN ĐÃ NHẬP KHO theo cách tính mới (có phí cân). Chạy một lần trong SQL Editor sau 008.
--  p_weights: [{"item_id": "...", "weight_kg": 1.32}, ...]  (cân nặng MỖI CÁI); p_per_kg: giá cân / 1 kg (VND).
--  * Giá vốn ban đầu mới của từng dòng = giá CNY × tỷ giá + ship nội địa chia đều theo SL + cân nặng × giá/kg.
--  * Giá vốn bình quân của sản phẩm chỉ điều chỉnh cho phần hàng CÒN TỒN KHO (hàng đã bán giữ nguyên giá vốn cũ,
--    nên lợi nhuận các đơn bán trước đây không đổi). Có thể chạy lại nhiều lần (luôn tính từ giá vốn hiện tại).
create or replace function public.recost_import_order(p_id uuid, p_per_kg bigint, p_weights jsonb, p_expected_version integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.import_orders;
  v_total_qty numeric;
  r record;
  v_w numeric;
  v_new bigint;
  v_delta numeric;
  v_prod public.products;
begin
  select * into o from public.import_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.version <> p_expected_version then
    raise exception 'VERSION_CONFLICT: đơn nhập đã được cập nhật ở thiết bị khác' using errcode = '40001';
  end if;
  if o.status <> 'received' then
    raise exception 'Chỉ tính lại giá vốn cho đơn đã nhập kho.' using errcode = '23514';
  end if;
  if p_per_kg is null or p_per_kg < 0 then
    raise exception 'Giá cân/kg không hợp lệ.' using errcode = '22023';
  end if;
  if p_weights is null or jsonb_typeof(p_weights) <> 'array' then
    raise exception 'Thiếu cân nặng sản phẩm.' using errcode = '22023';
  end if;

  select coalesce(sum(quantity), 0) into v_total_qty from public.import_order_items where import_order_id = p_id;
  perform set_config('naw.trusted_rpc', '1', true);

  for r in select * from public.import_order_items where import_order_id = p_id order by product_id, id loop
    select coalesce(max((w ->> 'weight_kg')::numeric), 0) into v_w
      from jsonb_array_elements(p_weights) w where (w ->> 'item_id')::uuid = r.id;
    if v_w < 0 then raise exception 'Cân nặng không được âm.' using errcode = '22023'; end if;

    v_new := round((r.quantity * r.unit_price_cny * o.exchange_rate_vnd_per_cny
                    + case when v_total_qty > 0 then o.domestic_shipping_cny * o.exchange_rate_vnd_per_cny * r.quantity / v_total_qty else 0 end)
                   / r.quantity + v_w * p_per_kg);
    v_delta := v_new - coalesce(r.unit_cost_vnd, 0);

    select * into v_prod from public.products where id = r.product_id for update;
    if v_prod.stock_quantity > 0 and v_delta <> 0 then
      update public.products
        set avg_cost_vnd = greatest(0, avg_cost_vnd + round(v_delta * least(r.quantity, v_prod.stock_quantity) / v_prod.stock_quantity))
        where id = v_prod.id;
    end if;
    update public.import_order_items set unit_cost_vnd = v_new, weight_kg = v_w where id = r.id;
  end loop;

  update public.import_orders set consignment_per_kg_vnd = p_per_kg, version = o.version + 1 where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;
revoke all on function public.recost_import_order(uuid, bigint, jsonb, integer) from public, anon;
grant execute on function public.recost_import_order(uuid, bigint, jsonb, integer) to authenticated;
