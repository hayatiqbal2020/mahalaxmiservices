-- Payments, advances and receipts. Run this file once in the Supabase SQL Editor,
-- after 010_invoices.sql. It adds new tables and functions only: existing
-- quotations and invoices are not changed. Running it again is safe.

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
