-- 012: THÊM HÌNH THỨC VẬN CHUYỂN "Shopee Express". Chạy một lần trong SQL Editor (idempotent) sau 011.
do $$
declare v_con text;
begin
  for v_con in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.sales_orders'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%delivery_method%'
  loop
    execute format('alter table public.sales_orders drop constraint %I', v_con);
  end loop;
  alter table public.sales_orders add constraint sales_orders_delivery_method_check
    check (delivery_method in ('self', 'ghn', 'ghtk', 'shopee_express', 'other', 'pickup'));
end $$;
