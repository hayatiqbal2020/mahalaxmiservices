-- Products & Services: the price list used in the admin panel (one row per
-- size or variant). Quotations will pick their items from here.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- (Already included in schema.sql for new projects.)

create table if not exists public.products (
  id           bigint generated always as identity primary key,
  type         text not null check (type in ('product', 'service')),
  category     text not null check (category in
                 ('Extinguisher', 'Refilling', 'Hydro Testing', 'AMC', 'Spare Part', 'Other')),
  name         text not null check (char_length(btrim(name)) between 1 and 160),
  size         text not null default '' check (char_length(size) <= 40), -- '' = no size
  unit         text not null check (unit in ('Nos', 'Kg', 'Set', 'Visit', 'Year', 'Job')),
  hsn_sac      text check (hsn_sac ~ '^[0-9]{4,8}$'),
  default_rate numeric(12, 2) not null check (default_rate >= 0), -- before GST
  gst_percent  numeric(5, 2) check (gst_percent between 0 and 100),
  description  text check (char_length(description) <= 1000),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- No duplicates of type + category + name + size. Letter case and extra
-- spaces are ignored, and an empty size counts as a value.
create unique index if not exists products_no_duplicates on public.products (
  type,
  category,
  lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))),
  lower(btrim(regexp_replace(size, '\s+', ' ', 'g')))
);

-- Only active admins may see or change the price list.
alter table public.products enable row level security;
revoke all on public.products from anon, authenticated;
grant select, insert, update, delete on public.products to authenticated;

drop policy if exists "Active admins manage products" on public.products;
create policy "Active admins manage products" on public.products
  for all to authenticated
  using ((select public.is_active_admin()))
  with check ((select public.is_active_admin()));

-- How many quotations use an item. An item in use cannot be deleted. Counts 0
-- until the quotations update has created the quotation_items table.
create or replace function public.product_quotation_count(p_id bigint)
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  used integer := 0;
begin
  if to_regclass('public.quotation_items') is not null then
    execute 'select count(distinct quotation_id) from public.quotation_items where product_id = $1'
      into used using p_id;
  end if;
  return used;
end;
$$;
revoke all on function public.product_quotation_count(bigint) from public, anon;
grant execute on function public.product_quotation_count(bigint) to authenticated;

-- The same rule inside the database, so no request can get around it.
create or replace function public.keep_used_products()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.product_quotation_count(old.id) > 0 then
    raise exception 'This item is used in a quotation.' using errcode = 'foreign_key_violation';
  end if;
  return old;
end;
$$;
revoke all on function public.keep_used_products() from public, anon, authenticated;

drop trigger if exists keep_used_products on public.products;
create trigger keep_used_products
  before delete on public.products
  for each row execute function public.keep_used_products();
