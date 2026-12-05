-- 010: Lưu TỔNG CÂN của cả đơn (không cần nhập cân từng sản phẩm). Chạy một lần trong SQL Editor (idempotent) sau 009.
--  * import_orders.total_weight_kg: tổng cân thực tế (kg) của đơn; null = chưa nhập (khi đó hiển thị suy ra từ cân từng sản phẩm
--    hoặc từ tổng tiền cân ÷ giá/kg). Chỉ để HIỂN THỊ, không đổi giá vốn đã chốt.
--  * update_import_fees thêm tham số p_total_weight (mặc định null) để cập nhật tổng cân cho cả đơn đã nhập kho.
alter table public.import_orders add column if not exists total_weight_kg numeric(10, 3)
  check (total_weight_kg is null or total_weight_kg >= 0);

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
        consignment_per_kg_vnd, warehouse_to_home_shipping_vnd, total_weight_kg, notes)
    values (v_store, v_code, nullif(p ->> 'supplier_id', '')::uuid, nullif(trim(p ->> 'supplier_name'), ''),
        coalesce(nullif(p ->> 'ordered_at', '')::date, current_date),
        (p ->> 'exchange_rate_vnd_per_cny')::numeric,
        coalesce(nullif(p ->> 'domestic_shipping_cny', '')::numeric, 0),
        nullif(p ->> 'consignment_shipping_vnd', '')::bigint,
        nullif(p ->> 'consignment_per_kg_vnd', '')::bigint,
        nullif(p ->> 'warehouse_to_home_shipping_vnd', '')::bigint,
        nullif(p ->> 'total_weight_kg', '')::numeric,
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
      total_weight_kg = nullif(p ->> 'total_weight_kg', '')::numeric,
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

drop function if exists public.update_import_fees(uuid, bigint, bigint, integer);
create or replace function public.update_import_fees(p_id uuid, p_consignment bigint, p_home bigint, p_expected_version integer, p_total_weight numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare o public.import_orders;
begin
  select * into o from public.import_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.version <> p_expected_version then
    raise exception 'VERSION_CONFLICT: đơn nhập đã được cập nhật ở thiết bị khác' using errcode = '40001';
  end if;
  if (p_consignment is not null and p_consignment < 0) or (p_home is not null and p_home < 0) or (p_total_weight is not null and p_total_weight < 0) then
    raise exception 'Phí / cân nặng không được âm.' using errcode = '22023';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  update public.import_orders set consignment_shipping_vnd = p_consignment, warehouse_to_home_shipping_vnd = p_home,
    total_weight_kg = p_total_weight, version = o.version + 1 where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;
revoke all on function public.update_import_fees(uuid, bigint, bigint, integer, numeric) from public, anon;
grant execute on function public.update_import_fees(uuid, bigint, bigint, integer, numeric) to authenticated;
