-- 003: Thêm trạng thái đơn nhập "shipping" (Đang giao) và hàm chuyển trạng thái.
-- Luồng: ordered (Đã đặt) <-> shipping (Đang giao) -> received (Đã nhập kho); ordered/shipping -> cancelled (Đã hủy).
-- Chạy một lần sau 002 trong SQL Editor.

alter table public.import_orders drop constraint if exists import_orders_status_check;
alter table public.import_orders add constraint import_orders_status_check
  check (status in ('ordered', 'shipping', 'received', 'cancelled'));

-- Chuyển qua lại giữa "Đã đặt" và "Đang giao" (nhập kho / hủy dùng hàm riêng)
create or replace function public.set_import_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.import_orders;
begin
  if p_status not in ('ordered', 'shipping') then
    raise exception 'Trạng thái không hợp lệ (nhập kho / hủy dùng thao tác riêng).' using errcode = '22023';
  end if;
  select * into o from public.import_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.status not in ('ordered', 'shipping') then
    raise exception 'Đơn đã nhập kho hoặc đã hủy, không đổi được trạng thái.' using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  update public.import_orders set status = p_status, version = o.version + 1 where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;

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
        warehouse_to_home_shipping_vnd, notes)
    values (v_store, v_code, nullif(p ->> 'supplier_id', '')::uuid, nullif(trim(p ->> 'supplier_name'), ''),
        coalesce(nullif(p ->> 'ordered_at', '')::date, current_date),
        (p ->> 'exchange_rate_vnd_per_cny')::numeric,
        coalesce(nullif(p ->> 'domestic_shipping_cny', '')::numeric, 0),
        nullif(p ->> 'consignment_shipping_vnd', '')::bigint,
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
        variant, quantity, unit_price_cny)
    values (v_store, v_id, v_prod.id, v_prod.name, v_prod.sku, nullif(trim(v_item ->> 'variant'), ''),
        (v_item ->> 'quantity')::integer, (v_item ->> 'unit_price_cny')::numeric);
  end loop;
  perform set_config('naw.trusted_rpc', '', true);
  return v_id;
end $$;

create or replace function public.receive_import_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.import_orders;
  v_total_cny numeric;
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

  select coalesce(sum(quantity * unit_price_cny), 0) into v_total_cny from public.import_order_items where import_order_id = p_id;
  perform set_config('naw.trusted_rpc', '1', true);

  for r in select * from public.import_order_items where import_order_id = p_id order by product_id, id loop
    v_share_vnd := case when v_total_cny > 0
      then o.domestic_shipping_cny * o.exchange_rate_vnd_per_cny * (r.quantity * r.unit_price_cny) / v_total_cny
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

create or replace function public.cancel_import_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.import_orders;
begin
  select * into o from public.import_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.status not in ('ordered', 'shipping') then
    raise exception 'Chỉ hủy được đơn nhập chưa nhập kho.' using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  update public.import_orders set status = 'cancelled' where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;

revoke all on function public.set_import_status(uuid, text) from public, anon;
grant execute on function public.set_import_status(uuid, text) to authenticated;
