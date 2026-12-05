-- 007: (1) Lưu đơn đã GỬI HÀNG hay chưa (sales_orders.shipped_at) để biết đơn hủy có phát sinh ship thực tế không.
--      (2) Hủy đơn có thể xử lý luôn tiền cọc: giữ lại (khách mất cọc) hoặc hoàn lại.
--      (3) Cho sửa cờ "đã gửi hàng" của đơn đã hủy (khi lúc hủy chọn nhầm).
--
-- Quy ước:
--  - Chuyển sang "Đang giao" hoặc "Giao thành công" => mặc định coi là đã gửi (shipped_at được đặt tự động).
--  - Đơn đang "Chưa giao" (Đã tạo) bị hủy: người dùng chọn đã gửi hay chưa (p_shipped).
--  - Đơn hủy chưa gửi => chi phí ship thực tế = 0 (phần báo cáo bỏ qua actual_shipping_cost_vnd).
--
-- Chạy một lần trong SQL Editor sau 006 nếu đã có dữ liệu; setup_full.sql đã gộp sẵn cho DB mới.
-- Idempotent: có thể chạy lại, phần backfill chỉ chạy đúng một lần (lúc cột vừa được tạo).

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'sales_orders' and column_name = 'shipped_at') then
    alter table public.sales_orders add column shipped_at timestamptz;
    -- Đơn đang giao / đã giao: chắc chắn đã gửi.
    update public.sales_orders set shipped_at = coalesce(delivered_at, updated_at, created_at)
      where delivery_status in ('shipping', 'delivered') and shipped_at is null;
    -- Đơn đã hủy: dữ liệu cũ không lưu việc đã gửi hay chưa. Nếu từng giao thành công hoặc đã nhập phí ship thực tế > 0
    -- thì coi là đã gửi (giữ nguyên số liệu báo cáo cũ); ngược lại coi là chưa gửi.
    update public.sales_orders set shipped_at = coalesce(delivered_at, cancelled_at, updated_at, created_at)
      where delivery_status = 'cancelled' and shipped_at is null
        and (delivered_at is not null or coalesce(actual_shipping_cost_vnd, 0) > 0);
  end if;
end $$;

-- shipped_at chỉ đổi qua các hàm nghiệp vụ (giao / hủy / set_order_shipped), không sửa trực tiếp qua API.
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
       or new.cancelled_at is distinct from old.cancelled_at
       or new.shipped_at is distinct from old.shipped_at then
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

-- Đang giao => đã gửi
create or replace function public.mark_order_shipping(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.sales_orders;
begin
  select * into o from public.sales_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.delivery_status <> 'pending' then
    raise exception 'Chỉ chuyển sang "Đang giao" từ trạng thái "Chưa giao".' using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  update public.sales_orders set delivery_status = 'shipping', shipped_at = coalesce(shipped_at, now()) where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;

-- Giao thành công: như cũ + đặt shipped_at nếu chưa có (đơn giao thẳng từ "Chưa giao")
create or replace function public.deliver_sales_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  s public.stores;
  r record;
  v_prod public.products;
begin
  select * into o from public.sales_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.delivery_status not in ('pending', 'shipping') then
    raise exception 'Đơn đã ở trạng thái "%": không thể giao thêm lần nữa.', o.delivery_status using errcode = '23514';
  end if;
  select * into s from public.stores where id = o.store_id;
  perform set_config('naw.trusted_rpc', '1', true);

  for r in select product_id, sum(quantity)::int as qty from public.sales_order_items where sales_order_id = p_id group by product_id order by product_id loop
    select * into v_prod from public.products where id = r.product_id for update;
    if v_prod.stock_quantity < r.qty and not s.allow_oversell then
      raise exception 'Không đủ tồn kho cho "%" (còn %, cần %).', v_prod.name, v_prod.stock_quantity, r.qty using errcode = '23514';
    end if;
    -- tồn kho không âm (CHECK) kể cả khi allow_oversell: chỉ trừ tối đa phần còn tồn
    update public.products set stock_quantity = greatest(stock_quantity - r.qty, 0) where id = v_prod.id;
    update public.sales_order_items set unit_cost_vnd_snapshot = v_prod.avg_cost_vnd
      where sales_order_id = p_id and product_id = v_prod.id;
    if least(r.qty, v_prod.stock_quantity) > 0 then
      insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, sales_order_id, note)
      values (o.store_id, v_prod.id, 'sale', -least(r.qty, v_prod.stock_quantity), v_prod.avg_cost_vnd,
              greatest(v_prod.stock_quantity - r.qty, 0), o.id, 'Giao đơn ' || o.order_code);
    end if;
  end loop;

  update public.sales_orders
    set delivery_status = 'delivered', delivered_at = now(), shipped_at = coalesce(shipped_at, now())
    where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(p_id);
end $$;

-- Hủy đơn.
--  p_shipped:        chỉ có tác dụng với đơn đang "Chưa giao": true = hàng đã được gửi đi trước khi hủy.
--                    Đơn "Đang giao" / "Đã giao" luôn được coi là đã gửi.
--  p_deposit_action: 'keep' = khách mất cọc (giữ lại toàn bộ số tiền khách còn để ở cửa hàng, ghi nhận là thu nhập khác)
--                    'refund' = hoàn lại toàn bộ cho khách; null = xử lý sau trong phần Thanh toán.
-- Tồn kho: giữ nguyên như 004 - đơn chưa giao không đụng tồn (tồn chỉ bị trừ lúc giao); đơn đã giao hoàn đúng phần đã trừ.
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

-- Chỉnh lại "đã gửi hàng" cho đơn ĐÃ HỦY (chọn nhầm lúc hủy). Đơn từng giao thành công thì luôn là đã gửi.
create or replace function public.set_order_shipped(p_id uuid, p_shipped boolean)
returns void language plpgsql security definer set search_path = public as $$
declare o public.sales_orders;
begin
  select * into o from public.sales_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.delivery_status <> 'cancelled' then
    raise exception 'Chỉ chỉnh "đã gửi hàng" cho đơn đã hủy.' using errcode = '23514';
  end if;
  if o.delivered_at is not null and not coalesce(p_shipped, false) then
    raise exception 'Đơn từng giao thành công nên luôn được coi là đã gửi hàng.' using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  update public.sales_orders
    set shipped_at = case when coalesce(p_shipped, false) then coalesce(shipped_at, now()) else null end
    where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;

revoke all on function public.cancel_sales_order(uuid, text, boolean, text), public.set_order_shipped(uuid, boolean) from public, anon;
grant execute on function public.cancel_sales_order(uuid, text, boolean, text), public.set_order_shipped(uuid, boolean) to authenticated;
