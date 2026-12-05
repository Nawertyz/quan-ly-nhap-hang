-- ===========================================================================
-- 002 – Loại sản phẩm (danh mục) do chủ cửa hàng tự quản lý
-- Chạy MỘT LẦN trong Supabase SQL Editor, sau 001_initial_schema.sql.
-- Cột products.category vẫn là text (giữ nguyên dữ liệu & nhập Excel cũ);
-- bảng này là DANH SÁCH LỰA CHỌN cho ô "Loại sản phẩm".
-- ===========================================================================

create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Không trùng tên trong cùng cửa hàng (không phân biệt hoa thường)
create unique index if not exists product_categories_store_name_uq
  on public.product_categories (store_id, lower(btrim(name)));

alter table public.product_categories enable row level security;

-- Mọi thành viên xem được; chỉ owner thêm / sửa / xóa
drop policy if exists product_categories_select on public.product_categories;
drop policy if exists product_categories_insert on public.product_categories;
drop policy if exists product_categories_update on public.product_categories;
drop policy if exists product_categories_delete on public.product_categories;
create policy product_categories_select on public.product_categories for select to authenticated using (public.is_store_member(store_id));
create policy product_categories_insert on public.product_categories for insert to authenticated with check (public.is_store_owner(store_id));
create policy product_categories_update on public.product_categories for update to authenticated using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
create policy product_categories_delete on public.product_categories for delete to authenticated using (public.is_store_owner(store_id));

grant select, insert, update, delete on public.product_categories to authenticated;

-- Cập nhật updated_at, ghi nhật ký thao tác
drop trigger if exists touch_product_categories on public.product_categories;
create trigger touch_product_categories before update on public.product_categories for each row execute function public.touch_updated_at();
drop trigger if exists audit_product_categories on public.product_categories;
create trigger audit_product_categories after insert or update or delete on public.product_categories for each row execute function public.log_audit();

-- Không cho chuyển loại sang cửa hàng khác
create or replace function public.guard_product_categories()
returns trigger language plpgsql as $$
begin
  new.name := btrim(new.name);
  if tg_op = 'UPDATE' and new.store_id <> old.store_id then
    raise exception 'Không được chuyển loại sản phẩm sang cửa hàng khác.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_product_categories on public.product_categories;
create trigger guard_product_categories before insert or update on public.product_categories for each row execute function public.guard_product_categories();

-- ---------------------------------------------------------------------------
-- Đổi tên loại: cập nhật luôn các sản phẩm đang dùng loại đó (chỉ owner)
-- ---------------------------------------------------------------------------
create or replace function public.rename_product_category(p_id uuid, p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.product_categories; v_new text := btrim(coalesce(p_name, ''));
begin
  select * into c from public.product_categories where id = p_id for update;
  if not found then raise exception 'Không tìm thấy loại sản phẩm.' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.is_store_owner(c.store_id) then
    raise exception 'Chỉ chủ cửa hàng được sửa loại sản phẩm.' using errcode = '42501';
  end if;
  if char_length(v_new) not between 1 and 60 then
    raise exception 'Tên loại phải từ 1 đến 60 ký tự.' using errcode = '22023';
  end if;
  if exists (select 1 from public.product_categories
             where store_id = c.store_id and id <> c.id and lower(btrim(name)) = lower(v_new)) then
    raise exception 'Đã có loại sản phẩm tên "%".', v_new using errcode = '23505';
  end if;
  update public.products set category = v_new
   where store_id = c.store_id and lower(btrim(category)) = lower(btrim(c.name));
  update public.product_categories set name = v_new where id = c.id;
end $$;

-- ---------------------------------------------------------------------------
-- Xóa loại: sản phẩm đang dùng loại đó chuyển về "chưa phân loại" (chỉ owner)
-- ---------------------------------------------------------------------------
create or replace function public.delete_product_category(p_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare c public.product_categories; v_count integer;
begin
  select * into c from public.product_categories where id = p_id for update;
  if not found then raise exception 'Không tìm thấy loại sản phẩm.' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.is_store_owner(c.store_id) then
    raise exception 'Chỉ chủ cửa hàng được xóa loại sản phẩm.' using errcode = '42501';
  end if;
  update public.products set category = null
   where store_id = c.store_id and lower(btrim(category)) = lower(btrim(c.name));
  get diagnostics v_count = row_count;
  delete from public.product_categories where id = c.id;
  return v_count;
end $$;

revoke all on function public.rename_product_category(uuid, text), public.delete_product_category(uuid) from public, anon;
grant execute on function public.rename_product_category(uuid, text), public.delete_product_category(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Dữ liệu ban đầu
-- 1) Đưa các loại đang gõ tay trong sản phẩm vào danh sách
-- 2) Thêm vài loại gợi ý (chủ cửa hàng sửa / xóa / thêm tùy ý)
-- ---------------------------------------------------------------------------
insert into public.product_categories (store_id, name)
select distinct on (store_id, lower(btrim(category))) store_id, btrim(category)
from public.products
where category is not null and btrim(category) <> ''
on conflict do nothing;

insert into public.product_categories (store_id, name)
select s.id, d.name
from public.stores s
cross join (values ('Xe ô tô'), ('Xe máy'), ('Hoa')) as d(name)
on conflict do nothing;

-- Cửa hàng tạo mới cũng có sẵn vài loại gợi ý
create or replace function public.seed_default_categories()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.product_categories (store_id, name)
  values (new.id, 'Xe ô tô'), (new.id, 'Xe máy'), (new.id, 'Hoa')
  on conflict do nothing;
  return new;
end $$;
revoke all on function public.seed_default_categories() from public, anon, authenticated;
drop trigger if exists seed_categories on public.stores;
create trigger seed_categories after insert on public.stores for each row execute function public.seed_default_categories();

-- Đồng bộ thời gian thực giữa các thiết bị (chỉ có trên Supabase)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.product_categories;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
