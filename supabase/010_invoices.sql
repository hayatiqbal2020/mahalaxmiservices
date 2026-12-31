-- Invoices, part 1: customers, billing settings, invoice numbers, invoices with
-- their items, and the activity log. Run 006 to 009 first.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- It only adds things: your quotations, products and enquiries stay as they are.
-- (Already included in schema.sql for new projects.)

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
