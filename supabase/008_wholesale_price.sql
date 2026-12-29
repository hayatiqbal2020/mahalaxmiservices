-- Products & Services: an optional wholesale price for each item. For admins
-- only: it is never copied to a quotation.
-- Run once in Supabase after 006_products.sql: SQL Editor -> New query ->
-- paste -> Run. Safe to run again. (Already included in schema.sql.)

alter table public.products
  add column if not exists wholesale_price numeric(12, 2) check (wholesale_price >= 0); -- before GST, null = not set
