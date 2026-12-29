-- Lets active admins delete an enquiry from the admin panel. Deleting is
-- permanent. Website visitors and switched-off accounts still cannot.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- (Already included in schema.sql for new projects.)

grant delete on public.enquiry to authenticated;

drop policy if exists "Active admins delete enquiries" on public.enquiry;
create policy "Active admins delete enquiries" on public.enquiry
  for delete to authenticated using ((select public.is_active_admin()));
