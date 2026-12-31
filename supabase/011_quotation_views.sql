-- Quotations: when a customer opens the private link, and on what device.
-- Run once in Supabase after 010_invoices.sql: SQL Editor -> New query ->
-- paste -> Run. Safe to run again. (Already included in schema.sql.)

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
