-- Enquiry source: where each enquiry came from (website, phone or email).
-- Existing enquiries, and every new one from the website form, are "website".
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- (Already included in schema.sql for new projects.)

alter table public.enquiry
  add column if not exists source text not null default 'website';

alter table public.enquiry drop constraint if exists enquiry_source_check;
alter table public.enquiry add constraint enquiry_source_check
  check (source in ('website', 'phone', 'email'));

grant update (source) on public.enquiry to authenticated;
