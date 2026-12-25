-- Lets admins correct what the customer sent (name, phone, email, service,
-- message) from the admin panel, as well as the follow-up fields.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- (Already included in schema.sql for new projects.)

grant update (name, phone, email, service, message) on public.enquiry to authenticated;
