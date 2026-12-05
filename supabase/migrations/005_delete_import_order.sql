-- 005: Xóa đơn nhập (chỉ owner, và chỉ khi owner BẬT công tắc trong Cài đặt). Chạy một lần trong SQL Editor (idempotent) sau 004.
--  * Công tắc: cột stores.allow_delete_imports (mặc định TẮT). Chỉ owner đổi được (policy stores_update). Hàm kiểm tra công tắc ở database,
--    nên tắt công tắc là không ai xóa được, kể cả gọi API trực tiếp.
--  * Đơn chưa nhập kho / đã hủy: xóa thẳng (không ảnh hưởng tồn kho).
--  * Đơn đã nhập kho: hoàn nhập kho trước khi xóa — trừ lại số lượng của từng dòng, tính lại giá vốn bình quân
--    (đảo đúng công thức lúc nhập), ghi một dòng "Điều chỉnh" vào lịch sử kho cho mỗi sản phẩm.
--    Nếu tồn kho hiện tại thấp hơn số lượng đã nhập (đã bán/điều chỉnh giảm) thì từ chối, không xóa.
--  * Toàn bộ nội dung đơn + dòng hàng được lưu vào nhật ký thao tác (audit_logs) trước khi xóa.
--  * Đơn bán đã giao trước đó giữ nguyên giá vốn đã chốt. Chi phí nhập hàng của đơn bị xóa không còn được tính trong báo cáo.
alter table public.stores add column if not exists allow_delete_imports boolean not null default false;

create or replace function public.delete_import_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.import_orders;
  r record;
  v_prod public.products;
  v_new_stock integer;
  v_new_avg bigint;
  v_items jsonb;
begin
  select * into o from public.import_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.is_store_owner(o.store_id) then
    raise exception 'Chỉ chủ cửa hàng (owner) được xóa đơn nhập.' using errcode = '42501';
  end if;
  if not coalesce((select allow_delete_imports from public.stores where id = o.store_id), false) then
    raise exception 'Chức năng xóa đơn nhập đang tắt. Chủ cửa hàng bật lại trong Cài đặt > Cửa hàng.' using errcode = '23514';
  end if;

  select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at, i.id), '[]'::jsonb) into v_items
  from public.import_order_items i where i.import_order_id = p_id;

  perform set_config('naw.trusted_rpc', '1', true);

  if o.status = 'received' then
    for r in select * from public.import_order_items where import_order_id = p_id order by product_id, id loop
      select * into v_prod from public.products where id = r.product_id for update;
      if v_prod.stock_quantity < r.quantity then
        raise exception 'Không xóa được đơn %: "%" chỉ còn % trong kho nhưng đơn này đã nhập % (hàng đã bán hoặc đã điều chỉnh giảm).',
          o.import_code, r.product_name_snapshot, v_prod.stock_quantity, r.quantity using errcode = '23514';
      end if;
      v_new_stock := v_prod.stock_quantity - r.quantity;
      v_new_avg := case
        when v_new_stock = 0 then v_prod.avg_cost_vnd
        else greatest(0, round((v_prod.stock_quantity::numeric * v_prod.avg_cost_vnd - r.quantity::numeric * coalesce(r.unit_cost_vnd, v_prod.avg_cost_vnd)) / v_new_stock))
      end;
      update public.products set stock_quantity = v_new_stock, avg_cost_vnd = v_new_avg where id = v_prod.id;
      insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, note)
      values (o.store_id, v_prod.id, 'adjustment', -r.quantity, r.unit_cost_vnd, v_new_stock, 'Xóa đơn nhập ' || o.import_code || ' (hoàn nhập kho)');
    end loop;
  end if;

  insert into public.audit_logs (store_id, table_name, record_id, action, actor, old_data)
  values (o.store_id, 'import_orders', o.id::text, 'DELETE_ORDER', auth.uid(), jsonb_build_object('order', to_jsonb(o), 'items', v_items));

  delete from public.import_orders where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;

revoke all on function public.delete_import_order(uuid) from public, anon;
grant execute on function public.delete_import_order(uuid) to authenticated;
