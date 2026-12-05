-- 011: TRỪ TỒN KHO NGAY KHI TẠO ĐƠN (giữ hàng). Chạy một lần trong SQL Editor (idempotent) sau 010.
--  * Tạo đơn  => trừ tồn kho ngay (kể cả chưa giao). Sửa đơn chưa giao => tự cộng/trừ phần chênh.
--  * Giao thành công => KHÔNG trừ thêm (chỉ chốt giá vốn của lúc giao).
--  * Hủy đơn (giao không thành công) / khách trả hàng => cộng lại vào kho đúng phần đã trừ.
--  * Đơn chưa giao / đang giao đã tạo từ trước sẽ được trừ tồn kho bù một lần ở cuối file này.
--  Sổ cái là bảng stock_movements: số đang giữ của 1 đơn = Σ'sale' - Σ'return' (hàm order_unrestored_qty).

-- Đồng bộ số lượng đang giữ của một đơn với số lượng trong đơn (cộng/trừ phần chênh).
create or replace function public.sync_order_stock(p_order uuid, p_strict boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  s public.stores;
  r record;
  v_prod public.products;
  v_held integer;
  v_diff integer;
  v_take integer;
begin
  select * into o from public.sales_orders where id = p_order;
  select * into s from public.stores where id = o.store_id;
  for r in
    select pid as product_id, coalesce((select sum(quantity)::int from public.sales_order_items i where i.sales_order_id = p_order and i.product_id = pid), 0) as needed
    from (select product_id as pid from public.sales_order_items where sales_order_id = p_order
          union select product_id from public.stock_movements where sales_order_id = p_order) x
    order by pid
  loop
    select * into v_prod from public.products where id = r.product_id for update;
    v_held := public.order_unrestored_qty(p_order, r.product_id);
    v_diff := r.needed - v_held;
    if v_diff > 0 then
      if p_strict and v_prod.stock_quantity < v_diff and not s.allow_oversell then
        raise exception 'Không đủ tồn kho cho "%" (còn %, cần thêm %).', v_prod.name, v_prod.stock_quantity, v_diff using errcode = '23514';
      end if;
      v_take := least(v_diff, v_prod.stock_quantity); -- tồn kho không âm (CHECK)
      if v_take > 0 then
        update public.products set stock_quantity = stock_quantity - v_take where id = v_prod.id;
        insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, sales_order_id, note)
        values (o.store_id, v_prod.id, 'sale', -v_take, v_prod.avg_cost_vnd, v_prod.stock_quantity - v_take, p_order, 'Giữ hàng đơn ' || o.order_code);
      end if;
    elsif v_diff < 0 then
      update public.products set stock_quantity = stock_quantity - v_diff where id = v_prod.id;
      insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, sales_order_id, note)
      values (o.store_id, v_prod.id, 'return', -v_diff, v_prod.avg_cost_vnd, v_prod.stock_quantity - v_diff, p_order, 'Hoàn giữ hàng (sửa đơn ' || o.order_code || ')');
    end if;
  end loop;
end $$;
revoke all on function public.sync_order_stock(uuid, boolean) from public, anon, authenticated;

-- save_sales_order: như 001 + giữ hàng sau khi lưu các dòng hàng
create or replace function public.save_sales_order(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  p jsonb := p_payload;
  v_store uuid := (p ->> 'store_id')::uuid;
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_item jsonb;
  v_prod public.products;
  o public.sales_orders;
  v_cust uuid := nullif(p ->> 'customer_id', '')::uuid;
  v_method text := p ->> 'delivery_method';
  v_fee bigint := coalesce(nullif(p ->> 'customer_shipping_fee_vnd', '')::bigint, 0);
  v_deposit bigint := coalesce(nullif(p ->> 'deposit_amount_vnd', '')::bigint, 0);
  v_code text;
begin
  perform public.assert_can_write(v_store);
  if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'Đơn hàng phải có ít nhất một sản phẩm.' using errcode = '22023';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);

  if v_cust is null then
    if nullif(trim(p ->> 'customer_name'), '') is null then
      raise exception 'Cần chọn khách hàng hoặc nhập tên khách mới.' using errcode = '22023';
    end if;
    insert into public.customers (store_id, name, phone, address)
    values (v_store, trim(p ->> 'customer_name'), nullif(trim(p ->> 'customer_phone'), ''), nullif(trim(p ->> 'customer_address'), ''))
    returning id into v_cust;
  elsif not exists (select 1 from public.customers where id = v_cust and store_id = v_store) then
    raise exception 'Khách hàng không thuộc cửa hàng này.' using errcode = '42501';
  end if;

  if v_id is null then
    v_code := coalesce(nullif(trim(p ->> 'order_code'), ''), public.next_code(v_store, 'DH', 'sales_orders'));
    insert into public.sales_orders (store_id, order_code, customer_id, order_date, delivery_method, carrier_name,
        tracking_number, customer_shipping_fee_vnd, actual_shipping_cost_vnd, deposit_amount_vnd, notes)
    values (v_store, v_code, v_cust, coalesce(nullif(p ->> 'order_date', '')::date, current_date), v_method,
        nullif(trim(p ->> 'carrier_name'), ''), nullif(trim(p ->> 'tracking_number'), ''),
        v_fee, nullif(p ->> 'actual_shipping_cost_vnd', '')::bigint, v_deposit, nullif(trim(p ->> 'notes'), ''))
    returning id into v_id;
    if v_deposit > 0 then
      insert into public.payments (store_id, sales_order_id, kind, is_deposit, amount_vnd, payment_method, payment_date, note)
      values (v_store, v_id, 'payment', true, v_deposit, coalesce(nullif(p ->> 'deposit_method', ''), 'cash'),
              coalesce(nullif(p ->> 'order_date', '')::date, current_date), 'Tiền cọc');
    end if;
  else
    select * into o from public.sales_orders where id = v_id and store_id = v_store for update;
    if not found then raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0002'; end if;
    if o.delivery_status <> 'pending' then
      raise exception 'Chỉ sửa được đơn chưa giao.' using errcode = '23514';
    end if;
    if o.version <> (p ->> 'expected_version')::int then
      raise exception 'VERSION_CONFLICT: đơn hàng đã được cập nhật ở thiết bị khác' using errcode = '40001';
    end if;
    update public.sales_orders set
      customer_id = v_cust,
      order_date = coalesce(nullif(p ->> 'order_date', '')::date, o.order_date),
      delivery_method = v_method,
      carrier_name = nullif(trim(p ->> 'carrier_name'), ''),
      tracking_number = nullif(trim(p ->> 'tracking_number'), ''),
      customer_shipping_fee_vnd = v_fee,
      actual_shipping_cost_vnd = nullif(p ->> 'actual_shipping_cost_vnd', '')::bigint,
      notes = nullif(trim(p ->> 'notes'), ''),
      version = o.version + 1
    where id = v_id;
    delete from public.sales_order_items where sales_order_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    select * into v_prod from public.products where id = (v_item ->> 'product_id')::uuid and store_id = v_store;
    if not found then
      raise exception 'Sản phẩm không tồn tại trong cửa hàng.' using errcode = '42501';
    end if;
    insert into public.sales_order_items (store_id, sales_order_id, product_id, product_name_snapshot, sku_snapshot, quantity, selling_price_vnd)
    values (v_store, v_id, v_prod.id, v_prod.name, v_prod.sku, (v_item ->> 'quantity')::integer, (v_item ->> 'selling_price_vnd')::bigint);
  end loop;

  perform public.sync_order_stock(v_id, true);   -- trừ tồn kho ngay khi tạo / sửa đơn
  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(v_id);
  return v_id;
end $$;

-- Giao thành công: tồn kho đã trừ từ lúc tạo đơn => chỉ chốt giá vốn + trạng thái (đơn cũ chưa giữ hàng thì giữ bù ở đây)
create or replace function public.deliver_sales_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  r record;
begin
  select * into o from public.sales_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.delivery_status not in ('pending', 'shipping') then
    raise exception 'Đơn đã ở trạng thái "%": không thể giao thêm lần nữa.', o.delivery_status using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  perform public.sync_order_stock(p_id, false);  -- không trừ thêm nếu đã giữ hàng; chỉ bù khi đơn chưa từng giữ
  for r in select distinct product_id from public.sales_order_items where sales_order_id = p_id loop
    update public.sales_order_items i set unit_cost_vnd_snapshot = (select avg_cost_vnd from public.products where id = r.product_id)
      where i.sales_order_id = p_id and i.product_id = r.product_id;
  end loop;
  update public.sales_orders
    set delivery_status = 'delivered', delivered_at = now(), shipped_at = coalesce(shipped_at, now())
    where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(p_id);
end $$;

-- Hủy đơn (giao không thành công): hoàn kho phần đang giữ ở MỌI trạng thái (trước đây chỉ đơn đã giao)
drop function if exists public.cancel_sales_order(uuid, text);
create or replace function public.cancel_sales_order(
  p_id uuid, p_reason text default null, p_shipped boolean default null, p_deposit_action text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  r record;
  v_prod public.products;
  v_restore integer;
  v_shipped boolean;
  v_held bigint;
begin
  if p_deposit_action is not null and p_deposit_action not in ('keep', 'refund') then
    raise exception 'Cách xử lý tiền cọc không hợp lệ.' using errcode = '22023';
  end if;
  select * into o from public.sales_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.delivery_status = 'cancelled' then
    raise exception 'Đơn đã được hủy trước đó.' using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);

  for r in
    select product_id, sum(quantity - returned_quantity)::int as qty, max(unit_cost_vnd_snapshot) as cost
    from public.sales_order_items where sales_order_id = p_id group by product_id order by product_id
  loop
    select * into v_prod from public.products where id = r.product_id for update;
    -- hoàn đúng phần đang giữ (đã trừ lúc tạo đơn và chưa hoàn)
    v_restore := least(r.qty, public.order_unrestored_qty(o.id, v_prod.id));
    if v_restore > 0 then
      update public.products set stock_quantity = stock_quantity + v_restore where id = v_prod.id;
      insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, sales_order_id, note)
      values (o.store_id, v_prod.id, 'return', v_restore, coalesce(r.cost, v_prod.avg_cost_vnd), v_prod.stock_quantity + v_restore, o.id, 'Hoàn hàng do hủy đơn ' || o.order_code);
    end if;
  end loop;

  v_shipped := o.shipped_at is not null or o.delivery_status in ('shipping', 'delivered') or coalesce(p_shipped, false);

  update public.sales_orders
    set delivery_status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(trim(p_reason), ''),
        shipped_at = case when v_shipped then coalesce(shipped_at, now()) else null end
    where id = p_id;

  if p_deposit_action is not null then
    select coalesce(sum(amount_vnd) filter (where kind = 'payment'), 0)
         - coalesce(sum(amount_vnd) filter (where kind = 'refund'), 0)
         - coalesce(sum(amount_vnd) filter (where kind = 'forfeit'), 0)
      into v_held from public.payments where sales_order_id = p_id;
    if v_held > 0 then
      insert into public.payments (store_id, sales_order_id, kind, is_deposit, amount_vnd, payment_method, payment_date, note)
      values (o.store_id, p_id, case when p_deposit_action = 'keep' then 'forfeit' else 'refund' end, false, v_held, 'other',
              (now() at time zone 'Asia/Ho_Chi_Minh')::date,
              case when p_deposit_action = 'keep' then 'Hủy đơn: khách mất cọc' else 'Hủy đơn: hoàn tiền cho khách' end);
    end if;
  end if;

  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(p_id);
end $$;

-- Đơn chưa giao / đang giao đã tạo trước đây chưa bị trừ tồn kho: giữ hàng bù một lần (không báo lỗi thiếu tồn).
do $$
declare v_id uuid;
begin
  perform set_config('naw.trusted_rpc', '1', true);
  for v_id in select id from public.sales_orders where delivery_status in ('pending', 'shipping') loop
    perform public.sync_order_stock(v_id, false);
  end loop;
  perform set_config('naw.trusted_rpc', '', true);
end $$;
