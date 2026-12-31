-- Credit notes, refunds and cancelling invoices. Run this file once in the
-- Supabase SQL Editor, after 012_payments.sql. Existing quotations, invoices and
-- payments are not changed. Running it again is safe. If you ever run 012 again,
-- run this file again after it.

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
