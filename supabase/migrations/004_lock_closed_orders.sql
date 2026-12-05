-- 004: (1) Khóa các cột ảnh hưởng doanh thu của đơn đã giao / đã hủy khi sửa trực tiếp qua API.
--      (2) Hủy / trả hàng chỉ hoàn đúng số lượng đã trừ lúc giao (trường hợp cho phép vượt tồn).
-- Chỉ còn sửa được thông tin vận chuyển và ghi chú (carrier_name, tracking_number, actual_shipping_cost_vnd, notes).
-- Chạy một lần trong SQL Editor (idempotent: dùng create or replace).
create or replace function public.guard_sales_orders()
returns trigger language plpgsql as $$
begin
  if new.store_id <> old.store_id or new.order_code <> old.order_code then
    raise exception 'Không được đổi cửa hàng hoặc mã đơn.' using errcode = '42501';
  end if;
  if not public.in_trusted_rpc() then
    if new.delivery_status <> old.delivery_status
       or new.payment_status <> old.payment_status
       or new.deposit_amount_vnd <> old.deposit_amount_vnd
       or new.delivered_at is distinct from old.delivered_at
       or new.cancelled_at is distinct from old.cancelled_at then
      raise exception 'Trạng thái đơn chỉ đổi qua hàm giao hàng / hủy đơn / ghi nhận thanh toán.' using errcode = '42501';
    end if;
    if old.delivery_status in ('delivered', 'cancelled')
       and (new.customer_id <> old.customer_id
         or new.order_date <> old.order_date
         or new.delivery_method <> old.delivery_method
         or new.customer_shipping_fee_vnd <> old.customer_shipping_fee_vnd
         or new.cancel_reason is distinct from old.cancel_reason) then
      raise exception 'Đơn đã giao hoặc đã hủy: không được sửa khách, ngày, đơn vị giao hay phí ship khách trả.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- Hoàn tồn khi hủy / trả hàng chỉ tối đa bằng số lượng đã thực sự trừ lúc giao.
-- (Khi bật "cho phép vượt tồn", lúc giao hệ thống chỉ trừ phần còn tồn; trước đây hủy/trả vẫn cộng đủ số lượng đặt -> tồn tăng ảo.)
create or replace function public.order_unrestored_qty(p_order uuid, p_product uuid)
returns integer language sql stable set search_path = public as $$
  select greatest(coalesce(-sum(quantity_delta) filter (where movement_type = 'sale'), 0)
                - coalesce(sum(quantity_delta) filter (where movement_type = 'return'), 0), 0)::integer
  from public.stock_movements where sales_order_id = p_order and product_id = p_product;
$$;
revoke all on function public.order_unrestored_qty(uuid, uuid) from public, anon;
grant execute on function public.order_unrestored_qty(uuid, uuid) to authenticated;

create or replace function public.cancel_sales_order(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  r record;
  v_prod public.products;
  v_restore integer;
begin
  select * into o from public.sales_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.delivery_status = 'cancelled' then
    raise exception 'Đơn đã được hủy trước đó.' using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);

  if o.delivery_status = 'delivered' then
    for r in
      select product_id, sum(quantity - returned_quantity)::int as qty, max(unit_cost_vnd_snapshot) as cost
      from public.sales_order_items where sales_order_id = p_id group by product_id having sum(quantity - returned_quantity) > 0 order by product_id
    loop
      select * into v_prod from public.products where id = r.product_id for update;
      -- chỉ hoàn phần đã thực sự trừ lúc giao (khi cho phép vượt tồn, lúc giao có thể trừ ít hơn số lượng đặt)
      v_restore := least(r.qty, public.order_unrestored_qty(o.id, v_prod.id));
      if v_restore > 0 then
        update public.products set stock_quantity = stock_quantity + v_restore where id = v_prod.id;
        insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, sales_order_id, note)
        values (o.store_id, v_prod.id, 'return', v_restore, r.cost, v_prod.stock_quantity + v_restore, o.id, 'Hoàn hàng do hủy đơn ' || o.order_code);
      end if;
    end loop;
  end if;

  update public.sales_orders
    set delivery_status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(trim(p_reason), '')
    where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(p_id);
end $$;

create or replace function public.return_sales_items(p_order uuid, p_items jsonb, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  v_item jsonb;
  r public.sales_order_items;
  v_q integer;
  v_prod public.products;
  v_restore integer;
begin
  select * into o from public.sales_orders where id = p_order for update;
  if not found then raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.delivery_status <> 'delivered' then
    raise exception 'Chỉ trả hàng một phần cho đơn đã giao thành công.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Chưa chọn sản phẩm trả lại.' using errcode = '22023';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_q := (v_item ->> 'quantity')::integer;
    if v_q is null or v_q <= 0 then raise exception 'Số lượng trả phải lớn hơn 0.' using errcode = '22023'; end if;
    select * into r from public.sales_order_items where id = (v_item ->> 'item_id')::uuid and sales_order_id = p_order for update;
    if not found then raise exception 'Dòng hàng không thuộc đơn này.' using errcode = '42501'; end if;
    if r.returned_quantity + v_q > r.quantity then
      raise exception 'Số lượng trả vượt số đã mua (%).', r.product_name_snapshot using errcode = '23514';
    end if;
    select * into v_prod from public.products where id = r.product_id for update;
    update public.sales_order_items set returned_quantity = returned_quantity + v_q where id = r.id;
    v_restore := least(v_q, public.order_unrestored_qty(o.id, v_prod.id));
    if v_restore > 0 then
      update public.products set stock_quantity = stock_quantity + v_restore where id = v_prod.id;
      insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, sales_order_id, note)
      values (o.store_id, v_prod.id, 'return', v_restore, r.unit_cost_vnd_snapshot, v_prod.stock_quantity + v_restore,
              o.id, coalesce(nullif(trim(p_note), ''), 'Khách trả hàng') || ' – đơn ' || o.order_code);
    end if;
  end loop;
  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(p_order);
end $$;
