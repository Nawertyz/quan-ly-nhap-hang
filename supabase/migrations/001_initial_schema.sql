-- =============================================================================
-- NAW STORE - 001_initial_schema.sql
-- Schema + Row Level Security + hàm nghiệp vụ (tồn kho, giá vốn bình quân gia quyền).
-- Chạy toàn bộ file này một lần trong Supabase Dashboard > SQL Editor.
--
-- Quy ước:
--   * Tiền VND: bigint (số nguyên đồng). Giá CNY / tỷ giá: numeric.
--   * Mọi bảng dữ liệu cửa hàng có store_id và BẬT RLS.
--   * Ghi vào dòng hàng (items), lịch sử kho, nhật ký thao tác CHỈ qua hàm SECURITY DEFINER bên dưới.
--   * Không có policy DELETE cho products / sales_orders / import_orders / payments (không xóa lịch sử).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Bảng cơ bản: profiles, stores, store_members
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  is_demo boolean not null default false,
  default_low_stock_threshold integer not null default 3 check (default_low_stock_threshold >= 0),
  costing_method text not null default 'weighted_average' check (costing_method in ('weighted_average')),
  allow_oversell boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.store_members (
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'staff', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);
create index store_members_user_idx on public.store_members (user_id);

-- ---------------------------------------------------------------------------
-- 2. Hàm kiểm tra quyền (SECURITY DEFINER để tránh đệ quy RLS)
-- ---------------------------------------------------------------------------
create or replace function public.store_role(p_store uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from public.store_members where store_id = p_store and user_id = auth.uid()
$$;

create or replace function public.is_store_member(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.store_members where store_id = p_store and user_id = auth.uid())
$$;

create or replace function public.can_write(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.store_role(p_store) in ('owner', 'staff'), false)
$$;

create or replace function public.is_store_owner(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.store_role(p_store) = 'owner', false)
$$;

revoke all on function public.store_role(uuid), public.is_store_member(uuid), public.can_write(uuid), public.is_store_owner(uuid) from public, anon;
grant execute on function public.store_role(uuid), public.is_store_member(uuid), public.can_write(uuid), public.is_store_owner(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Bảng nghiệp vụ
-- ---------------------------------------------------------------------------
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  contact text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index suppliers_store_idx on public.suppliers (store_id);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  sku text not null check (char_length(sku) between 1 and 60),
  name text not null check (char_length(name) between 1 and 200),
  category text,
  image_url text,                                   -- đường dẫn trong Storage bucket product-images
  reference_price_cny numeric(14, 2) check (reference_price_cny is null or reference_price_cny >= 0),
  reference_rate_vnd_per_cny numeric(12, 4) check (reference_rate_vnd_per_cny is null or reference_rate_vnd_per_cny > 0),
  selling_price_vnd bigint not null default 0 check (selling_price_vnd >= 0),
  avg_cost_vnd bigint not null default 0 check (avg_cost_vnd >= 0),   -- giá vốn bình quân gia quyền (chỉ hàm RPC được đổi)
  stock_quantity integer not null default 0 check (stock_quantity >= 0), -- chỉ hàm RPC được đổi
  low_stock_threshold integer not null default 3 check (low_stock_threshold >= 0),
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, sku)
);
create index products_store_idx on public.products (store_id);

create table public.import_orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  import_code text not null,
  supplier_id uuid references public.suppliers (id) on delete restrict,
  supplier_name text,
  ordered_at date not null default current_date,
  exchange_rate_vnd_per_cny numeric(12, 4) not null check (exchange_rate_vnd_per_cny > 0),
  domestic_shipping_cny numeric(14, 2) not null default 0 check (domestic_shipping_cny >= 0),
  consignment_shipping_vnd bigint check (consignment_shipping_vnd is null or consignment_shipping_vnd >= 0),         -- NULL = chưa cập nhật
  warehouse_to_home_shipping_vnd bigint check (warehouse_to_home_shipping_vnd is null or warehouse_to_home_shipping_vnd >= 0), -- NULL = chưa cập nhật
  status text not null default 'ordered' check (status in ('ordered', 'received', 'cancelled')),
  received_at timestamptz,
  notes text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, import_code)
);
create index import_orders_store_date_idx on public.import_orders (store_id, ordered_at desc);

create table public.import_order_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  import_order_id uuid not null references public.import_orders (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  product_name_snapshot text not null,
  sku_snapshot text not null,
  variant text,
  quantity integer not null check (quantity > 0),
  unit_price_cny numeric(14, 2) not null check (unit_price_cny >= 0),
  unit_cost_vnd bigint check (unit_cost_vnd is null or unit_cost_vnd >= 0), -- giá vốn đơn vị đã phân bổ ship nội địa, điền khi nhập kho
  created_at timestamptz not null default now()
);
create index import_items_order_idx on public.import_order_items (import_order_id);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  phone text,
  address text,
  notes text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_store_idx on public.customers (store_id);
create index customers_phone_idx on public.customers (store_id, phone);

create table public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_code text not null,
  customer_id uuid not null references public.customers (id) on delete restrict,
  order_date date not null default current_date,
  delivery_method text not null check (delivery_method in ('self', 'ghn', 'ghtk', 'shopee_express', 'other', 'pickup')),
  carrier_name text,
  tracking_number text,
  customer_shipping_fee_vnd bigint not null default 0 check (customer_shipping_fee_vnd >= 0),
  actual_shipping_cost_vnd bigint check (actual_shipping_cost_vnd is null or actual_shipping_cost_vnd >= 0),
  deposit_amount_vnd bigint not null default 0 check (deposit_amount_vnd >= 0), -- ghi nhận ban đầu; số tiền thật nằm trong payments
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid', 'overpaid', 'refund_due', 'refunded')),
  delivery_status text not null default 'pending' check (delivery_status in ('pending', 'shipping', 'delivered', 'cancelled')),
  delivered_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  notes text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, order_code)
);
create index sales_orders_store_date_idx on public.sales_orders (store_id, order_date desc);
create index sales_orders_customer_idx on public.sales_orders (customer_id);
create index sales_orders_status_idx on public.sales_orders (store_id, delivery_status);

create table public.sales_order_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  sales_order_id uuid not null references public.sales_orders (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  product_name_snapshot text not null,
  sku_snapshot text not null,
  quantity integer not null check (quantity > 0),
  selling_price_vnd bigint not null check (selling_price_vnd >= 0),
  unit_cost_vnd_snapshot bigint check (unit_cost_vnd_snapshot is null or unit_cost_vnd_snapshot >= 0), -- chốt khi giao thành công
  returned_quantity integer not null default 0,  -- số lượng khách đã trả lại (trả hàng một phần)
  created_at timestamptz not null default now(),
  check (returned_quantity >= 0 and returned_quantity <= quantity)
);
create index sales_items_order_idx on public.sales_order_items (sales_order_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  sales_order_id uuid not null references public.sales_orders (id) on delete restrict,
  kind text not null default 'payment' check (kind in ('payment', 'refund', 'forfeit')),
  is_deposit boolean not null default false,
  amount_vnd bigint not null check (amount_vnd > 0),
  payment_method text not null default 'cash' check (payment_method in ('cash', 'transfer', 'other')),
  payment_date date not null default current_date,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index payments_order_idx on public.payments (sales_order_id);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  category text not null,
  amount_vnd bigint not null check (amount_vnd > 0),
  expense_date date not null default current_date,
  related_import_order_id uuid references public.import_orders (id) on delete set null,
  related_sales_order_id uuid references public.sales_orders (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index expenses_store_date_idx on public.expenses (store_id, expense_date desc);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  movement_type text not null check (movement_type in ('import', 'sale', 'return', 'adjustment')),
  quantity_delta integer not null check (quantity_delta <> 0),
  unit_cost_vnd bigint,
  stock_after integer not null,
  import_order_id uuid references public.import_orders (id) on delete set null,
  sales_order_id uuid references public.sales_orders (id) on delete set null,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index stock_movements_product_idx on public.stock_movements (product_id, created_at desc);
create index stock_movements_store_idx on public.stock_movements (store_id, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  store_id uuid,
  table_name text not null,
  record_id text,
  action text not null,
  actor uuid,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_store_idx on public.audit_logs (store_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 4. Trigger: updated_at, bảo vệ cột nhạy cảm, nhật ký thao tác
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  -- tăng version (khóa lạc quan) cho các bảng có cột version
  if to_jsonb(new) ? 'version' and not public.in_trusted_rpc() then
    new := jsonb_populate_record(new, jsonb_build_object('version', (to_jsonb(old) ->> 'version')::int + 1));
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','stores','suppliers','products','import_orders','customers','sales_orders','expenses']
  loop
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- Cờ cho biết lệnh đang chạy trong hàm RPC tin cậy (đặt bằng set_config(..., true) -> chỉ trong giao dịch hiện tại).
-- Cờ một mình có thể bị giả mạo, nên còn yêu cầu vai trò đang chạy KHÔNG phải vai trò của client (anon/authenticated).
-- Trong hàm SECURITY DEFINER, current_user là chủ hàm (postgres), còn lệnh gửi thẳng từ client luôn là authenticated.
create or replace function public.in_trusted_rpc() returns boolean language sql stable as $$
  select coalesce(current_setting('naw.trusted_rpc', true), '') = '1'
     and current_user not in ('anon', 'authenticated', 'authenticator')
$$;

create or replace function public.guard_products()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if (new.stock_quantity <> 0 or new.avg_cost_vnd <> 0) and not public.in_trusted_rpc() then
      raise exception 'Tồn kho và giá vốn chỉ được thay đổi qua nghiệp vụ nhập kho / bán hàng / điều chỉnh kho.' using errcode = '42501';
    end if;
  else
    if new.store_id <> old.store_id then
      raise exception 'Không được chuyển sản phẩm sang cửa hàng khác.' using errcode = '42501';
    end if;
    if (new.stock_quantity <> old.stock_quantity or new.avg_cost_vnd <> old.avg_cost_vnd) and not public.in_trusted_rpc() then
      raise exception 'Tồn kho và giá vốn chỉ được thay đổi qua nghiệp vụ nhập kho / bán hàng / điều chỉnh kho.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger guard_products before insert or update on public.products for each row execute function public.guard_products();

create or replace function public.guard_import_orders()
returns trigger language plpgsql as $$
begin
  if new.store_id <> old.store_id then
    raise exception 'Không được chuyển đơn nhập sang cửa hàng khác.' using errcode = '42501';
  end if;
  if not public.in_trusted_rpc() then
    if new.status <> old.status or new.received_at is distinct from old.received_at then
      raise exception 'Trạng thái đơn nhập chỉ đổi qua hàm nhập kho.' using errcode = '42501';
    end if;
    if old.status = 'received' and (
         new.exchange_rate_vnd_per_cny <> old.exchange_rate_vnd_per_cny
      or new.domestic_shipping_cny <> old.domestic_shipping_cny) then
      raise exception 'Đơn nhập đã nhập kho: không được sửa tỷ giá hoặc ship nội địa.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger guard_import_orders before update on public.import_orders for each row execute function public.guard_import_orders();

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
  end if;
  return new;
end $$;
create trigger guard_sales_orders before update on public.sales_orders for each row execute function public.guard_sales_orders();

create or replace function public.guard_store_members()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Không cho owner cuối cùng bị xóa hoặc hạ quyền (tránh cửa hàng mất chủ)
  if tg_op in ('UPDATE', 'DELETE') and old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.store_id <> old.store_id) then
    if not exists (
      select 1 from public.store_members
      where store_id = old.store_id and role = 'owner' and user_id <> old.user_id
    ) then
      -- cho phép khi cả cửa hàng bị xóa (cascade)
      if exists (select 1 from public.stores where id = old.store_id) then
        raise exception 'Cửa hàng phải còn ít nhất một owner.' using errcode = '23514';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger guard_store_members before update or delete on public.store_members for each row execute function public.guard_store_members();

create or replace function public.log_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_store uuid;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_store := case when tg_table_name = 'stores' then (v_row ->> 'id')::uuid else (v_row ->> 'store_id')::uuid end;
  insert into public.audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  values (v_store, tg_table_name, coalesce(v_row ->> 'id', v_row ->> 'user_id'), tg_op, auth.uid(),
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['stores','store_members','suppliers','products','import_orders','customers','sales_orders','payments','expenses']
  loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.log_audit()', t);
  end loop;
end $$;

-- Tự tạo profile khi Admin tạo user trong Supabase Auth
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 5. Tính trạng thái thanh toán (khớp công thức trong src/lib/accounting.ts)
-- ---------------------------------------------------------------------------
create or replace function public.recalc_payment_status(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  v_goods bigint;
  v_total bigint;
  v_collected bigint;
  v_refunded bigint;
  v_forfeit bigint;
  v_status text;
  v_prev text;
begin
  select * into o from public.sales_orders where id = p_order;
  if not found then return; end if;
  select coalesce(sum((quantity - returned_quantity)::bigint * selling_price_vnd), 0) into v_goods from public.sales_order_items where sales_order_id = p_order;
  v_total := v_goods + o.customer_shipping_fee_vnd;
  select coalesce(sum(amount_vnd) filter (where kind = 'payment'), 0),
         coalesce(sum(amount_vnd) filter (where kind = 'refund'), 0),
         coalesce(sum(amount_vnd) filter (where kind = 'forfeit'), 0)
    into v_collected, v_refunded, v_forfeit
    from public.payments where sales_order_id = p_order;

  if o.delivery_status = 'cancelled' then
    if v_collected - v_refunded - v_forfeit > 0 then v_status := 'refund_due';
    elsif v_collected > 0 then v_status := 'refunded';
    else v_status := 'unpaid'; end if;
  else
    -- đơn đang hoạt động: tính trên số tiền ròng (đã thu - đã hoàn - giữ lại)
    v_collected := v_collected - v_refunded - v_forfeit;
    if v_collected <= 0 then v_status := 'unpaid';
    elsif v_collected < v_total then v_status := 'partial';
    elsif v_collected = v_total then v_status := 'paid';
    else v_status := 'overpaid'; end if;
  end if;

  v_prev := coalesce(current_setting('naw.trusted_rpc', true), '');
  perform set_config('naw.trusted_rpc', '1', true);
  update public.sales_orders set payment_status = v_status where id = p_order and payment_status <> v_status;
  perform set_config('naw.trusted_rpc', v_prev, true);  -- khôi phục cờ của hàm gọi (không làm mất cờ giữa chừng)
end $$;
revoke all on function public.recalc_payment_status(uuid) from public, anon, authenticated;

create or replace function public.on_payment_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_collected bigint;
  v_refunded bigint;
  v_forfeit bigint;
  v_status text;
begin
  if tg_op = 'INSERT' then
    select delivery_status into v_status from public.sales_orders where id = new.sales_order_id for update;
    if new.kind = 'payment' and v_status = 'cancelled' then
      raise exception 'Đơn đã hủy: không ghi nhận thu thêm.' using errcode = '23514';
    end if;
    if new.kind in ('refund', 'forfeit') then
      select coalesce(sum(amount_vnd) filter (where kind = 'payment'), 0),
             coalesce(sum(amount_vnd) filter (where kind = 'refund'), 0),
             coalesce(sum(amount_vnd) filter (where kind = 'forfeit'), 0)
        into v_collected, v_refunded, v_forfeit
        from public.payments where sales_order_id = new.sales_order_id and id <> new.id;
      if new.amount_vnd > v_collected - v_refunded - v_forfeit then
        raise exception 'Số tiền hoàn/giữ lại vượt quá số tiền khách đã thanh toán.' using errcode = '23514';
      end if;
    end if;
    perform public.recalc_payment_status(new.sales_order_id);
  end if;
  return new;
end $$;
-- BEFORE để chặn giao dịch sai; AFTER để cập nhật trạng thái
create trigger payments_validate before insert on public.payments for each row execute function public.on_payment_change();

create or replace function public.after_payment_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_payment_status(new.sales_order_id);
  return new;
end $$;
create trigger payments_recalc after insert on public.payments for each row execute function public.after_payment_insert();

create or replace function public.after_order_fee_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_payment_status(new.id);
  return null;
end $$;
create trigger sales_orders_fee_recalc after update of customer_shipping_fee_vnd on public.sales_orders
  for each row when (old.customer_shipping_fee_vnd is distinct from new.customer_shipping_fee_vnd)
  execute function public.after_order_fee_change();

-- payments phải cùng store với đơn hàng
create or replace function public.guard_payment_store()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.sales_orders where id = new.sales_order_id and store_id = new.store_id) then
    raise exception 'Đơn hàng không thuộc cửa hàng này.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger payments_store_check before insert on public.payments for each row execute function public.guard_payment_store();

-- liên kết chi phí phải cùng store
create or replace function public.guard_expense_links()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.related_import_order_id is not null and not exists (select 1 from public.import_orders where id = new.related_import_order_id and store_id = new.store_id) then
    raise exception 'Đơn nhập liên quan không thuộc cửa hàng này.' using errcode = '42501';
  end if;
  if new.related_sales_order_id is not null and not exists (select 1 from public.sales_orders where id = new.related_sales_order_id and store_id = new.store_id) then
    raise exception 'Đơn bán liên quan không thuộc cửa hàng này.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger expenses_link_check before insert or update on public.expenses for each row execute function public.guard_expense_links();

-- ---------------------------------------------------------------------------
-- 6. Hàm nghiệp vụ (SECURITY DEFINER + tự kiểm tra quyền)
-- ---------------------------------------------------------------------------
create or replace function public.assert_can_write(p_store uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Chưa đăng nhập.' using errcode = '28000';
  end if;
  if not public.can_write(p_store) then
    raise exception 'Bạn không có quyền thao tác trên cửa hàng này.' using errcode = '42501';
  end if;
end $$;
revoke all on function public.assert_can_write(uuid) from public, anon;

-- 6.0 Sinh mã tự động theo cửa hàng + ngày (giờ Việt Nam): NH-YYMMDD-001 / DH-YYMMDD-001
create or replace function public.next_code(p_store uuid, p_prefix text, p_table text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_day text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMMDD');
  v_base text := p_prefix || '-' || v_day || '-';
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_store::text || p_table || v_day, 0));
  if p_table = 'import_orders' then
    select count(*) into v_n from public.import_orders where store_id = p_store and import_code like v_base || '%';
  else
    select count(*) into v_n from public.sales_orders where store_id = p_store and order_code like v_base || '%';
  end if;
  return v_base || lpad((v_n + 1)::text, 3, '0');
end $$;
revoke all on function public.next_code(uuid, text, text) from public, anon, authenticated;

-- 6.1 Tạo / sửa đơn nhập (kèm dòng hàng). Sửa chỉ được khi đơn còn ở trạng thái "ordered".
-- p: { store_id, id?, expected_version?, import_code?, supplier_id?, supplier_name?, ordered_at, exchange_rate_vnd_per_cny,
--      domestic_shipping_cny, consignment_shipping_vnd?, warehouse_to_home_shipping_vnd?, notes?, items:[{product_id, variant?, quantity, unit_price_cny}] }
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
    if o.status <> 'ordered' then
      raise exception 'Chỉ sửa được đơn nhập chưa nhập kho (có thể cập nhật phí ở trang chi tiết).' using errcode = '23514';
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

-- 6.1b Cập nhật phí ký gửi / ship kho về nhà sau khi nhận hàng (NULL = chưa biết). Có khóa phiên bản.
create or replace function public.update_import_fees(p_id uuid, p_consignment bigint, p_home bigint, p_expected_version integer)
returns void language plpgsql security definer set search_path = public as $$
declare o public.import_orders;
begin
  select * into o from public.import_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.version <> p_expected_version then
    raise exception 'VERSION_CONFLICT: đơn nhập đã được cập nhật ở thiết bị khác' using errcode = '40001';
  end if;
  if (p_consignment is not null and p_consignment < 0) or (p_home is not null and p_home < 0) then
    raise exception 'Phí không được âm.' using errcode = '22023';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  update public.import_orders set consignment_shipping_vnd = p_consignment, warehouse_to_home_shipping_vnd = p_home, version = o.version + 1 where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;

-- 6.2 Nhập kho: cộng tồn, tính giá vốn bình quân gia quyền (idempotent: chỉ chạy được khi status = 'ordered')
-- Giá vốn đơn vị = (CNY dòng × tỷ giá + phần ship nội địa TQ phân bổ theo giá trị dòng) / số lượng.
-- Phí ký gửi và ship kho về nhà KHÔNG vào giá vốn: ghi nhận là "chi phí nhập hàng" theo ngày đặt.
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
  if o.status <> 'ordered' then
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

-- 6.3 Hủy đơn nhập chưa nhập kho
create or replace function public.cancel_import_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.import_orders;
begin
  select * into o from public.import_orders where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đơn nhập.' using errcode = 'P0002'; end if;
  perform public.assert_can_write(o.store_id);
  if o.status <> 'ordered' then
    raise exception 'Chỉ hủy được đơn nhập chưa nhập kho.' using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  update public.import_orders set status = 'cancelled' where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;

-- 6.4 Tạo / sửa đơn bán (kèm dòng hàng + tiền cọc + khách mới nếu cần). KHÔNG trừ tồn kho ở bước này.
-- Sửa chỉ được khi đơn "Chưa giao"; tiền cọc chỉ ghi nhận khi tạo (các khoản sau dùng bảng payments).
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

  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(v_id);
  return v_id;
end $$;

-- 6.5 Đang giao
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
  update public.sales_orders set delivery_status = 'shipping' where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
end $$;

-- 6.6 Giao thành công: trừ tồn kho ĐÚNG MỘT LẦN, chốt giá vốn. Khóa dòng sản phẩm để an toàn nhiều thiết bị.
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

  update public.sales_orders set delivery_status = 'delivered', delivered_at = now() where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(p_id);
end $$;

-- 6.7 Hủy đơn: đơn đã giao -> hoàn tồn (return); đơn chưa giao -> không đụng tới tồn.
create or replace function public.cancel_sales_order(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  r record;
  v_prod public.products;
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
      update public.products set stock_quantity = stock_quantity + r.qty where id = v_prod.id;
      insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, sales_order_id, note)
      values (o.store_id, v_prod.id, 'return', r.qty, r.cost, v_prod.stock_quantity + r.qty, o.id, 'Hoàn hàng do hủy đơn ' || o.order_code);
    end loop;
  end if;

  update public.sales_orders
    set delivery_status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(trim(p_reason), '')
    where id = p_id;
  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(p_id);
end $$;

-- 6.8 Điều chỉnh kho thủ công (chỉ owner)
create or replace function public.adjust_stock(p_product uuid, p_delta integer, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_prod public.products;
begin
  select * into v_prod from public.products where id = p_product for update;
  if not found then raise exception 'Không tìm thấy sản phẩm.' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.is_store_owner(v_prod.store_id) then
    raise exception 'Chỉ owner được điều chỉnh kho.' using errcode = '42501';
  end if;
  if p_delta = 0 then raise exception 'Số lượng điều chỉnh phải khác 0.' using errcode = '22023'; end if;
  if v_prod.stock_quantity + p_delta < 0 then
    raise exception 'Tồn kho sau điều chỉnh không được âm.' using errcode = '23514';
  end if;
  perform set_config('naw.trusted_rpc', '1', true);
  update public.products set stock_quantity = stock_quantity + p_delta where id = p_product;
  insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, note)
  values (v_prod.store_id, p_product, 'adjustment', p_delta, v_prod.avg_cost_vnd, v_prod.stock_quantity + p_delta, coalesce(nullif(trim(p_note), ''), 'Điều chỉnh kho'));
  perform set_config('naw.trusted_rpc', '', true);
end $$;

revoke all on function
  public.save_import_order(jsonb), public.update_import_fees(uuid, bigint, bigint, integer), public.receive_import_order(uuid), public.cancel_import_order(uuid),
  public.save_sales_order(jsonb), public.mark_order_shipping(uuid), public.deliver_sales_order(uuid),
  public.cancel_sales_order(uuid, text), public.adjust_stock(uuid, integer, text)
from public, anon;
grant execute on function
  public.save_import_order(jsonb), public.update_import_fees(uuid, bigint, bigint, integer), public.receive_import_order(uuid), public.cancel_import_order(uuid),
  public.save_sales_order(jsonb), public.mark_order_shipping(uuid), public.deliver_sales_order(uuid),
  public.cancel_sales_order(uuid, text), public.adjust_stock(uuid, integer, text)
to authenticated;

-- ---------------------------------------------------------------------------
-- 7. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.store_members enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.import_orders enable row level security;
alter table public.import_order_items enable row level security;
alter table public.customers enable row level security;
alter table public.sales_orders enable row level security;
alter table public.sales_order_items enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.stock_movements enable row level security;
alter table public.audit_logs enable row level security;

-- profiles: xem hồ sơ của mình và đồng nghiệp cùng cửa hàng; chỉ sửa hồ sơ của mình
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or exists (
    select 1 from public.store_members a join public.store_members b on a.store_id = b.store_id
    where a.user_id = auth.uid() and b.user_id = profiles.id));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- stores: thành viên xem; owner sửa. Không có policy INSERT/DELETE: cửa hàng tạo bằng SQL của quản trị viên.
create policy stores_select on public.stores for select to authenticated using (public.is_store_member(id));
create policy stores_update on public.stores for update to authenticated
  using (public.is_store_owner(id)) with check (public.is_store_owner(id));

-- store_members: thành viên xem danh sách; chỉ owner thêm/sửa/xóa. Không ai tự nâng quyền cho mình.
create policy members_select on public.store_members for select to authenticated using (public.is_store_member(store_id));
create policy members_insert on public.store_members for insert to authenticated with check (public.is_store_owner(store_id));
create policy members_update on public.store_members for update to authenticated
  using (public.is_store_owner(store_id) and user_id <> auth.uid())
  with check (public.is_store_owner(store_id) and user_id <> auth.uid());
create policy members_delete on public.store_members for delete to authenticated
  using (public.is_store_owner(store_id) and user_id <> auth.uid());

-- Các bảng dữ liệu thông thường
create policy suppliers_select on public.suppliers for select to authenticated using (public.is_store_member(store_id));
create policy suppliers_insert on public.suppliers for insert to authenticated with check (public.can_write(store_id));
create policy suppliers_update on public.suppliers for update to authenticated using (public.can_write(store_id)) with check (public.can_write(store_id));
create policy suppliers_delete on public.suppliers for delete to authenticated using (public.is_store_owner(store_id));

create policy customers_select on public.customers for select to authenticated using (public.is_store_member(store_id));
create policy customers_insert on public.customers for insert to authenticated with check (public.can_write(store_id));
create policy customers_update on public.customers for update to authenticated using (public.can_write(store_id)) with check (public.can_write(store_id));
create policy customers_delete on public.customers for delete to authenticated using (public.is_store_owner(store_id));

-- products: không có DELETE (dùng is_active = false để ngừng kinh doanh)
create policy products_select on public.products for select to authenticated using (public.is_store_member(store_id));
create policy products_insert on public.products for insert to authenticated with check (public.can_write(store_id));
create policy products_update on public.products for update to authenticated using (public.can_write(store_id)) with check (public.can_write(store_id));

-- import_orders / sales_orders: tạo qua RPC; sửa thông tin phụ qua UPDATE (trigger chặn cột nhạy cảm); không DELETE
create policy import_orders_select on public.import_orders for select to authenticated using (public.is_store_member(store_id));
create policy import_orders_update on public.import_orders for update to authenticated using (public.can_write(store_id)) with check (public.can_write(store_id));
create policy sales_orders_select on public.sales_orders for select to authenticated using (public.is_store_member(store_id));
create policy sales_orders_update on public.sales_orders for update to authenticated using (public.can_write(store_id)) with check (public.can_write(store_id));

-- dòng hàng, lịch sử kho: chỉ đọc từ client
create policy import_items_select on public.import_order_items for select to authenticated using (public.is_store_member(store_id));
create policy sales_items_select on public.sales_order_items for select to authenticated using (public.is_store_member(store_id));
create policy stock_movements_select on public.stock_movements for select to authenticated using (public.is_store_member(store_id));

-- payments: thêm được, không sửa/xóa (sai thì ghi giao dịch hoàn)
create policy payments_select on public.payments for select to authenticated using (public.is_store_member(store_id));
create policy payments_insert on public.payments for insert to authenticated with check (public.can_write(store_id));

create policy expenses_select on public.expenses for select to authenticated using (public.is_store_member(store_id));
create policy expenses_insert on public.expenses for insert to authenticated with check (public.can_write(store_id));
create policy expenses_update on public.expenses for update to authenticated using (public.can_write(store_id)) with check (public.can_write(store_id));
create policy expenses_delete on public.expenses for delete to authenticated using (public.is_store_owner(store_id));

create policy audit_select on public.audit_logs for select to authenticated using (public.is_store_owner(store_id));

-- Quyền bảng cho role authenticated (RLS vẫn là lớp chặn chính); anon không có quyền gì
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.import_order_items, public.sales_order_items, public.stock_movements, public.audit_logs from authenticated;
revoke insert, delete on public.stores, public.import_orders, public.sales_orders from authenticated;
revoke delete on public.products, public.payments from authenticated;
revoke update on public.payments from authenticated;
-- profiles: chỉ được sửa tên hiển thị và ảnh
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;
revoke insert, delete on public.profiles from authenticated;
grant usage on schema public to authenticated;
alter default privileges in schema public revoke all on tables from anon;

-- ---------------------------------------------------------------------------
-- 8. Storage: bucket riêng tư cho ảnh sản phẩm. Đường dẫn: {store_id}/{tên-file}
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

create policy "product images: member read" on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and public.is_store_member(((storage.foldername(name))[1])::uuid));
create policy "product images: writer insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.can_write(((storage.foldername(name))[1])::uuid));
create policy "product images: writer update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.can_write(((storage.foldername(name))[1])::uuid));
create policy "product images: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_store_owner(((storage.foldername(name))[1])::uuid));

-- Ảnh đại diện: bucket riêng tư, thư mục theo user_id; mỗi người chỉ ghi/xóa ảnh của mình, đồng nghiệp cùng cửa hàng xem được.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

create policy "avatars: self or teammate read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (((storage.foldername(name))[1])::uuid = auth.uid() or exists (
    select 1 from public.store_members a join public.store_members b on a.store_id = b.store_id
    where a.user_id = auth.uid() and b.user_id = ((storage.foldername(name))[1])::uuid)));
create policy "avatars: self insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and ((storage.foldername(name))[1])::uuid = auth.uid());
create policy "avatars: self update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1])::uuid = auth.uid());
create policy "avatars: self delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1])::uuid = auth.uid());

-- ---------------------------------------------------------------------------
-- 9. Khởi tạo cửa hàng đầu tiên (dành cho chủ cửa hàng dùng một mình)
-- Chỉ chạy được khi CHƯA có cửa hàng nào trong hệ thống; người gọi trở thành owner.
-- (Vì vậy phải tắt đăng ký công khai trong Supabase Auth.)
-- ---------------------------------------------------------------------------
create or replace function public.create_first_store(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Chưa đăng nhập.' using errcode = '28000'; end if;
  if exists (select 1 from public.stores) then
    raise exception 'Hệ thống đã có cửa hàng. Hãy nhờ chủ cửa hàng cấp quyền cho tài khoản này.' using errcode = '42501';
  end if;
  insert into public.stores (name) values (coalesce(nullif(trim(p_name), ''), 'Naw Store')) returning id into v_id;
  insert into public.store_members (store_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end $$;
revoke all on function public.create_first_store(text) from public, anon;
grant execute on function public.create_first_store(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Trả hàng một phần (đơn đã giao): hoàn tồn kho, giảm tiền hàng của đơn.
-- Tiền khách đã trả dư sẽ hiện là "số dư cần xử lý"; ghi giao dịch hoàn tiền ở phần Thanh toán.
-- p_items: [{ "item_id": uuid, "quantity": int }]
-- ---------------------------------------------------------------------------
create or replace function public.return_sales_items(p_order uuid, p_items jsonb, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  v_item jsonb;
  r public.sales_order_items;
  v_q integer;
  v_prod public.products;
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
    update public.products set stock_quantity = stock_quantity + v_q where id = v_prod.id;
    insert into public.stock_movements (store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after, sales_order_id, note)
    values (o.store_id, v_prod.id, 'return', v_q, r.unit_cost_vnd_snapshot, v_prod.stock_quantity + v_q,
            o.id, coalesce(nullif(trim(p_note), ''), 'Khách trả hàng') || ' – đơn ' || o.order_code);
  end loop;
  perform set_config('naw.trusted_rpc', '', true);
  perform public.recalc_payment_status(p_order);
end $$;
revoke all on function public.return_sales_items(uuid, jsonb, text) from public, anon;
grant execute on function public.return_sales_items(uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Quản lý thành viên: owner thêm người đã có tài khoản (tạo trong Supabase Auth) theo email
-- ---------------------------------------------------------------------------
create or replace function public.add_store_member(p_store uuid, p_email text, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if auth.uid() is null or not public.is_store_owner(p_store) then
    raise exception 'Chỉ chủ cửa hàng được thêm thành viên.' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'staff', 'viewer') then raise exception 'Vai trò không hợp lệ.' using errcode = '22023'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'Chưa có tài khoản với email này. Hãy tạo user trong Supabase (Authentication > Users) trước.' using errcode = 'P0002';
  end if;
  if v_user = auth.uid() then raise exception 'Bạn đã là thành viên của cửa hàng.' using errcode = '23514'; end if;
  insert into public.store_members (store_id, user_id, role) values (p_store, v_user, p_role)
  on conflict (store_id, user_id) do update set role = excluded.role;
end $$;
revoke all on function public.add_store_member(uuid, text, text) from public, anon;
grant execute on function public.add_store_member(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Realtime (chỉ có trên Supabase): các bảng chính phát sự kiện để các thiết bị tự làm mới.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['products','sales_orders','sales_order_items','payments','import_orders','customers','expenses']
    loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 13. Gỡ thành viên (chỉ owner; không gỡ chính mình, không gỡ owner cuối cùng)
-- ---------------------------------------------------------------------------
create or replace function public.remove_store_member(p_store uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_store_owner(p_store) then
    raise exception 'Chỉ chủ cửa hàng được gỡ thành viên.' using errcode = '42501';
  end if;
  if p_user = auth.uid() then raise exception 'Không thể tự gỡ chính mình.' using errcode = '23514'; end if;
  delete from public.store_members where store_id = p_store and user_id = p_user;
end $$;
revoke all on function public.remove_store_member(uuid, uuid) from public, anon;
grant execute on function public.remove_store_member(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 14. Củng cố bảo mật: hàm trigger không cần (và không nên) gọi được từ bên ngoài.
-- Trigger vẫn chạy bình thường vì Postgres không kiểm tra EXECUTE khi kích hoạt trigger.
-- ---------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'pg_catalog.trigger'::regtype
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
