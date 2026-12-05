-- 008: Giá vốn ban đầu có thêm PHÍ CÂN. Chạy một lần trong SQL Editor (idempotent) sau 007.
--  Giá vốn ban đầu / cái = giá CNY × tỷ giá + (ship nội địa CNY × tỷ giá ÷ tổng SL cả đơn) + cân nặng/cái (kg) × giá cân/kg (VND).
--  * import_order_items.weight_kg: cân nặng MỖI CÁI (kg). import_orders.consignment_per_kg_vnd: giá cân / 1 kg của đơn.
--  * Giá vốn theo từng đơn nhập (import_order_items.unit_cost_vnd) được chốt lúc nhập kho và KHÔNG đổi về sau;
--    giá vốn tổng của sản phẩm (products.avg_cost_vnd) vẫn là bình quân gia quyền như cũ.
--  * Đơn đã nhập kho trước đây giữ nguyên giá vốn cũ.
alter table public.import_orders add column if not exists consignment_per_kg_vnd bigint
  check (consignment_per_kg_vnd is null or consignment_per_kg_vnd >= 0);
alter table public.import_order_items add column if not exists weight_kg numeric(10, 3) not null default 0
  check (weight_kg >= 0);

create or replace function public.save_import_order(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  p jsonb := p_payload;
  v_store uuid := (p ->> 'store_id')::uuid;
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_item jsonb;
  v_prod public.products;
  o public.import_orders;
  v_code text;
begin
  perform public.assert_can_write(v_store);
  if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'Đơn nhập phải có ít nhất một sản phẩm.' using errcode = '22023';
  end if;
  if nullif(p ->> 'supplier_id', '') is not null and not exists (
       select 1 from public.suppliers where id = (p ->> 'supplier_id')::uuid and store_id = v_store) then
    raise exception 'Nhà cung cấp không thuộc cửa hàng này.' using errcode = '42501';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);

  if v_id is null then
    v_code := coalesce(nullif(trim(p ->> 'import_code'), ''), public.next_code(v_store, 'NH', 'import_orders'));
    insert into public.import_orders (store_id, import_code, supplier_id, supplier_name, ordered_at,
        exchange_rate_vnd_per_cny, domestic_shipping_cny, consignment_shipping_vnd,
        consignment_per_kg_vnd, warehouse_to_home_shipping_vnd, notes)
    values (v_store, v_code, nullif(p ->> 'supplier_id', '')::uuid, nullif(trim(p ->> 'supplier_name'), ''),
        coalesce(nullif(p ->> 'ordered_at', '')::date, current_date),
        (p ->> 'exchange_rate_vnd_per_cny')::numeric,
        coalesce(nullif(p ->> 'domestic_shipping_cny', '')::numeric, 0),
        nullif(p ->> 'consignment_shipping_vnd', '')::bigint,
        nullif(p ->> 'consignment_per_kg_vnd', '')::bigint,
        nullif(p ->> 'warehouse_to_home_shipping_vnd', '')::bigint,
        nullif(trim(p ->> 'notes'), ''))
    returning id into v_id;
  else
    select * into o from public.import_orders where id = v_id and store_id = v_store for update;
    if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
    if o.status not in ('ordered', 'shipping') then
      raise exception 'Chỉ sửa được đơn nhập chưa nhập kho / chưa hủy (có thể cập nhật phí ở trang chi tiết).' using errcode = '23514';
    end if;
    if o.version <> (p ->> 'expected_version')::int then
      raise exception 'VERSION_CONFLICT: đơn nhập đã được cập nhật ở thiết bị khác' using errcode = '40001';
    end if;
    update public.import_orders set
      import_code = coalesce(nullif(trim(p ->> 'import_code'), ''), o.import_code),
      supplier_id = nullif(p ->> 'supplier_id', '')::uuid,
      supplier_name = nullif(trim(p ->> 'supplier_name'), ''),
      ordered_at = coalesce(nullif(p ->> 'ordered_at', '')::date, o.ordered_at),
      exchange_rate_vnd_per_cny = (p ->> 'exchange_rate_vnd_per_cny')::numeric,
      domestic_shipping_cny = coalesce(nullif(p ->> 'domestic_shipping_cny', '')::numeric, 0),
      consignment_shipping_vnd = nullif(p ->> 'consignment_shipping_vnd', '')::bigint,
      consignment_per_kg_vnd = nullif(p ->> 'consignment_per_kg_vnd', '')::bigint,
      warehouse_to_home_shipping_vnd = nullif(p ->> 'warehouse_to_home_shipping_vnd', '')::bigint,
      notes = nullif(trim(p ->> 'notes'), ''),
      version = o.version + 1
    where id = v_id;
    delete from public.import_order_items where import_order_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    select * into v_prod from public.products where id = (v_item ->> 'product_id')::uuid and store_id = v_store;
    if not found then
      raise exception 'Sản phẩm không tồn tại trong cửa hàng.' using errcode = '42501';
    end if;
    insert into public.import_order_items (store_id, import_order_id, product_id, product_name_snapshot, sku_snapshot,
        variant, quantity, unit_price_cny, weight_kg)
    values (v_store, v_id, v_prod.id, v_prod.name, v_prod.sku, nullif(trim(v_item ->> 'variant'), ''),
        (v_item ->> 'quantity')::integer, (v_item ->> 'unit_price_cny')::numeric,
        coalesce(nullif(v_item ->> 'weight_kg', '')::numeric, 0));
  end loop;
  perform set_config('naw.trusted_rpc', '', true);
  return v_id;
end $$;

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
    -- Giá vốn ban đầu = giá CNY × tỷ giá + ship nội địa chia đều theo SL + cân nặng/cái × giá/kg
    v_unit_cost := round((r.quantity * r.unit_price_cny * o.exchange_rate_vnd_per_cny + v_share_vnd) / r.quantity
                         + coalesce(r.weight_kg, 0) * coalesce(o.consignment_per_kg_vnd, 0));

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
