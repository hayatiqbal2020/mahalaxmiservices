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

-- 11. Customers and invoices (same as supabase/010_invoices.sql) ---------

-- Customers -------------------------------------------------------------------
create table if not exists public.customers (
  id              bigint generated always as identity primary key,
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  company         text not null default '' check (char_length(company) <= 160),
  phone           text not null default '' check (char_length(phone) <= 20),
  email           text not null default '' check (char_length(email) <= 200),
  billing_address text not null default '' check (char_length(billing_address) <= 500),
  site_address    text not null default '' check (char_length(site_address) <= 500),
  state           text not null check (char_length(state) between 1 and 60),
  gstin           text not null default '' check (gstin ~ '^([0-9]{2}[A-Z0-9]{13})?$'),
  -- The last 10 digits, so "+91 93041 26825" and "09304126825" are found together.
  phone_key       text generated always as (right(regexp_replace(phone, '[^0-9]', '', 'g'), 10)) stored,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists customers_phone_idx on public.customers (phone_key);
create index if not exists customers_name_idx on public.customers (name);

alter table public.customers enable row level security;
revoke all on public.customers from anon, authenticated;
grant select on public.customers to authenticated;
grant insert (name, company, phone, email, billing_address, site_address, state, gstin),
      update (name, company, phone, email, billing_address, site_address, state, gstin, updated_at)
  on public.customers to authenticated;
drop policy if exists "Active admins read" on public.customers;
create policy "Active admins read" on public.customers
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists "Active admins add" on public.customers;
create policy "Active admins add" on public.customers
  for insert to authenticated with check ((select public.is_active_admin()));
drop policy if exists "Active admins change" on public.customers;
create policy "Active admins change" on public.customers
  for update to authenticated
  using ((select public.is_active_admin())) with check ((select public.is_active_admin()));

-- Existing customers that may be the same person: same phone, same GSTIN or a
-- similar name. Only suggestions; nothing is ever joined together by itself.
create or replace function public.customer_matches(p_phone text, p_name text, p_gstin text default '')
returns table (id bigint, name text, company text, phone text, email text, billing_address text, site_address text,
               state text, gstin text, reason text)
language sql
stable
set search_path = ''
as $$
  with typed as (
    select right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 10) as phone,
           lower(btrim(coalesce(p_name, ''))) as name,
           upper(btrim(coalesce(p_gstin, ''))) as gstin
  ), found as (
    select c.*, char_length(t.phone) = 10 and c.phone_key = t.phone as same_phone,
           t.gstin <> '' and c.gstin = t.gstin as same_gstin,
           char_length(t.name) >= 3 and position(t.name in lower(c.name || ' ' || c.company)) > 0 as same_name
    from public.customers c cross join typed t
  )
  select f.id, f.name, f.company, f.phone, f.email, f.billing_address, f.site_address, f.state, f.gstin,
         concat_ws(', ', case when f.same_phone then 'same phone' end,
                         case when f.same_gstin then 'same GSTIN' end,
                         case when f.same_name then 'similar name' end)
  from found f
  where f.same_phone or f.same_gstin or f.same_name
  order by (f.same_phone::int + f.same_gstin::int) desc, f.same_name desc, f.name, f.id
  limit 5;
$$;

-- Quotations can belong to a customer --------------------------------------------
alter table public.quotations add column if not exists customer_id bigint references public.customers (id);
create index if not exists quotations_customer_idx on public.quotations (customer_id);

-- Saves a quotation as before and sets its customer, both or neither.
create or replace function public.save_customer_quotation(p_id bigint, p jsonb, p_customer_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved bigint;
begin
  perform public.quotation_admin_only();
  saved := public.save_quotation(p_id, p);
  update public.quotations set customer_id = p_customer_id where id = saved;
  return saved;
end;
$$;

-- A revision or duplicate keeps the customer of the quotation it was made from.
create or replace function public.copy_customer_quotation(p_id bigint, p_mode text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  copied bigint;
begin
  perform public.quotation_admin_only();
  copied := public.copy_quotation(p_id, p_mode);
  update public.quotations set customer_id = (select customer_id from public.quotations where id = p_id)
  where id = copied;
  return copied;
end;
$$;

-- Links a quotation, with all its revisions, to a customer. An empty customer
-- removes the link. The text printed on the quotation does not change.
create or replace function public.link_quotation(p_id bigint, p_customer_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.quotation_admin_only();
  update public.quotations set customer_id = p_customer_id
  where number = (select number from public.quotations where id = p_id);
  if not found then
    raise exception 'Quotation not found.' using errcode = 'no_data_found';
  end if;
end;
$$;

-- Adds a new customer from the details on a quotation and links it.
create or replace function public.customer_from_quotation(p_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quotations;
  added bigint;
begin
  perform public.quotation_admin_only();
  select * into q from public.quotations where id = p_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'no_data_found';
  end if;
  if q.customer_id is not null then
    raise exception 'This quotation already has a customer.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  insert into public.customers (name, company, phone, email, billing_address, site_address, state, gstin)
  values (q.customer_name, q.company, q.phone, q.email, q.billing_address, q.site_address, q.customer_state, q.customer_gstin)
  returning id into added;
  update public.quotations set customer_id = added where number = q.number;
  return added;
end;
$$;

-- Quotations without a customer, each with the customers it may belong to.
create or replace function public.unlinked_quotations(p_limit integer, p_offset integer)
returns table (id bigint, number text, revision integer, customer_name text, company text, phone text,
               quote_date date, grand_total numeric, matches jsonb, total bigint)
language sql
stable
set search_path = ''
as $$
  select q.id, q.number, q.revision, q.customer_name, q.company, q.phone, q.quote_date, q.grand_total,
         (select coalesce(jsonb_agg(to_jsonb(m)), '[]')
          from public.customer_matches(q.phone, q.customer_name, q.customer_gstin) m),
         q.total
  from (
    select *, count(*) over () as total from public.quotations
    where customer_id is null and status <> 'superseded'
    order by created_at desc, id desc limit p_limit offset p_offset
  ) q
  order by q.created_at desc, q.id desc;
$$;

-- What a customer sees through the private link. Same as before, and the new
-- customer link stays out of it.
create or replace function public.public_quotation(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'quotation', to_jsonb(q) - array['id', 'internal_notes', 'created_by', 'enquiry_id', 'share_token',
                                     'share_enabled', 'created_at', 'updated_at', 'customer_id'],
    'items', (
      select jsonb_agg(to_jsonb(i) - array['id', 'quotation_id', 'product_id'] order by i.sort_order)
      from public.quotation_items i where i.quotation_id = q.id),
    'images', (
      select coalesce(jsonb_object_agg(m.id, jsonb_build_object('type', m.type, 'data', m.data)), '{}')
      from public.quotation_images m where m.id in (q.business ->> 'logo_id', q.business ->> 'signature_id')))
  from public.quotations q
  where q.share_token = p_token and q.share_enabled;
$$;

-- Billing settings ----------------------------------------------------------------
-- Your name, GSTIN, bank and signature are the ones in the quotation settings.
create table if not exists public.billing_settings (
  id            integer primary key default 1 check (id = 1),
  gst_type      text not null default 'regular' check (gst_type in ('regular', 'composition', 'unregistered')),
  due_days      integer not null default 7 check (due_days between 0 and 365),
  terms         text not null default '' check (char_length(terms) <= 4000),
  transport_hsn text not null default '' check (transport_hsn ~ '^([0-9]{4,8})?$'),
  fitting_hsn   text not null default '' check (fitting_hsn ~ '^([0-9]{4,8})?$'),
  updated_at    timestamptz not null default now()
);
insert into public.billing_settings (id) values (1) on conflict (id) do nothing;

-- The last number given out in each series and financial year.
create table if not exists public.billing_counters (
  kind text not null check (kind in ('INV', 'RCT', 'CN')),
  fy   text not null check (fy ~ '^[0-9]{2}-[0-9]{2}$'),
  last integer not null check (last between 0 and 999999),
  primary key (kind, fy)
);

-- Invoices --------------------------------------------------------------------------
create table if not exists public.invoices (
  id               bigint generated always as identity primary key,
  number           text unique check (char_length(number) <= 16 and number ~ '^INV/[0-9]{2}-[0-9]{2}/[0-9]{4,6}$'),
  fy               text, -- the financial year of its number, such as 26-27
  status           text not null default 'draft' check (status in ('draft', 'issued', 'cancelled')),
  gst_type         text not null check (gst_type in ('regular', 'composition', 'unregistered')),
  customer_id      bigint references public.customers (id),
  quotation_id     bigint references public.quotations (id),
  customer_name    text not null check (char_length(btrim(customer_name)) between 1 and 120),
  company          text not null default '' check (char_length(company) <= 160),
  phone            text not null default '' check (char_length(phone) <= 20),
  email            text not null default '' check (char_length(email) <= 200),
  billing_address  text not null default '' check (char_length(billing_address) <= 500),
  site_address     text not null default '' check (char_length(site_address) <= 500),
  customer_gstin   text not null default '' check (customer_gstin ~ '^([0-9]{2}[A-Z0-9]{13})?$'),
  place_of_supply  text not null check (char_length(place_of_supply) between 1 and 60),
  po_number        text not null default '' check (char_length(po_number) <= 60),
  po_date          date,
  invoice_date     date not null,
  due_date         date not null check (due_date >= invoice_date),
  discount_type    text not null default 'percent' check (discount_type in ('percent', 'fixed')),
  discount_value   numeric(14, 2) not null default 0 check (discount_value >= 0),
  transport_amount numeric(14, 2) not null default 0 check (transport_amount >= 0),
  transport_gst    numeric(5, 2) check (transport_gst between 0 and 100),
  transport_hsn    text not null default '' check (transport_hsn ~ '^([0-9]{4,8})?$'),
  transport_tax    numeric(14, 2) not null default 0,
  fitting_amount   numeric(14, 2) not null default 0 check (fitting_amount >= 0),
  fitting_gst      numeric(5, 2) check (fitting_gst between 0 and 100),
  fitting_hsn      text not null default '' check (fitting_hsn ~ '^([0-9]{4,8})?$'),
  fitting_tax      numeric(14, 2) not null default 0,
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
  share_token      text not null unique default public.new_share_code(),
  share_enabled    boolean not null default true,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  issued_at        timestamptz,
  cancelled_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- A draft has no number; everything else has one, for good.
  check ((status = 'draft') = (number is null) and (number is null) = (fy is null)),
  check (status = 'draft' or customer_id is not null),
  -- The stored figures must add up.
  check (taxable_total = subtotal - discount_amount + transport_amount + fitting_amount),
  check (grand_total = taxable_total + cgst + sgst + igst + round_off),
  check (cgst = sgst),
  check (tax_type = 'cgst_sgst' or cgst = 0),
  check (tax_type = 'igst' or igst = 0),
  check ((gst_type = 'regular') = (tax_type <> 'none')),
  check (tax_type = 'none' or (tax_type = 'cgst_sgst') = (place_of_supply = business ->> 'state'))
);
-- One quotation, one invoice. A cancelled invoice makes room for a new one.
create unique index if not exists invoices_quotation_key on public.invoices (quotation_id) where status <> 'cancelled';
create index if not exists invoices_customer_idx on public.invoices (customer_id);
create index if not exists invoices_date_idx on public.invoices (invoice_date desc, id desc);

create table if not exists public.invoice_items (
  id             bigint generated always as identity primary key,
  invoice_id     bigint not null references public.invoices (id) on delete cascade,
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
create index if not exists invoice_items_invoice_idx on public.invoice_items (invoice_id);
create index if not exists invoice_items_product_idx on public.invoice_items (product_id);

-- Who did what, when and why. Nothing can change or delete these rows.
create table if not exists public.activity_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid default auth.uid() references auth.users (id) on delete set null,
  user_name   text not null default '', -- kept even if the login is removed
  action      text not null,
  document    text not null, -- 'invoice', 'payment' or 'credit_note'
  document_id bigint not null,
  number      text not null default '',
  reason      text not null default ''
);
create index if not exists activity_log_document_idx on public.activity_log (document, document_id);

-- Active admins can read. All changes go through the functions below.
do $$
declare
  t text;
begin
  foreach t in array array['billing_settings', 'billing_counters', 'invoices', 'invoice_items', 'activity_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "Active admins read" on public.%I', t);
    execute format('create policy "Active admins read" on public.%I for select to authenticated using ((select public.is_active_admin()))', t);
  end loop;
end;
$$;

-- Used inside the functions below -------------------------------------------------
create or replace function public.log_activity(p_action text, p_document text, p_id bigint, p_number text, p_reason text default '')
returns void
language sql
set search_path = ''
as $$
  insert into public.activity_log (user_name, action, document, document_id, number, reason)
  values (coalesce((select coalesce(nullif(full_name, ''), email) from public.profiles where id = auth.uid()), ''),
          p_action, p_document, p_id, coalesce(p_number, ''), coalesce(p_reason, ''));
$$;

-- 2027-03-31 -> 26-27, 2027-04-01 -> 27-28
create or replace function public.financial_year(p_date date)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p_date - interval '3 months', 'YY') || '-' || to_char(p_date + interval '9 months', 'YY');
$$;

-- The next number of a series, such as INV/26-27/0001. Two people issuing at the
-- same moment wait for each other here. If the work around it fails, the number
-- is given back, so there are no duplicates and no gaps.
create or replace function public.next_billing_number(p_kind text, p_date date)
returns text
language plpgsql
set search_path = ''
as $$
declare
  year text := public.financial_year(p_date);
  n integer;
begin
  insert into public.billing_counters as c (kind, fy, last) values (p_kind, year, 1)
    on conflict (kind, fy) do update set last = c.last + 1
    returning last into n;
  return p_kind || '/' || year || '/' || lpad(n::text, greatest(4, length(n::text)), '0');
end;
$$;

-- Billing settings
create or replace function public.save_billing_settings(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.billing_settings := jsonb_populate_record(null::public.billing_settings, p);
begin
  perform public.quotation_admin_only();
  update public.billing_settings set
    gst_type = v.gst_type, due_days = v.due_days, terms = v.terms, transport_hsn = v.transport_hsn,
    fitting_hsn = v.fitting_hsn, updated_at = now()
  where id = 1;
end;
$$;

-- The first invoice number to use in a financial year. Can be set until the
-- first invoice of that year is issued.
create or replace function public.set_first_invoice_number(p_fy text, p_first integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.quotation_admin_only();
  if p_fy !~ '^[0-9]{2}-[0-9]{2}$' or right(p_fy, 2)::integer <> (left(p_fy, 2)::integer + 1) % 100
     or p_first is null or p_first not between 1 and 999999 then
    raise exception 'Not a valid year or number.' using errcode = 'invalid_parameter_value';
  end if;
  -- Waits for anyone who is issuing right now, then looks for issued invoices.
  insert into public.billing_counters (kind, fy, last) values ('INV', p_fy, p_first - 1)
    on conflict (kind, fy) do update set last = excluded.last;
  if exists (select 1 from public.invoices where fy = p_fy) then
    raise exception 'An invoice was already issued in this year.' using errcode = 'object_not_in_prerequisite_state';
  end if;
end;
$$;

-- Saves a new invoice (p_id is null) or a draft, with all its items.
create or replace function public.save_invoice(p_id bigint, p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved bigint := p_id;
  old_status text;
  v public.invoices := jsonb_populate_record(null::public.invoices, p);
begin
  perform public.quotation_admin_only();
  if jsonb_array_length(p -> 'items') is null or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'An invoice needs at least one item.' using errcode = 'check_violation';
  end if;

  if p_id is null then
    if v.quotation_id is not null then
      select status into old_status from public.quotations where id = v.quotation_id for update;
      if old_status is distinct from 'accepted' then
        raise exception 'Only an accepted quotation can become an invoice.' using errcode = 'object_not_in_prerequisite_state';
      end if;
    end if;
    insert into public.invoices (
      gst_type, customer_id, quotation_id, customer_name, company, phone, email, billing_address, site_address,
      customer_gstin, place_of_supply, po_number, po_date, invoice_date, due_date, discount_type, discount_value,
      transport_amount, transport_gst, transport_hsn, transport_tax, fitting_amount, fitting_gst, fitting_hsn,
      fitting_tax, tax_type, subtotal, discount_amount, taxable_total, cgst, sgst, igst, round_off, grand_total,
      terms, internal_notes, business)
    values (
      v.gst_type, v.customer_id, v.quotation_id, v.customer_name, v.company, v.phone, v.email, v.billing_address,
      v.site_address, v.customer_gstin, v.place_of_supply, v.po_number, v.po_date, v.invoice_date, v.due_date,
      v.discount_type, v.discount_value, v.transport_amount, v.transport_gst, v.transport_hsn, v.transport_tax,
      v.fitting_amount, v.fitting_gst, v.fitting_hsn, v.fitting_tax, v.tax_type, v.subtotal, v.discount_amount,
      v.taxable_total, v.cgst, v.sgst, v.igst, v.round_off, v.grand_total, v.terms, v.internal_notes, v.business)
    returning id into saved;
  else
    select status into old_status from public.invoices where id = p_id for update;
    if not found then
      raise exception 'Invoice not found.' using errcode = 'no_data_found';
    end if;
    if old_status <> 'draft' then
      raise exception 'Only drafts can be edited.' using errcode = 'object_not_in_prerequisite_state';
    end if;
    -- The quotation it came from never changes.
    update public.invoices set
      gst_type = v.gst_type, customer_id = v.customer_id, customer_name = v.customer_name, company = v.company,
      phone = v.phone, email = v.email, billing_address = v.billing_address, site_address = v.site_address,
      customer_gstin = v.customer_gstin, place_of_supply = v.place_of_supply, po_number = v.po_number,
      po_date = v.po_date, invoice_date = v.invoice_date, due_date = v.due_date, discount_type = v.discount_type,
      discount_value = v.discount_value, transport_amount = v.transport_amount, transport_gst = v.transport_gst,
      transport_hsn = v.transport_hsn, transport_tax = v.transport_tax, fitting_amount = v.fitting_amount,
      fitting_gst = v.fitting_gst, fitting_hsn = v.fitting_hsn, fitting_tax = v.fitting_tax, tax_type = v.tax_type,
      subtotal = v.subtotal, discount_amount = v.discount_amount, taxable_total = v.taxable_total, cgst = v.cgst,
      sgst = v.sgst, igst = v.igst, round_off = v.round_off, grand_total = v.grand_total, terms = v.terms,
      internal_notes = v.internal_notes, business = v.business, updated_at = now()
    where id = p_id;
    delete from public.invoice_items where invoice_id = p_id;
  end if;

  insert into public.invoice_items (
    invoice_id, product_id, sort_order, name, size, description, unit, hsn_sac,
    quantity, rate, gst_percent, taxable_amount, tax_amount, line_total)
  select saved, i.product_id, x.ordinality, i.name, i.size, i.description, i.unit, i.hsn_sac,
         i.quantity, i.rate, i.gst_percent, i.taxable_amount, i.tax_amount, i.line_total
  from jsonb_array_elements(p -> 'items') with ordinality x,
       jsonb_populate_record(null::public.invoice_items, x.value) i;
  return saved;
end;
$$;

create or replace function public.delete_invoice(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_status text;
begin
  perform public.quotation_admin_only();
  select status into old_status from public.invoices where id = p_id for update;
  if not found then
    raise exception 'Invoice not found.' using errcode = 'no_data_found';
  end if;
  if old_status <> 'draft' then
    raise exception 'Only drafts can be deleted.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  delete from public.invoices where id = p_id;
end;
$$;

-- Issues a draft: checks it, gives it its number and locks it. Returns the number.
-- Special codes: BL001 the business details changed since the draft was saved,
-- BL002 the date is in the future, BL003 a later-dated invoice is already issued
-- (allowed when p_earlier_ok is true).
create or replace function public.issue_invoice(p_id bigint, p_earlier_ok boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.invoices;
  mine public.quotation_settings;
  mine_type text;
  given text;
begin
  perform public.quotation_admin_only();
  select * into v from public.invoices where id = p_id for update;
  if not found then
    raise exception 'Invoice not found.' using errcode = 'no_data_found';
  end if;
  if v.status <> 'draft' then
    raise exception 'This invoice is already issued.' using errcode = 'object_not_in_prerequisite_state';
  end if;

  -- The tax was worked out with the settings of the last save.
  select * into mine from public.quotation_settings where id = 1 for share;
  select gst_type into mine_type from public.billing_settings where id = 1 for share;
  if v.gst_type <> mine_type or v.business ->> 'state' is distinct from mine.state
     or v.business ->> 'gstin' is distinct from (case when mine_type = 'unregistered' then '' else mine.gstin end) then
    raise exception 'The business details have changed.' using errcode = 'BL001';
  end if;
  if v.gst_type <> 'unregistered' and mine.gstin = '' then
    raise exception 'The business GSTIN is missing.' using errcode = 'not_null_violation';
  end if;
  if v.gst_type = 'regular' and (
       exists (select 1 from public.invoice_items where invoice_id = p_id and (gst_percent is null or hsn_sac = ''))
       or (v.transport_amount > 0 and (v.transport_gst is null or v.transport_hsn = ''))
       or (v.fitting_amount > 0 and (v.fitting_gst is null or v.fitting_hsn = ''))) then
    raise exception 'HSN/SAC or GST percent is missing.' using errcode = 'not_null_violation';
  end if;
  if v.invoice_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'The invoice date is in the future.' using errcode = 'BL002';
  end if;

  if v.customer_id is null then -- every issued invoice is in someone's ledger
    insert into public.customers (name, company, phone, email, billing_address, site_address, state, gstin)
    values (v.customer_name, v.company, v.phone, v.email, v.billing_address, v.site_address, v.place_of_supply, v.customer_gstin)
    returning id into v.customer_id;
  end if;

  -- Anyone else who is issuing now waits here, so the date check below sees
  -- every invoice issued before this one.
  given := public.next_billing_number('INV', v.invoice_date);
  if not coalesce(p_earlier_ok, false) and exists (
       select 1 from public.invoices
       where fy = public.financial_year(v.invoice_date) and invoice_date > v.invoice_date) then
    raise exception 'A later invoice is already issued.' using errcode = 'BL003';
  end if;
  update public.invoices set
    number = given, fy = public.financial_year(v.invoice_date), status = 'issued', customer_id = v.customer_id,
    issued_at = now(), updated_at = now(),
    -- The newest address, bank details, logo and signature.
    business = (to_jsonb(mine) - array['id', 'terms', 'validity_days', 'number_prefix', 'updated_at'])
               || jsonb_build_object('gstin', v.business ->> 'gstin')
  where id = p_id;
  if v.quotation_id is not null then
    update public.quotations set customer_id = v.customer_id
    where number = (select number from public.quotations where id = v.quotation_id) and customer_id is null;
  end if;
  perform public.log_activity('issued', 'invoice', p_id, given);
  return given;
end;
$$;

-- What an invoice's private link shows, without a login: one issued (or
-- cancelled) invoice for its exact code. Never a draft or the internal notes.
create or replace function public.public_invoice(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'invoice', to_jsonb(v) - array['id', 'fy', 'internal_notes', 'created_by', 'customer_id', 'quotation_id', 'share_token',
                                   'share_enabled', 'created_at', 'updated_at', 'issued_at', 'cancelled_at'],
    'items', (
      select jsonb_agg(to_jsonb(i) - array['id', 'invoice_id', 'product_id'] order by i.sort_order)
      from public.invoice_items i where i.invoice_id = v.id),
    'images', (
      select coalesce(jsonb_object_agg(m.id, jsonb_build_object('type', m.type, 'data', m.data)), '{}')
      from public.quotation_images m where m.id in (v.business ->> 'logo_id', v.business ->> 'signature_id')))
  from public.invoices v
  where v.share_token = p_token and v.share_enabled and v.status <> 'draft';
$$;

create or replace function public.set_invoice_share(p_id bigint, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.quotation_admin_only();
  update public.invoices set share_enabled = p_enabled where id = p_id;
  if not found then
    raise exception 'Invoice not found.' using errcode = 'no_data_found';
  end if;
end;
$$;

-- Who may call what ------------------------------------------------------------------
revoke all on function
  public.customer_matches(text, text, text), public.save_customer_quotation(bigint, jsonb, bigint),
  public.copy_customer_quotation(bigint, text), public.link_quotation(bigint, bigint),
  public.customer_from_quotation(bigint), public.unlinked_quotations(integer, integer),
  public.log_activity(text, text, bigint, text, text), public.financial_year(date),
  public.next_billing_number(text, date), public.save_billing_settings(jsonb),
  public.set_first_invoice_number(text, integer), public.save_invoice(bigint, jsonb),
  public.delete_invoice(bigint), public.issue_invoice(bigint, boolean), public.public_invoice(text),
  public.set_invoice_share(bigint, boolean)
from public, anon, authenticated;
grant execute on function
  public.customer_matches(text, text, text), public.save_customer_quotation(bigint, jsonb, bigint),
  public.copy_customer_quotation(bigint, text), public.link_quotation(bigint, bigint),
  public.customer_from_quotation(bigint), public.unlinked_quotations(integer, integer),
  public.save_billing_settings(jsonb), public.set_first_invoice_number(text, integer),
  public.save_invoice(bigint, jsonb), public.delete_invoice(bigint), public.issue_invoice(bigint, boolean),
  public.set_invoice_share(bigint, boolean)
to authenticated;
grant execute on function public.public_invoice(text) to anon, authenticated;

-- Quotation views (011_quotation_views.sql) -----------------------------------------
create table if not exists public.quotation_views (
  id           bigint generated always as identity primary key,
  quotation_id bigint not null references public.quotations (id) on delete cascade,
  at           timestamptz not null default now(),
  action       text not null check (action in ('page', 'pdf_view', 'pdf_download')),
  visitor      uuid not null, -- a random id kept in the visitor's browser
  device       text not null default '' check (char_length(device) <= 80),
  city         text not null default '' check (char_length(city) <= 80), -- a guess from the IP address
  ip           inet -- removed after 90 days
);
create index if not exists quotation_views_quotation_idx on public.quotation_views (quotation_id, at desc);
create index if not exists quotation_views_ip_idx on public.quotation_views (at) where ip is not null;

-- When views began to be recorded. A quotation sent before this may have been
-- opened without a record, so it is never called "not opened".
create table if not exists public.quotation_view_tracking (
  id         smallint primary key default 1 check (id = 1),
  started_at timestamptz not null default now()
);
insert into public.quotation_view_tracking default values on conflict (id) do nothing;

-- Active admins can read. Only the website's server can add a view.
do $$
declare
  t text;
begin
  foreach t in array array['quotation_views', 'quotation_view_tracking'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "Active admins read" on public.%I', t);
    execute format('create policy "Active admins read" on public.%I for select to authenticated using ((select public.is_active_admin()))', t);
  end loop;
end;
$$;

create or replace function public.forget_view_ips()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.quotation_views set ip = null where ip is not null and at < now() - interval '90 days';
$$;

-- Returns true when a view was added. The same visitor doing the same thing
-- again within 30 minutes counts once.
create or replace function public.record_quotation_view(
  p_token text, p_action text, p_visitor uuid, p_device text, p_city text, p_ip inet)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  q_id bigint;
begin
  select id into q_id from public.quotations where share_token = p_token and share_enabled;
  if q_id is null then return false; end if;
  -- One at a time per quotation, so two requests together are not counted twice.
  perform pg_advisory_xact_lock(hashtextextended('quotation_view:' || q_id, 0));
  if exists (select 1 from public.quotation_views
             where quotation_id = q_id and visitor = p_visitor and action = p_action and at > now() - interval '30 minutes')
     -- Nobody can fill the database by opening one link over and over.
     or (select count(*) from public.quotation_views where quotation_id = q_id and at > now() - interval '1 day') >= 200 then
    return false;
  end if;
  insert into public.quotation_views (quotation_id, action, visitor, device, city, ip)
  values (q_id, p_action, p_visitor, left(coalesce(p_device, ''), 80), left(coalesce(p_city, ''), 80), p_ip);
  perform public.forget_view_ips();
  return true;
end;
$$;

-- One row for each quotation asked about. "tracked" is false when it was sent
-- before views were recorded. Uses the reader's own rights: admins only.
create or replace function public.quotation_view_summary(p_ids bigint[])
returns table (quotation_id bigint, views bigint, pdf_views bigint, downloads bigint, visitors bigint, last_at timestamptz, tracked boolean)
language sql
stable
set search_path = ''
as $$
  select q.id,
         count(v.id) filter (where v.action = 'page'),
         count(v.id) filter (where v.action = 'pdf_view'),
         count(v.id) filter (where v.action = 'pdf_download'),
         count(distinct v.visitor),
         max(v.at),
         coalesce(q.sent_at >= (select started_at from public.quotation_view_tracking), false)
  from public.quotations q
  left join public.quotation_views v on v.quotation_id = q.id
  where q.id = any (p_ids)
  group by q.id;
$$;

revoke all on function
  public.forget_view_ips(), public.record_quotation_view(text, text, uuid, text, text, inet),
  public.quotation_view_summary(bigint[])
from public, anon, authenticated;
grant execute on function public.record_quotation_view(text, text, uuid, text, text, inet) to service_role;
grant execute on function public.quotation_view_summary(bigint[]) to authenticated;

-- Removes old IP addresses every night, even when no quotation is opened.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('forget-quotation-view-ips', '30 20 * * *', 'select public.forget_view_ips()'); -- 2 am in India
  end if;
end;
$$;

-- 13. Payments (same as supabase/012_payments.sql) -----------------------

-- Payments ---------------------------------------------------------------------------
-- One row for each receipt. A payment is for an invoice, or it is an advance for
-- an accepted quotation, which is used for that quotation's invoice when it is
-- issued. Nothing here is ever deleted: a mistake is reversed, with a reason.
create table if not exists public.payments (
  id               bigint generated always as identity primary key,
  number           text not null unique check (number ~ '^RCT/[0-9]{2}-[0-9]{2}/[0-9]{4,6}$'),
  fy               text not null,
  request_key      uuid not null unique, -- pressing Save twice sends the same key, and saves one payment
  customer_id      bigint not null references public.customers (id),
  invoice_id       bigint references public.invoices (id),
  quotation_id     bigint references public.quotations (id), -- only for an advance
  invoice_number   text not null default '',
  quotation_number text not null default '',
  amount           numeric(14, 2) not null check (amount > 0),
  applied          numeric(14, 2) not null default 0 check (applied between 0 and amount), -- the part used for the invoice
  payment_date     date not null,
  method           text not null check (method in ('cash', 'upi', 'bank', 'cheque', 'card')),
  reference        text not null default '' check (char_length(reference) <= 60),
  note             text not null default '' check (char_length(note) <= 1000), -- internal
  cheque_status    text check (cheque_status in ('pending', 'cleared', 'bounced')),
  cleared_on       date,
  reversed_at      timestamptz,
  state            text not null generated always as (
    case when reversed_at is not null then 'reversed' when cheque_status in ('pending', 'bounced') then cheque_status else 'received' end) stored,
  -- As they were on the day of the payment.
  customer_name    text not null,
  company          text not null default '',
  phone            text not null default '',
  billing_address  text not null default '',
  customer_gstin   text not null default '',
  business         jsonb not null,
  share_token      text not null unique default public.new_share_code(),
  share_enabled    boolean not null default true,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  check (invoice_id is not null or quotation_id is not null),
  check (invoice_id is not null or applied = 0),
  check ((method = 'cheque') = (cheque_status is not null)),
  check (method <> 'cheque' or reference <> ''),
  check (cleared_on is null or (cheque_status = 'cleared' and cleared_on >= payment_date)),
  check (reversed_at is null or applied = 0),
  check (cheque_status is distinct from 'bounced' or applied = 0)
);
create index if not exists payments_invoice_idx on public.payments (invoice_id);
create index if not exists payments_quotation_idx on public.payments (quotation_id);
create index if not exists payments_customer_idx on public.payments (customer_id);
create index if not exists payments_date_idx on public.payments (payment_date desc, id desc);

alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;
grant select on public.payments to authenticated;
drop policy if exists "Active admins read" on public.payments;
create policy "Active admins read" on public.payments for select to authenticated using ((select public.is_active_admin()));

-- Every invoice with what is paid, what waits for a cheque to clear (held), and
-- the balance. Always worked out from the payments, never stored.
drop view if exists public.invoice_balances;
create view public.invoice_balances with (security_invoker = true) as
select i.*, p.paid, p.held, case when i.status = 'issued' then i.grand_total - p.paid else 0 end as balance
from public.invoices i
cross join lateral (
  select coalesce(sum(applied) filter (where state = 'received'), 0) as paid,
         coalesce(sum(applied) filter (where state = 'pending'), 0) as held
  from public.payments where invoice_id = i.id) p;
revoke all on public.invoice_balances from anon, authenticated;
grant select on public.invoice_balances to authenticated;

-- Used inside the functions below ------------------------------------------------------
-- What can still be paid on an invoice, leaving out cheques that are waiting.
-- The caller has locked the invoice.
create or replace function public.invoice_open_amount(p_id bigint)
returns numeric
language sql
stable
set search_path = ''
as $$
  select i.grand_total - (select coalesce(sum(applied), 0) from public.payments where invoice_id = i.id)
  from public.invoices i where i.id = p_id;
$$;

-- Uses the advances of an invoice as far as it needs them. Money already received
-- goes first, then waiting cheques. What is not needed can be refunded.
create or replace function public.use_advances(p_invoice bigint)
returns void
language plpgsql
set search_path = ''
as $$
declare
  a record;
begin
  for a in
    select id, amount - applied as unused from public.payments
    where invoice_id = p_invoice and quotation_id is not null and state in ('received', 'pending')
    order by state = 'pending', id
  loop
    update public.payments set applied = applied + least(a.unused, public.invoice_open_amount(p_invoice)) where id = a.id;
  end loop;
end;
$$;

-- When an invoice is issued, the advances of its quotation move to it.
create or replace function public.advances_to_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.quotation_id is null then
    return null;
  end if;
  perform 1 from public.quotations where id = new.quotation_id for update; -- waits for an advance being saved now
  update public.payments set invoice_id = new.id, invoice_number = new.number, customer_id = new.customer_id
  where quotation_id = new.quotation_id and invoice_id is null and state in ('received', 'pending');
  perform public.use_advances(new.id);
  return null;
end;
$$;
drop trigger if exists advances_to_invoice on public.invoices;
create trigger advances_to_invoice after update of status on public.invoices
  for each row when (old.status = 'draft' and new.status = 'issued') execute function public.advances_to_invoice();

-- An advance stays with the customer of its quotation.
create or replace function public.advances_to_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.payments where quotation_id = new.id and invoice_id is null) then
    if new.customer_id is null then
      raise exception 'This quotation has an advance, so it needs a customer.' using errcode = 'BL014';
    end if;
    update public.payments set customer_id = new.customer_id where quotation_id = new.id and invoice_id is null;
  end if;
  return null;
end;
$$;
drop trigger if exists advances_to_customer on public.quotations;
create trigger advances_to_customer after update of customer_id on public.quotations
  for each row when (old.customer_id is distinct from new.customer_id) execute function public.advances_to_customer();

-- Called by the website ------------------------------------------------------------------
-- Saves a payment for an invoice (p.invoice_id) or an advance for an accepted
-- quotation (p.quotation_id) and gives it a receipt number. Returns its id.
-- Special codes: BL010 more than can still be paid, BL011 the date is in the
-- future, BL012 this key was already used for a different payment, BL013 the
-- quotation's invoice is already issued.
create or replace function public.record_payment(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payments := jsonb_populate_record(null::public.payments, p);
  old public.payments;
  inv public.invoices;
  q public.quotations;
  mine public.quotation_settings;
  open_amount numeric;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform public.quotation_admin_only();
  if (v.invoice_id is null) = (v.quotation_id is null) then
    raise exception 'Choose an invoice or a quotation.' using errcode = 'invalid_parameter_value';
  end if;

  -- Two payments at the same moment wait for each other here. Always the invoice
  -- first and then the quotation, the same as when an invoice is issued.
  if v.invoice_id is not null then
    select * into inv from public.invoices where id = v.invoice_id for update;
    if not found then
      raise exception 'Invoice not found.' using errcode = 'no_data_found';
    end if;
  else
    perform 1 from public.invoices where quotation_id = v.quotation_id and status <> 'cancelled' for update;
    select * into q from public.quotations where id = v.quotation_id for update;
    if not found then
      raise exception 'Quotation not found.' using errcode = 'no_data_found';
    end if;
  end if;

  select * into old from public.payments where request_key = v.request_key;
  if found then
    if old.amount = v.amount and old.method = v.method and old.payment_date = v.payment_date and old.reference = v.reference
       and (old.invoice_id = v.invoice_id or old.quotation_id = v.quotation_id) then
      return old.id; -- the same payment, sent twice
    end if;
    raise exception 'This payment is already saved.' using errcode = 'BL012';
  end if;
  if v.payment_date > today then
    raise exception 'The payment date is in the future.' using errcode = 'BL011';
  end if;

  if v.invoice_id is not null then
    if inv.status <> 'issued' then
      raise exception 'Only an issued invoice can be paid.' using errcode = 'object_not_in_prerequisite_state';
    end if;
    open_amount := public.invoice_open_amount(inv.id);
    v.customer_id := inv.customer_id;
    v.invoice_number := inv.number;
    v.applied := v.amount;
    v.customer_name := inv.customer_name; v.company := inv.company; v.phone := inv.phone;
    v.billing_address := inv.billing_address; v.customer_gstin := inv.customer_gstin;
  else
    if q.status <> 'accepted' then
      raise exception 'Only an accepted quotation can have an advance.' using errcode = 'object_not_in_prerequisite_state';
    end if;
    if exists (select 1 from public.invoices where quotation_id = q.id and status = 'issued') then
      raise exception 'The invoice is already issued.' using errcode = 'BL013';
    end if;
    select q.grand_total - coalesce(sum(amount), 0) into open_amount
    from public.payments where quotation_id = q.id and invoice_id is null and state in ('received', 'pending');
    if q.customer_id is null then -- every payment is in someone's ledger
      select customer_id into q.customer_id from public.invoices where quotation_id = q.id and status = 'draft';
      if q.customer_id is null then
        insert into public.customers (name, company, phone, email, billing_address, site_address, state, gstin)
        values (q.customer_name, q.company, q.phone, q.email, q.billing_address, q.site_address, q.customer_state, q.customer_gstin)
        returning id into q.customer_id;
      end if;
      update public.quotations set customer_id = q.customer_id where number = q.number;
    end if;
    update public.invoices set customer_id = q.customer_id where quotation_id = q.id and status = 'draft' and customer_id is null;
    v.customer_id := q.customer_id;
    v.invoice_number := '';
    v.quotation_number := q.number || case when q.revision > 0 then ' R' || q.revision else '' end;
    v.applied := 0;
    v.customer_name := q.customer_name; v.company := q.company; v.phone := q.phone;
    v.billing_address := q.billing_address; v.customer_gstin := q.customer_gstin;
  end if;
  if v.amount > open_amount then
    raise exception 'This is more than the balance.' using errcode = 'BL010';
  end if;

  select * into mine from public.quotation_settings where id = 1;
  insert into public.payments (
    number, fy, request_key, customer_id, invoice_id, quotation_id, invoice_number, quotation_number, amount, applied,
    payment_date, method, reference, note, cheque_status, customer_name, company, phone, billing_address,
    customer_gstin, business)
  values (
    public.next_billing_number('RCT', v.payment_date), public.financial_year(v.payment_date), v.request_key, v.customer_id,
    v.invoice_id, v.quotation_id, v.invoice_number, coalesce(v.quotation_number, ''), v.amount, v.applied, v.payment_date,
    v.method, v.reference, v.note, case when v.method = 'cheque' then 'pending' end, v.customer_name, v.company, v.phone,
    v.billing_address, v.customer_gstin,
    (to_jsonb(mine) - array['id', 'terms', 'validity_days', 'number_prefix', 'updated_at'])
      || case when (select gst_type from public.billing_settings where id = 1) = 'unregistered' then '{"gstin": ""}'::jsonb else '{}'::jsonb end)
  returning * into v;
  perform public.log_activity('recorded', 'payment', v.id, v.number);
  return v.id;
end;
$$;

-- Locks a payment for a change: its invoice first, as everywhere else.
create or replace function public.lock_payment(p_id bigint)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v public.payments;
begin
  select * into v from public.payments where id = p_id;
  perform 1 from public.invoices
  where id = v.invoice_id or (v.invoice_id is null and quotation_id = v.quotation_id and status <> 'cancelled') for update;
  select * into v from public.payments where id = p_id for update;
  if not found then
    raise exception 'Payment not found.' using errcode = 'no_data_found';
  end if;
  return v;
end;
$$;

-- A waiting cheque was cleared (p_date is the day) or bounced (p_date is empty).
create or replace function public.settle_cheque(p_id bigint, p_cleared boolean, p_date date default null, p_reason text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payments;
begin
  perform public.quotation_admin_only();
  v := public.lock_payment(p_id);
  if v.state <> 'pending' then
    raise exception 'This cheque is not waiting.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  if p_cleared then
    if p_date is null or p_date < v.payment_date or p_date > (now() at time zone 'Asia/Kolkata')::date then
      raise exception 'Not a valid date.' using errcode = 'BL011';
    end if;
    update public.payments set cheque_status = 'cleared', cleared_on = p_date where id = p_id;
  else
    update public.payments set cheque_status = 'bounced', applied = 0 where id = p_id;
    perform public.use_advances(v.invoice_id);
  end if;
  perform public.log_activity(case when p_cleared then 'cheque cleared' else 'cheque bounced' end, 'payment', p_id, v.number, left(btrim(p_reason), 300));
end;
$$;

-- Takes back a payment that was entered by mistake or returned. The receipt keeps
-- its number and is marked REVERSED.
create or replace function public.reverse_payment(p_id bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.payments;
begin
  perform public.quotation_admin_only();
  if coalesce(char_length(btrim(p_reason)), 0) not between 3 and 300 then
    raise exception 'A reason is needed.' using errcode = 'invalid_parameter_value';
  end if;
  v := public.lock_payment(p_id);
  if v.state not in ('received', 'pending') then
    raise exception 'This payment is already reversed or bounced.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  update public.payments set reversed_at = now(), applied = 0 where id = p_id;
  perform public.use_advances(v.invoice_id);
  perform public.log_activity('reversed', 'payment', p_id, v.number, btrim(p_reason));
end;
$$;

create or replace function public.set_payment_share(p_id bigint, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.quotation_admin_only();
  update public.payments set share_enabled = p_enabled where id = p_id;
  if not found then
    raise exception 'Payment not found.' using errcode = 'no_data_found';
  end if;
end;
$$;

-- What a receipt's private link shows, without a login. Never the internal note.
create or replace function public.public_payment(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'payment', to_jsonb(v) - array['id', 'fy', 'request_key', 'customer_id', 'invoice_id', 'quotation_id', 'applied', 'note',
                                   'reversed_at', 'share_token', 'share_enabled', 'created_by', 'created_at'],
    'images', (
      select coalesce(jsonb_object_agg(m.id, jsonb_build_object('type', m.type, 'data', m.data)), '{}')
      from public.quotation_images m where m.id in (v.business ->> 'logo_id', v.business ->> 'signature_id')))
  from public.payments v
  where v.share_token = p_token and v.share_enabled;
$$;

-- What is paid on the invoice behind a private link, for its balance and QR code.
create or replace function public.public_invoice_paid(p_token text)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(p.applied), 0)
  from public.invoices v join public.payments p on p.invoice_id = v.id and p.state = 'received'
  where v.share_token = p_token and v.share_enabled and v.status <> 'draft';
$$;

-- Who may call what ------------------------------------------------------------------------
revoke all on function
  public.invoice_open_amount(bigint), public.use_advances(bigint), public.advances_to_invoice(), public.advances_to_customer(),
  public.record_payment(jsonb), public.lock_payment(bigint), public.settle_cheque(bigint, boolean, date, text),
  public.reverse_payment(bigint, text), public.set_payment_share(bigint, boolean), public.public_payment(text),
  public.public_invoice_paid(text)
from public, anon, authenticated;
grant execute on function
  public.record_payment(jsonb), public.settle_cheque(bigint, boolean, date, text), public.reverse_payment(bigint, text),
  public.set_payment_share(bigint, boolean)
to authenticated;
grant execute on function public.public_payment(text), public.public_invoice_paid(text) to anon, authenticated;

-- 14. Credit notes, refunds, cancelling (same as supabase/013_credit_notes.sql) ---

-- Credit notes -------------------------------------------------------------------------
-- Money taken off an issued invoice: returned items or a corrected price. A
-- credit note is locked from the moment it is made.
create table if not exists public.credit_notes (
  id              bigint generated always as identity primary key,
  number          text not null unique check (number ~ '^CN/[0-9]{2}-[0-9]{2}/[0-9]{4,6}$'),
  fy              text not null,
  request_key     uuid not null unique, -- pressing the button twice makes one credit note
  invoice_id      bigint not null references public.invoices (id),
  customer_id     bigint not null references public.customers (id),
  invoice_number  text not null,
  invoice_date    date not null,
  kind            text not null check (kind in ('return', 'price')),
  reason          text not null check (char_length(btrim(reason)) between 3 and 300),
  credit_date     date not null check (credit_date >= invoice_date),
  gst_type        text not null,
  tax_type        text not null,
  taxable_total   numeric(14, 2) not null check (taxable_total >= 0),
  cgst            numeric(14, 2) not null default 0 check (cgst >= 0),
  sgst            numeric(14, 2) not null default 0,
  igst            numeric(14, 2) not null default 0 check (igst >= 0),
  round_off       numeric(4, 2) not null default 0 check (round_off between -0.5 and 0.5),
  grand_total     numeric(14, 2) not null check (grand_total > 0),
  -- The customer as on the invoice, and your details on the day.
  customer_name   text not null,
  company         text not null default '',
  phone           text not null default '',
  email           text not null default '',
  billing_address text not null default '',
  customer_gstin  text not null default '',
  place_of_supply text not null,
  business        jsonb not null,
  share_token     text not null unique default public.new_share_code(),
  share_enabled   boolean not null default true,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (grand_total = taxable_total + cgst + sgst + igst + round_off),
  check (cgst = sgst),
  check (tax_type = 'cgst_sgst' or cgst = 0),
  check (tax_type = 'igst' or igst = 0)
);
create index if not exists credit_notes_invoice_idx on public.credit_notes (invoice_id);
create index if not exists credit_notes_customer_idx on public.credit_notes (customer_id);
create index if not exists credit_notes_date_idx on public.credit_notes (credit_date desc, id desc);

create table if not exists public.credit_note_items (
  id              bigint generated always as identity primary key,
  credit_note_id  bigint not null references public.credit_notes (id),
  invoice_id      bigint not null references public.invoices (id),
  source          text not null check (source in ('item', 'transport', 'fitting')),
  invoice_item_id bigint references public.invoice_items (id),
  sort_order      integer not null,
  name            text not null,
  size            text not null default '',
  description     text not null default '',
  unit            text not null default '',
  hsn_sac         text not null default '',
  quantity        numeric(8, 2) check (quantity > 0), -- empty when only an amount is credited
  rate            numeric(12, 2) not null,
  gst_percent     numeric(5, 2),
  taxable_amount  numeric(14, 2) not null check (taxable_amount >= 0),
  tax_amount      numeric(14, 2) not null check (tax_amount >= 0),
  line_total      numeric(14, 2) not null,
  check (line_total = taxable_amount + tax_amount),
  check ((source = 'item') = (invoice_item_id is not null))
);
create index if not exists credit_note_items_note_idx on public.credit_note_items (credit_note_id);
create index if not exists credit_note_items_invoice_idx on public.credit_note_items (invoice_id);

-- Money given back to a customer who paid more than the invoice now asks for.
-- Never deleted: a mistake is reversed, with a reason.
create table if not exists public.refunds (
  id           bigint generated always as identity primary key,
  request_key  uuid not null unique,
  invoice_id   bigint not null references public.invoices (id),
  customer_id  bigint not null references public.customers (id),
  amount       numeric(14, 2) not null check (amount > 0),
  payment_date date not null,
  method       text not null check (method in ('cash', 'upi', 'bank', 'cheque', 'card')),
  reference    text not null default '' check (char_length(reference) <= 60),
  note         text not null default '' check (char_length(note) <= 1000), -- internal
  reversed_at  timestamptz,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists refunds_invoice_idx on public.refunds (invoice_id);
create index if not exists refunds_customer_idx on public.refunds (customer_id);

do $$
declare
  t text;
begin
  foreach t in array array['credit_notes', 'credit_note_items', 'refunds'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "Active admins read" on public.%I', t);
    execute format('create policy "Active admins read" on public.%I for select to authenticated using ((select public.is_active_admin()))', t);
  end loop;
end;
$$;

-- Every invoice with its money, always worked out from the records:
--   credited    all its credit notes
--   paid        money received (less refunds), as far as the invoice needs it
--   refundable  money received above that, to give back
--   held        cheques that are not cleared yet
--   balance     what is still to be paid
drop view if exists public.invoice_balances;
create view public.invoice_balances with (security_invoker = true) as
select i.*, c.credited, p.held,
       least(p.received - r.refunded, i.grand_total - c.credited) as paid,
       greatest(p.received - r.refunded - (i.grand_total - c.credited), 0) as refundable,
       case when i.status = 'issued' then greatest(i.grand_total - c.credited - (p.received - r.refunded), 0) else 0 end as balance,
       i.status = 'issued' and c.credited > 0 and c.credited >= i.grand_total as fully_credited
from public.invoices i
cross join lateral (select coalesce(sum(grand_total), 0) as credited from public.credit_notes where invoice_id = i.id) c
cross join lateral (
  select coalesce(sum(amount) filter (where state = 'received'), 0) as received,
         coalesce(sum(amount) filter (where state = 'pending'), 0) as held
  from public.payments where invoice_id = i.id) p
cross join lateral (select coalesce(sum(amount), 0) as refunded from public.refunds where invoice_id = i.id and reversed_at is null) r;
revoke all on public.invoice_balances from anon, authenticated;
grant select on public.invoice_balances to authenticated;

-- Used inside the functions --------------------------------------------------------------
-- What can still be paid on an invoice, now also less its credit notes.
create or replace function public.invoice_open_amount(p_id bigint)
returns numeric
language sql
stable
set search_path = ''
as $$
  select greatest(balance - held, 0) from public.invoice_balances where id = p_id;
$$;

-- As in 012, but by itself: how much of each advance the invoice total uses.
create or replace function public.use_advances(p_invoice bigint)
returns void
language plpgsql
set search_path = ''
as $$
declare
  a record;
begin
  for a in
    select id, amount - applied as unused from public.payments
    where invoice_id = p_invoice and quotation_id is not null and state in ('received', 'pending')
    order by state = 'pending', id
  loop
    update public.payments set applied = applied + least(a.unused,
      (select i.grand_total - (select coalesce(sum(applied), 0) from public.payments where invoice_id = i.id)
       from public.invoices i where i.id = p_invoice))
    where id = a.id;
  end loop;
end;
$$;

-- Money that was already given back cannot also be reversed.
create or replace function public.keep_refunded_money()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select coalesce(sum(amount), 0) from public.payments where invoice_id = new.invoice_id and state = 'received')
     < (select coalesce(sum(amount), 0) from public.refunds where invoice_id = new.invoice_id and reversed_at is null) then
    raise exception 'A refund was given from this payment.' using errcode = 'BL023';
  end if;
  return null;
end;
$$;
drop trigger if exists keep_refunded_money on public.payments;
create trigger keep_refunded_money after update of reversed_at on public.payments
  for each row when (old.reversed_at is null and new.reversed_at is not null and new.invoice_id is not null)
  execute function public.keep_refunded_money();

-- Called by the website --------------------------------------------------------------------
-- Makes a credit note for an issued invoice. Returns its id. The names, codes,
-- rates and GST % are copied from the invoice here; only the quantities and
-- amounts come from p. p.before is the total credited so far, as the form saw it.
-- Special codes: BL011 the date is wrong, BL012 the key was already used, BL020
-- another credit note was made meanwhile, BL024 more than what is left to credit.
create or replace function public.create_credit_note(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.credit_notes := jsonb_populate_record(null::public.credit_notes, p);
  old public.credit_notes;
  inv public.invoices;
  mine public.quotation_settings;
  credited numeric;
  x record;
  sold public.invoice_items;
  line public.credit_note_items; -- the whole line as invoiced
  n integer := 0;
  sums record;
begin
  perform public.quotation_admin_only();
  select * into inv from public.invoices where id = v.invoice_id for update;
  if not found then
    raise exception 'Invoice not found.' using errcode = 'no_data_found';
  end if;
  select * into old from public.credit_notes where request_key = v.request_key;
  if found then
    if old.invoice_id = v.invoice_id and old.grand_total = v.grand_total then
      return old.id; -- the same credit note, sent twice
    end if;
    raise exception 'This credit note is already saved.' using errcode = 'BL012';
  end if;
  if inv.status <> 'issued' then
    raise exception 'Only an issued invoice can be credited.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  if v.credit_date < inv.invoice_date or v.credit_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Not a valid date.' using errcode = 'BL011';
  end if;
  select coalesce(sum(grand_total), 0) into credited from public.credit_notes where invoice_id = inv.id;
  if credited is distinct from (p ->> 'before')::numeric then
    raise exception 'Another credit note was made.' using errcode = 'BL020';
  end if;
  if v.grand_total > inv.grand_total - credited then
    raise exception 'This is more than what is left.' using errcode = 'BL024';
  end if;

  select * into mine from public.quotation_settings where id = 1;
  insert into public.credit_notes (
    number, fy, request_key, invoice_id, customer_id, invoice_number, invoice_date, kind, reason, credit_date, gst_type,
    tax_type, taxable_total, cgst, sgst, igst, round_off, grand_total, customer_name, company, phone, email,
    billing_address, customer_gstin, place_of_supply, business)
  values (
    public.next_billing_number('CN', v.credit_date), public.financial_year(v.credit_date), v.request_key, inv.id,
    inv.customer_id, inv.number, inv.invoice_date, v.kind, btrim(v.reason), v.credit_date, inv.gst_type, inv.tax_type,
    v.taxable_total, v.cgst, v.sgst, v.igst, v.round_off, v.grand_total, inv.customer_name, inv.company, inv.phone,
    inv.email, inv.billing_address, inv.customer_gstin, inv.place_of_supply,
    (to_jsonb(mine) - array['id', 'terms', 'validity_days', 'number_prefix', 'updated_at'])
      || jsonb_build_object('gstin', inv.business ->> 'gstin', 'state', inv.business ->> 'state'))
  returning * into v;

  for x in
    select i.source, i.invoice_item_id, i.quantity, i.taxable_amount, i.tax_amount
    from jsonb_array_elements(p -> 'items') e, jsonb_populate_record(null::public.credit_note_items, e.value) i
  loop
    n := n + 1;
    line := null;
    if x.source = 'item' then
      select * into sold from public.invoice_items where id = x.invoice_item_id and invoice_id = inv.id;
      if not found then
        raise exception 'This item is not on the invoice.' using errcode = 'no_data_found';
      end if;
      if coalesce(x.quantity, 0) + (select coalesce(sum(quantity), 0) from public.credit_note_items where invoice_item_id = sold.id) > sold.quantity then
        raise exception 'More than what was sold.' using errcode = 'BL024';
      end if;
      line.invoice_item_id := sold.id; line.name := sold.name; line.size := sold.size; line.description := sold.description;
      line.unit := sold.unit; line.hsn_sac := sold.hsn_sac; line.rate := sold.rate; line.gst_percent := sold.gst_percent;
      line.taxable_amount := sold.taxable_amount; line.tax_amount := sold.tax_amount;
    elsif x.source = 'transport' then
      line.name := 'Transport'; line.hsn_sac := inv.transport_hsn; line.rate := inv.transport_amount;
      line.gst_percent := inv.transport_gst; line.taxable_amount := inv.transport_amount; line.tax_amount := inv.transport_tax;
    elsif x.source = 'fitting' then
      line.name := 'Fitting / installation'; line.hsn_sac := inv.fitting_hsn; line.rate := inv.fitting_amount;
      line.gst_percent := inv.fitting_gst; line.taxable_amount := inv.fitting_amount; line.tax_amount := inv.fitting_tax;
    end if;
    -- Never more of a line than was invoiced, all credit notes together.
    select coalesce(sum(taxable_amount), 0) + x.taxable_amount as taxable, coalesce(sum(tax_amount), 0) + x.tax_amount as tax into sums
    from public.credit_note_items
    where invoice_id = inv.id and source = x.source and invoice_item_id is not distinct from line.invoice_item_id;
    if sums.taxable is null or sums.tax is null or sums.taxable > line.taxable_amount or sums.tax > line.tax_amount then
      raise exception 'More than what was invoiced.' using errcode = 'BL024';
    end if;
    insert into public.credit_note_items (
      credit_note_id, invoice_id, source, invoice_item_id, sort_order, name, size, description, unit, hsn_sac, quantity,
      rate, gst_percent, taxable_amount, tax_amount, line_total)
    values (
      v.id, inv.id, x.source, line.invoice_item_id, n, line.name, coalesce(line.size, ''), coalesce(line.description, ''),
      coalesce(line.unit, ''), coalesce(line.hsn_sac, ''), case when x.source = 'item' then x.quantity end, line.rate,
      line.gst_percent, x.taxable_amount, x.tax_amount, x.taxable_amount + x.tax_amount);
  end loop;
  select coalesce(sum(taxable_amount), 0) as taxable, coalesce(sum(tax_amount), 0) as tax into sums
  from public.credit_note_items where credit_note_id = v.id;
  if n = 0 or sums.taxable <> v.taxable_total or sums.tax <> v.cgst + v.sgst + v.igst then
    raise exception 'The figures do not add up.' using errcode = 'check_violation';
  end if;
  perform public.log_activity('issued', 'credit_note', v.id, v.number, v.reason);
  return v.id;
end;
$$;

-- Gives back money that was paid above what the invoice asks for. Returns its id.
create or replace function public.record_refund(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.refunds := jsonb_populate_record(null::public.refunds, p);
  old public.refunds;
  inv public.invoices;
begin
  perform public.quotation_admin_only();
  select * into inv from public.invoices where id = v.invoice_id for update;
  if not found then
    raise exception 'Invoice not found.' using errcode = 'no_data_found';
  end if;
  select * into old from public.refunds where request_key = v.request_key;
  if found then
    if old.invoice_id = v.invoice_id and old.amount = v.amount and old.method = v.method and old.payment_date = v.payment_date
       and old.reference = v.reference then
      return old.id;
    end if;
    raise exception 'This refund is already saved.' using errcode = 'BL012';
  end if;
  if v.payment_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'The date is in the future.' using errcode = 'BL011';
  end if;
  if v.amount > (select refundable from public.invoice_balances where id = inv.id) then
    raise exception 'This is more than can be refunded.' using errcode = 'BL025';
  end if;
  insert into public.refunds (request_key, invoice_id, customer_id, amount, payment_date, method, reference, note)
  values (v.request_key, inv.id, inv.customer_id, v.amount, v.payment_date, v.method, v.reference, v.note)
  returning * into v;
  perform public.log_activity('recorded', 'refund', v.id, inv.number);
  return v.id;
end;
$$;

create or replace function public.reverse_refund(p_id bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.refunds;
begin
  perform public.quotation_admin_only();
  if coalesce(char_length(btrim(p_reason)), 0) not between 3 and 300 then
    raise exception 'A reason is needed.' using errcode = 'invalid_parameter_value';
  end if;
  perform 1 from public.invoices where id = (select invoice_id from public.refunds where id = p_id) for update;
  select * into v from public.refunds where id = p_id for update;
  if not found then
    raise exception 'Refund not found.' using errcode = 'no_data_found';
  end if;
  if v.reversed_at is not null then
    raise exception 'This refund is already reversed.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  update public.refunds set reversed_at = now() where id = p_id;
  perform public.log_activity('reversed', 'refund', p_id, (select number from public.invoices where id = v.invoice_id), btrim(p_reason));
end;
$$;

-- Cancels an issued invoice. It keeps its number and is marked CANCELLED. Not
-- possible while it has payments (BL021) or a credit note (BL022).
create or replace function public.cancel_invoice(p_id bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.invoices;
begin
  perform public.quotation_admin_only();
  if coalesce(char_length(btrim(p_reason)), 0) not between 3 and 300 then
    raise exception 'A reason is needed.' using errcode = 'invalid_parameter_value';
  end if;
  select * into v from public.invoices where id = p_id for update;
  if not found then
    raise exception 'Invoice not found.' using errcode = 'no_data_found';
  end if;
  if v.status <> 'issued' then
    raise exception 'Only an issued invoice can be cancelled.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  if exists (select 1 from public.credit_notes where invoice_id = p_id) then
    raise exception 'This invoice has a credit note.' using errcode = 'BL022';
  end if;
  if exists (select 1 from public.payments where invoice_id = p_id and state in ('received', 'pending')) then
    raise exception 'This invoice has payments.' using errcode = 'BL021';
  end if;
  update public.invoices set status = 'cancelled', cancelled_at = now(), updated_at = now() where id = p_id;
  perform public.log_activity('cancelled', 'invoice', p_id, v.number, btrim(p_reason));
end;
$$;

create or replace function public.set_credit_note_share(p_id bigint, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.quotation_admin_only();
  update public.credit_notes set share_enabled = p_enabled where id = p_id;
  if not found then
    raise exception 'Credit note not found.' using errcode = 'no_data_found';
  end if;
end;
$$;

-- What a credit note's private link shows, without a login.
create or replace function public.public_credit_note(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'note', to_jsonb(v) - array['id', 'fy', 'request_key', 'customer_id', 'invoice_id', 'share_token', 'share_enabled', 'created_by', 'created_at'],
    'items', (
      select jsonb_agg(to_jsonb(i) - array['id', 'credit_note_id', 'invoice_id', 'invoice_item_id'] order by i.sort_order)
      from public.credit_note_items i where i.credit_note_id = v.id),
    'images', (
      select coalesce(jsonb_object_agg(m.id, jsonb_build_object('type', m.type, 'data', m.data)), '{}')
      from public.quotation_images m where m.id in (v.business ->> 'logo_id', v.business ->> 'signature_id')))
  from public.credit_notes v
  where v.share_token = p_token and v.share_enabled;
$$;

-- What is paid and credited on the invoice behind a private link.
create or replace function public.public_invoice_money(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('paid', paid, 'credited', credited) from public.invoice_balances
  where share_token = p_token and share_enabled and status <> 'draft';
$$;

-- Who may call what --------------------------------------------------------------------------
revoke all on function
  public.invoice_open_amount(bigint), public.use_advances(bigint), public.keep_refunded_money(), public.create_credit_note(jsonb),
  public.record_refund(jsonb), public.reverse_refund(bigint, text), public.cancel_invoice(bigint, text),
  public.set_credit_note_share(bigint, boolean), public.public_credit_note(text), public.public_invoice_money(text)
from public, anon, authenticated;
grant execute on function
  public.create_credit_note(jsonb), public.record_refund(jsonb), public.reverse_refund(bigint, text),
  public.cancel_invoice(bigint, text), public.set_credit_note_share(bigint, boolean)
to authenticated;
grant execute on function public.public_credit_note(text), public.public_invoice_money(text) to anon, authenticated;
