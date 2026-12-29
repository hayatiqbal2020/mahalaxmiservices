-- Mahalaxmi Services: database setup.
-- Run once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Safe to run again.

-- 1. Enquiries sent from the website form --------------------------------
create table if not exists public.enquiry (
  id         bigint generated always as identity primary key,
  name       text not null check (char_length(name) between 1 and 120),
  phone      text not null check (char_length(phone) between 5 and 20),
  email      text check (email is null or char_length(email) <= 200),
  service    text check (service is null or char_length(service) <= 120),
  message    text check (message is null or char_length(message) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists enquiry_created_at_idx on public.enquiry (created_at desc);

-- Follow-up fields (status, notes) are added by 002_enquiry_followup.sql,
-- which runs at the end of this file.

-- 2. Admin users -----------------------------------------------------------
-- Login itself lives in auth.users (managed by Supabase). This table holds
-- one row per login with the details the admin panel shows and edits.
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text not null default '' check (char_length(full_name) <= 120),
  phone      text not null default '' check (char_length(phone) <= 20),
  is_active  boolean not null default false,
  created_at timestamptz not null default now()
);

-- A new sign-up gets a profile automatically. The very first account is
-- activated straight away (it is the owner); every later account stays
-- inactive until an active admin switches it on in the Users page.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, phone, is_active)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120),
    left(coalesce(new.raw_user_meta_data ->> 'phone', ''), 20),
    not exists (select 1 from public.profiles)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Accounts that already existed before this script ran.
insert into public.profiles (id, email, full_name, is_active)
select u.id, coalesce(u.email, ''), left(coalesce(u.raw_user_meta_data ->> 'full_name', ''), 120), false
from auth.users u
on conflict (id) do nothing;

-- If nobody is active yet, activate the oldest account so someone can get in.
update public.profiles set is_active = true
where id = (select id from public.profiles order by created_at limit 1)
  and not exists (select 1 from public.profiles where is_active);

-- True when the signed-in user is an active admin.
create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and is_active
  );
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.is_active_admin() from public, anon;
grant execute on function public.is_active_admin() to authenticated;

-- 3. Who may do what (row level security) ----------------------------------
alter table public.enquiry  enable row level security;
alter table public.profiles enable row level security;

revoke all on public.enquiry, public.profiles from anon, authenticated;
grant insert on public.enquiry to anon, authenticated;          -- website form
grant select on public.enquiry to authenticated;                -- admin panel
grant select on public.profiles to authenticated;
grant update (full_name, phone, is_active) on public.profiles to authenticated;

drop policy if exists "Anyone can send an enquiry" on public.enquiry;
create policy "Anyone can send an enquiry" on public.enquiry
  for insert to anon, authenticated with check (true);

drop policy if exists "Active admins read enquiries" on public.enquiry;
create policy "Active admins read enquiries" on public.enquiry
  for select to authenticated using ((select public.is_active_admin()));

drop policy if exists "Read own profile, admins read all" on public.profiles;
create policy "Read own profile, admins read all" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_active_admin()));

drop policy if exists "Active admins update profiles" on public.profiles;
create policy "Active admins update profiles" on public.profiles
  for update to authenticated
  using ((select public.is_active_admin()))
  with check (true);

-- 4. Enquiry follow-up (same as supabase/002_enquiry_followup.sql) -------

alter table public.enquiry
  add column if not exists status text not null default 'new',
  add column if not exists notes text not null default '',
  add column if not exists updated_at timestamptz;

alter table public.enquiry drop constraint if exists enquiry_status_check;
alter table public.enquiry add constraint enquiry_status_check
  check (status in ('new', 'contacted', 'quoted', 'won', 'lost'));
alter table public.enquiry drop constraint if exists enquiry_notes_check;
alter table public.enquiry add constraint enquiry_notes_check
  check (char_length(notes) <= 4000);

create index if not exists enquiry_status_idx on public.enquiry (status);

-- Admins may change the follow-up fields and correct what the customer sent
-- (same as supabase/003_enquiry_edit.sql).
grant update (status, notes, updated_at) on public.enquiry to authenticated;
grant update (name, phone, email, service, message) on public.enquiry to authenticated;

drop policy if exists "Active admins update enquiries" on public.enquiry;
create policy "Active admins update enquiries" on public.enquiry
  for update to authenticated
  using ((select public.is_active_admin()))
  with check ((select public.is_active_admin()));

-- 5. Deleting enquiries (same as supabase/004_enquiry_delete.sql) ---------
grant delete on public.enquiry to authenticated;

drop policy if exists "Active admins delete enquiries" on public.enquiry;
create policy "Active admins delete enquiries" on public.enquiry
  for delete to authenticated using ((select public.is_active_admin()));

-- 6. Enquiry source (same as supabase/005_enquiry_source.sql) -------------
alter table public.enquiry
  add column if not exists source text not null default 'website';

alter table public.enquiry drop constraint if exists enquiry_source_check;
alter table public.enquiry add constraint enquiry_source_check
  check (source in ('website', 'phone', 'email'));

grant update (source) on public.enquiry to authenticated;

-- 7. Products & Services (same as supabase/006_products.sql) ---------------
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

-- 8. Quotations (same as supabase/007_quotations.sql) ---------------------
-- Logo and signature pictures. A picture is never changed: a new upload gets
-- a new id, so old quotations keep the picture they were made with.
create table if not exists public.quotation_images (
  id         text primary key, -- fingerprint (sha256) of the picture
  type       text not null check (type in ('image/png', 'image/jpeg')),
  data       text not null check (char_length(data) <= 420000), -- base64, about 300 KB
  created_at timestamptz not null default now()
);

-- One row with the business details printed on new quotations.
create table if not exists public.quotation_settings (
  id             integer primary key default 1 check (id = 1),
  name           text not null default '' check (char_length(name) <= 160),
  address        text not null default '' check (char_length(address) <= 500),
  phone          text not null default '' check (char_length(phone) <= 40),
  email          text not null default '' check (char_length(email) <= 200),
  state          text not null default '' check (char_length(state) <= 60),
  gstin          text not null default '' check (gstin ~ '^([0-9]{2}[A-Z0-9]{13})?$'),
  account_name   text not null default '' check (char_length(account_name) <= 160),
  bank_name      text not null default '' check (char_length(bank_name) <= 160),
  account_number text not null default '' check (char_length(account_number) <= 40),
  ifsc           text not null default '' check (char_length(ifsc) <= 11),
  upi_id         text not null default '' check (char_length(upi_id) <= 100),
  logo_id        text references public.quotation_images (id),
  signature_id   text references public.quotation_images (id),
  terms          text not null default '' check (char_length(terms) <= 4000),
  validity_days  integer not null default 15 check (validity_days between 0 and 365),
  number_prefix  text not null default 'QTN' check (number_prefix ~ '^[A-Z0-9]{1,10}$'),
  updated_at     timestamptz not null default now()
);
insert into public.quotation_settings (id, name, address, phone, email, state, gstin)
values (1, 'Mahalaxmi Services',
        'Mahmood Gali, Sirat Nagar, Neori Vikas, Ranchi, Jharkhand 835217',
        '+91 9304126825', 'mahalaxmiservices2027@gmail.com', 'Jharkhand', '20ACJFM2800M1ZG')
on conflict (id) do nothing;

-- The last number given out in each year. Only ever goes up.
create table if not exists public.quotation_counters (
  year integer primary key,
  last integer not null
);

create table if not exists public.quotations (
  id               bigint generated always as identity primary key,
  number           text not null,
  revision         integer not null default 0 check (revision >= 0),
  enquiry_id       bigint references public.enquiry (id) on delete set null,
  status           text not null default 'draft'
                     check (status in ('draft', 'sent', 'accepted', 'rejected', 'superseded')),
  customer_name    text not null check (char_length(btrim(customer_name)) between 1 and 120),
  company          text not null default '' check (char_length(company) <= 160),
  phone            text not null check (char_length(phone) between 10 and 20),
  email            text not null default '' check (char_length(email) <= 200),
  billing_address  text not null default '' check (char_length(billing_address) <= 500),
  site_address     text not null default '' check (char_length(site_address) <= 500),
  customer_state   text not null check (char_length(customer_state) between 1 and 60),
  customer_gstin   text not null default '' check (customer_gstin ~ '^([0-9]{2}[A-Z0-9]{13})?$'),
  service          text not null default '' check (char_length(service) <= 120),
  quote_date       date not null,
  valid_until      date not null check (valid_until >= quote_date),
  discount_type    text not null default 'percent' check (discount_type in ('percent', 'fixed')),
  discount_value   numeric(14, 2) not null default 0 check (discount_value >= 0),
  transport_amount numeric(14, 2) not null default 0 check (transport_amount >= 0),
  transport_gst    numeric(5, 2) check (transport_gst between 0 and 100),
  fitting_amount   numeric(14, 2) not null default 0 check (fitting_amount >= 0),
  fitting_gst      numeric(5, 2) check (fitting_gst between 0 and 100),
  tax_type         text not null check (tax_type in ('none', 'cgst_sgst', 'igst')),
  subtotal         numeric(14, 2) not null check (subtotal >= 0),
  discount_amount  numeric(14, 2) not null check (discount_amount between 0 and subtotal),
  taxable_total    numeric(14, 2) not null,
  cgst             numeric(14, 2) not null default 0,
  sgst             numeric(14, 2) not null default 0,
  igst             numeric(14, 2) not null default 0,
  round_off        numeric(4, 2) not null check (round_off between -0.5 and 0.5),
  grand_total      numeric(14, 2) not null check (grand_total = trunc(grand_total)),
  terms            text not null default '' check (char_length(terms) <= 4000),
  internal_notes   text not null default '' check (char_length(internal_notes) <= 4000),
  business         jsonb not null, -- copy of the business details
  share_token      text not null unique default
                     replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  share_enabled    boolean not null default true,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  sent_at          timestamptz,
  accepted_at      timestamptz,
  rejected_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (number, revision),
  -- The stored figures must add up.
  check (taxable_total = subtotal - discount_amount + transport_amount + fitting_amount),
  check (grand_total = taxable_total + cgst + sgst + igst + round_off),
  check (cgst = sgst),
  check (tax_type = 'cgst_sgst' or cgst = 0),
  check (tax_type = 'igst' or igst = 0)
);
create index if not exists quotations_created_at_idx on public.quotations (created_at desc);
create index if not exists quotations_enquiry_idx on public.quotations (enquiry_id);

create table if not exists public.quotation_items (
  id             bigint generated always as identity primary key,
  quotation_id   bigint not null references public.quotations (id) on delete cascade,
  product_id     bigint references public.products (id), -- empty for a custom item
  sort_order     integer not null,
  name           text not null check (char_length(btrim(name)) between 1 and 160),
  size           text not null default '' check (char_length(size) <= 40),
  description    text not null default '' check (char_length(description) <= 1000),
  unit           text not null check (unit in ('Nos', 'Kg', 'Set', 'Visit', 'Year', 'Job')),
  hsn_sac        text not null default '' check (hsn_sac ~ '^([0-9]{4,8})?$'),
  quantity       numeric(8, 2) not null check (quantity > 0),
  rate           numeric(12, 2) not null check (rate >= 0),
  gst_percent    numeric(5, 2) check (gst_percent between 0 and 100),
  taxable_amount numeric(14, 2) not null, -- after its share of the discount
  tax_amount     numeric(14, 2) not null,
  line_total     numeric(14, 2) not null,
  check (line_total = taxable_amount + tax_amount)
);
create index if not exists quotation_items_quotation_idx on public.quotation_items (quotation_id);
create index if not exists quotation_items_product_idx on public.quotation_items (product_id);

-- Active admins can read. All changes go through the functions below, which
-- keep the rules: only drafts change, numbers are never reused.
alter table public.quotation_images   enable row level security;
alter table public.quotation_settings enable row level security;
alter table public.quotation_counters enable row level security;
alter table public.quotations         enable row level security;
alter table public.quotation_items    enable row level security;
revoke all on public.quotation_images, public.quotation_settings, public.quotation_counters,
              public.quotations, public.quotation_items from anon, authenticated;
grant select on public.quotation_images, public.quotation_settings,
                public.quotations, public.quotation_items to authenticated;

drop policy if exists "Active admins read" on public.quotation_images;
create policy "Active admins read" on public.quotation_images
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists "Active admins read" on public.quotation_settings;
create policy "Active admins read" on public.quotation_settings
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists "Active admins read" on public.quotations;
create policy "Active admins read" on public.quotations
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists "Active admins read" on public.quotation_items;
create policy "Active admins read" on public.quotation_items
  for select to authenticated using ((select public.is_active_admin()));

-- Revisions of one quotation count once.
create or replace function public.product_quotation_count(p_id bigint)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(distinct q.number)::integer
  from public.quotation_items i join public.quotations q on q.id = i.quotation_id
  where i.product_id = p_id;
$$;

-- Used inside the functions below ------------------------------------------
create or replace function public.quotation_admin_only()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not public.is_active_admin() then
    raise exception 'Not allowed.' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- The next number of the quotation date's year. Two people saving at the same
-- moment wait for each other here, so they can never get the same number.
create or replace function public.next_quotation_number(p_date date)
returns text
language plpgsql
set search_path = ''
as $$
declare
  y integer := extract(year from p_date);
  n integer;
  prefix text;
begin
  select number_prefix into prefix from public.quotation_settings where id = 1;
  insert into public.quotation_counters as c (year, last) values (y, 1)
    on conflict (year) do update set last = c.last + 1
    returning last into n;
  return coalesce(prefix, 'QTN') || '-' || y || '-' || lpad(n::text, greatest(3, length(n::text)), '0');
end;
$$;

-- Saves a new quotation (p_id is null) or a draft, with all its items.
create or replace function public.save_quotation(p_id bigint, p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quotations;
  v public.quotations := jsonb_populate_record(null::public.quotations, p);
begin
  perform public.quotation_admin_only();
  if jsonb_array_length(p -> 'items') is null or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'A quotation needs at least one item.' using errcode = 'check_violation';
  end if;

  if p_id is null then
    insert into public.quotations (
      number, enquiry_id, customer_name, company, phone, email, billing_address, site_address,
      customer_state, customer_gstin, service, quote_date, valid_until, discount_type, discount_value,
      transport_amount, transport_gst, fitting_amount, fitting_gst, tax_type, subtotal, discount_amount,
      taxable_total, cgst, sgst, igst, round_off, grand_total, terms, internal_notes, business)
    values (
      public.next_quotation_number(v.quote_date), v.enquiry_id, v.customer_name, v.company, v.phone, v.email,
      v.billing_address, v.site_address, v.customer_state, v.customer_gstin, v.service, v.quote_date,
      v.valid_until, v.discount_type, v.discount_value, v.transport_amount, v.transport_gst, v.fitting_amount,
      v.fitting_gst, v.tax_type, v.subtotal, v.discount_amount, v.taxable_total, v.cgst, v.sgst, v.igst,
      v.round_off, v.grand_total, v.terms, v.internal_notes, v.business)
    returning * into q;
  else
    select * into q from public.quotations where id = p_id for update;
    if not found then
      raise exception 'Quotation not found.' using errcode = 'no_data_found';
    end if;
    if q.status <> 'draft' then
      raise exception 'Only drafts can be edited.' using errcode = 'object_not_in_prerequisite_state';
    end if;
    update public.quotations set
      enquiry_id = v.enquiry_id, customer_name = v.customer_name, company = v.company, phone = v.phone,
      email = v.email, billing_address = v.billing_address, site_address = v.site_address,
      customer_state = v.customer_state, customer_gstin = v.customer_gstin, service = v.service,
      quote_date = v.quote_date, valid_until = v.valid_until, discount_type = v.discount_type,
      discount_value = v.discount_value, transport_amount = v.transport_amount, transport_gst = v.transport_gst,
      fitting_amount = v.fitting_amount, fitting_gst = v.fitting_gst, tax_type = v.tax_type,
      subtotal = v.subtotal, discount_amount = v.discount_amount, taxable_total = v.taxable_total,
      cgst = v.cgst, sgst = v.sgst, igst = v.igst, round_off = v.round_off, grand_total = v.grand_total,
      terms = v.terms, internal_notes = v.internal_notes, business = v.business, updated_at = now()
    where id = p_id;
    delete from public.quotation_items where quotation_id = p_id;
  end if;

  insert into public.quotation_items (
    quotation_id, product_id, sort_order, name, size, description, unit, hsn_sac,
    quantity, rate, gst_percent, taxable_amount, tax_amount, line_total)
  select q.id, i.product_id, x.ordinality, i.name, i.size, i.description, i.unit, i.hsn_sac,
         i.quantity, i.rate, i.gst_percent, i.taxable_amount, i.tax_amount, i.line_total
  from jsonb_array_elements(p -> 'items') with ordinality x,
       jsonb_populate_record(null::public.quotation_items, x.value) i;
  return q.id;
end;
$$;

-- draft -> sent -> accepted or rejected. Sending also moves the enquiry to
-- "Quoted", unless it is already further along (won or lost).
create or replace function public.set_quotation_status(p_id bigint, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quotations;
begin
  perform public.quotation_admin_only();
  select * into q from public.quotations where id = p_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'no_data_found';
  end if;
  if not coalesce((q.status = 'draft' and p_status = 'sent')
      or (q.status = 'sent' and p_status in ('accepted', 'rejected')), false) then
    raise exception 'The status cannot change from % to %.', q.status, p_status
      using errcode = 'object_not_in_prerequisite_state';
  end if;
  if p_status = 'sent' and q.tax_type <> 'none' and (
       exists (select 1 from public.quotation_items where quotation_id = p_id and gst_percent is null)
       or (q.transport_amount > 0 and q.transport_gst is null)
       or (q.fitting_amount > 0 and q.fitting_gst is null)) then
    raise exception 'GST percent is missing.' using errcode = 'not_null_violation';
  end if;

  update public.quotations set
    status      = p_status,
    sent_at     = case when p_status = 'sent' then now() else sent_at end,
    accepted_at = case when p_status = 'accepted' then now() end,
    rejected_at = case when p_status = 'rejected' then now() end,
    updated_at  = now()
  where id = p_id;
  if p_status = 'sent' then
    update public.enquiry set status = 'quoted', updated_at = now()
    where id = q.enquiry_id and status in ('new', 'contacted');
  end if;
end;
$$;

-- Copies a quotation into a new draft and returns its id.
--   'revise':    same number, next revision; the sent one becomes superseded.
--   'duplicate': a new number.
create or replace function public.copy_quotation(p_id bigint, p_mode text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quotations;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  new_id bigint;
begin
  perform public.quotation_admin_only();
  if p_mode is null or p_mode not in ('revise', 'duplicate') then
    raise exception 'Unknown copy mode.' using errcode = 'invalid_parameter_value';
  end if;
  select * into q from public.quotations where id = p_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'no_data_found';
  end if;
  if p_mode = 'revise' then
    if q.status <> 'sent' then
      raise exception 'Only a sent quotation can be revised.' using errcode = 'object_not_in_prerequisite_state';
    end if;
    update public.quotations set status = 'superseded', updated_at = now() where id = p_id;
    q.revision := q.revision + 1;
  else
    q.number := public.next_quotation_number(today);
    q.revision := 0;
  end if;

  insert into public.quotations (
    number, revision, enquiry_id, customer_name, company, phone, email, billing_address, site_address,
    customer_state, customer_gstin, service, quote_date, valid_until, discount_type, discount_value,
    transport_amount, transport_gst, fitting_amount, fitting_gst, tax_type, subtotal, discount_amount,
    taxable_total, cgst, sgst, igst, round_off, grand_total, terms, internal_notes, business)
  values (
    q.number, q.revision, q.enquiry_id, q.customer_name, q.company, q.phone, q.email, q.billing_address,
    q.site_address, q.customer_state, q.customer_gstin, q.service, today,
    today + (q.valid_until - q.quote_date), -- valid for as many days as before
    q.discount_type, q.discount_value, q.transport_amount, q.transport_gst, q.fitting_amount, q.fitting_gst,
    q.tax_type, q.subtotal, q.discount_amount, q.taxable_total, q.cgst, q.sgst, q.igst, q.round_off,
    q.grand_total, q.terms, q.internal_notes, q.business)
  returning id into new_id;
  insert into public.quotation_items (
    quotation_id, product_id, sort_order, name, size, description, unit, hsn_sac,
    quantity, rate, gst_percent, taxable_amount, tax_amount, line_total)
  select new_id, product_id, sort_order, name, size, description, unit, hsn_sac,
         quantity, rate, gst_percent, taxable_amount, tax_amount, line_total
  from public.quotation_items where quotation_id = p_id;
  return new_id;
end;
$$;

-- Deletes a draft. If it was a revision, the version before it is the current
-- one again.
create or replace function public.delete_quotation(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quotations;
begin
  perform public.quotation_admin_only();
  select * into q from public.quotations where id = p_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'no_data_found';
  end if;
  if q.status <> 'draft' then
    raise exception 'Only drafts can be deleted.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  delete from public.quotations where id = p_id;
  if q.revision > 0 then
    update public.quotations set status = 'sent', updated_at = now()
    where number = q.number and revision = q.revision - 1 and status = 'superseded';
  end if;
end;
$$;

create or replace function public.set_quotation_share(p_id bigint, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.quotation_admin_only();
  update public.quotations set share_enabled = p_enabled where id = p_id;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'no_data_found';
  end if;
end;
$$;

-- p.logo and p.signature: {"type", "data"} for a new picture, null to remove
-- it, or left out to keep the current one.
create or replace function public.save_quotation_settings(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.quotation_settings := jsonb_populate_record(null::public.quotation_settings, p);
  which text;
  picture jsonb;
  picture_id text;
begin
  perform public.quotation_admin_only();
  update public.quotation_settings set
    name = v.name, address = v.address, phone = v.phone, email = v.email, state = v.state, gstin = v.gstin,
    account_name = v.account_name, bank_name = v.bank_name, account_number = v.account_number,
    ifsc = v.ifsc, upi_id = v.upi_id, terms = v.terms, validity_days = v.validity_days,
    number_prefix = v.number_prefix, updated_at = now()
  where id = 1;
  foreach which in array array['logo', 'signature'] loop
    continue when not p ? which;
    picture := p -> which;
    picture_id := null;
    if jsonb_typeof(picture) = 'object' then
      picture_id := encode(sha256(decode(picture ->> 'data', 'base64')), 'hex');
      insert into public.quotation_images (id, type, data)
      values (picture_id, picture ->> 'type', picture ->> 'data')
      on conflict (id) do nothing;
    end if;
    if which = 'logo' then
      update public.quotation_settings set logo_id = picture_id where id = 1;
    else
      update public.quotation_settings set signature_id = picture_id where id = 1;
    end if;
  end loop;
end;
$$;

-- What a customer sees through the private link: this one quotation, without
-- internal notes, ids or anything else from the admin panel.
create or replace function public.public_quotation(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'quotation', to_jsonb(q) - array['id', 'internal_notes', 'created_by', 'enquiry_id', 'share_token',
                                     'share_enabled', 'created_at', 'updated_at'],
    'items', (
      select jsonb_agg(to_jsonb(i) - array['id', 'quotation_id', 'product_id'] order by i.sort_order)
      from public.quotation_items i where i.quotation_id = q.id),
    'images', (
      select coalesce(jsonb_object_agg(m.id, jsonb_build_object('type', m.type, 'data', m.data)), '{}')
      from public.quotation_images m where m.id in (q.business ->> 'logo_id', q.business ->> 'signature_id')))
  from public.quotations q
  where q.share_token = p_token and q.share_enabled;
$$;

revoke all on function
  public.product_quotation_count(bigint), public.quotation_admin_only(), public.next_quotation_number(date),
  public.save_quotation(bigint, jsonb), public.set_quotation_status(bigint, text),
  public.copy_quotation(bigint, text), public.delete_quotation(bigint),
  public.set_quotation_share(bigint, boolean), public.save_quotation_settings(jsonb),
  public.public_quotation(text)
from public, anon, authenticated;
grant execute on function
  public.product_quotation_count(bigint), public.save_quotation(bigint, jsonb),
  public.set_quotation_status(bigint, text), public.copy_quotation(bigint, text),
  public.delete_quotation(bigint), public.set_quotation_share(bigint, boolean),
  public.save_quotation_settings(jsonb)
to authenticated;
grant execute on function public.public_quotation(text) to anon, authenticated;

-- 9. Wholesale price (same as supabase/008_wholesale_price.sql) -----------

alter table public.products
  add column if not exists wholesale_price numeric(12, 2) check (wholesale_price >= 0); -- before GST, null = not set

-- 10. Short customer links (same as supabase/009_short_links.sql) --------

-- 12 letters and digits picked at random from 32 (60 random bits): far too many
-- to guess. l, o, 0 and 1 are left out because they are easy to misread.
create or replace function public.new_share_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('abcdefghijkmnpqrstuvwxyz23456789', (get_byte(r.bytes, n) & 31) + 1, 1), '')
  from (select sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')) as bytes) r,
       generate_series(0, 11) n;
$$;
revoke all on function public.new_share_code() from public, anon, authenticated;

alter table public.quotations alter column share_token set default public.new_share_code();
-- Quotations made before this update get a short code too.
update public.quotations set share_token = public.new_share_code() where char_length(share_token) = 64;
