import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { checkQuotation, type Business, type ItemInput, type QuotationInput } from "../src/lib/quotation.ts";

const sql = (file: string) => readFileSync(new URL(`../supabase/${file}`, import.meta.url), "utf8");

export const ADMIN = "11111111-1111-1111-1111-111111111111";
export const SWITCHED_OFF = "22222222-2222-2222-2222-222222222222";

// A throwaway Postgres in memory, set up with the project's own scripts and a
// small stand-in for the parts Supabase provides. Never touches real data.
export async function testDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  await db.exec(sql("schema.sql"));
  for (const file of ["006_products.sql", "007_quotations.sql", "008_wholesale_price.sql", "009_short_links.sql"]) await db.exec(sql(file)); // running again must be safe
  await db.exec(`
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@example.com');
    insert into auth.users (id, email) values ('${SWITCHED_OFF}', 'off@example.com');
  `);
  return db;
}

// Runs one statement the way Supabase does for a visitor or a signed-in user.
export async function as<T>(db: PGlite, who: string | null, query: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true)", [who ?? ""]);
    await tx.exec(`set local role ${who ? "authenticated" : "anon"}`);
    return (await tx.query<T>(query, params)).rows;
  });
}

export const BUSINESS: Business = {
  name: "Test Business", address: "Ranchi", phone: "9000000000", email: "", state: "Jharkhand", gstin: "20ACJFM2800M1ZG",
  account_name: "", bank_name: "", account_number: "", ifsc: "", upi_id: "", logo_id: null, signature_id: null,
};

export const line = (over: Partial<ItemInput> = {}): ItemInput => ({
  product_id: null, name: "Test item", size: "", description: "", unit: "Nos", hsn_sac: "", quantity: "1", rate: "100",
  gst_percent: "18", ...over,
});
export const form = (over: Partial<QuotationInput> = {}): QuotationInput => ({
  enquiry_id: null, customer_name: "Test Customer", company: "", phone: "9000000001", email: "", billing_address: "",
  site_address: "", customer_state: "Jharkhand", customer_gstin: "", service: "Refilling", quote_date: "2026-06-01",
  valid_until: "2026-06-16", discount_type: "percent", discount_value: "", transport_amount: "", transport_gst: "",
  fitting_amount: "", fitting_gst: "", terms: "", internal_notes: "SECRET NOTE", items: [line()], ...over,
});
// A checked quotation, ready for save_quotation, with these products on it.
export const sampleQuotation = (products: number[], customer_name: string) =>
  checkQuotation(form({ customer_name, items: products.map((product_id) => line({ product_id })) }), BUSINESS).values;
