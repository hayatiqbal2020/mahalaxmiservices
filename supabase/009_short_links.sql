-- Quotations: a short private link for customers, such as /q/k7m2x9pa4tqe.
-- The long links made before this update stop working.
-- Run once in Supabase after 007_quotations.sql: SQL Editor -> New query ->
-- paste -> Run. Safe to run again. (Already included in schema.sql.)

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
