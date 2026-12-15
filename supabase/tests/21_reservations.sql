-- Run on a disposable database after 001–012 and the local auth/storage stubs.
-- The same unit must not be deducted on both reservation and delivery.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000000101', 'owner@example.invalid');
insert into public.stores(id, name) values ('00000000-0000-0000-0000-000000000102', 'Kiểm thử');
insert into public.store_members(store_id, user_id, role)
values ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000101', 'owner');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000101', true);

do $$
declare
  store uuid := '00000000-0000-0000-0000-000000000102';
  product uuid;
  customer uuid;
  purchase uuid;
  sale uuid;
  payload jsonb;
begin
  insert into products(store_id, sku, name, selling_price_vnd)
    values (store, 'QA', 'Đỏ', 50000) returning id into product;
  insert into customers(store_id, name) values (store, 'Khách') returning id into customer;
  purchase := public.save_import_order(jsonb_build_object(
    'store_id', store, 'exchange_rate_vnd_per_cny', 3500.1234,
    'items', jsonb_build_array(jsonb_build_object('product_id', product, 'quantity', 1, 'unit_price_cny', 2.15))));
  perform public.receive_import_order(purchase);
  payload := jsonb_build_object(
    'store_id', store, 'customer_id', customer, 'delivery_method', 'shopee_express',
    'items', jsonb_build_array(jsonb_build_object('product_id', product, 'quantity', 1, 'selling_price_vnd', 50000)));
  sale := public.save_sales_order(payload || '{"order_code":"QA1"}'::jsonb);
  if (select stock_quantity from products where id = product) is distinct from 0 then
    raise exception 'Reservation failed';
  end if;
  begin
    perform public.save_sales_order(payload || '{"order_code":"QA2"}'::jsonb);
    raise exception 'Oversell allowed';
  exception when check_violation then
    if sqlerrm not like '%Không đủ tồn kho%' then raise; end if;
  end;
  if exists(select from sales_orders where store_id = store and order_code = 'QA2') then
    raise exception 'Partial write after rejection';
  end if;
  perform public.cancel_sales_order(sale, 'QA');
  if (select stock_quantity from products where id = product) is distinct from 1 then
    raise exception 'Cancellation failed to restore stock';
  end if;
  sale := public.save_sales_order(payload || '{"order_code":"QA3"}'::jsonb);
  perform public.deliver_sales_order(sale);
  if (select stock_quantity from products where id = product) is distinct from 0
    or (select count(*) from stock_movements where product_id = product and movement_type = 'sale') <> 2 then
    raise exception 'Delivery duplicated deduction';
  end if;
  raise notice 'OK reservation, oversell rollback, cancellation, delivery, Shopee Express';
end $$;
\if :{?keep_fixture}
commit;
\else
rollback;
\endif
