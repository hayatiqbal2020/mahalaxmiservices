import "server-only";
import { connection } from "next/server";
import { requireAdmin } from "./admin";
import { NO_PRODUCTS_TABLE } from "./product";
import { quotationsSetupMessage, type Images, type Quotation, type QuotationItem, type QuotationSettings } from "./quotation";
import type { PdfData } from "./quotation-pdf";
import { supabaseConfigured } from "./supabase/env";
import { createAnonClient } from "./supabase/server";

type DbError = { code?: string } | null;
export const setupNeeded = (error: DbError) => [...NO_PRODUCTS_TABLE, "PGRST202"].includes(error?.code ?? "");
export const loadMessage = (error: DbError, fallback: string) => (setupNeeded(error) ? quotationsSetupMessage : fallback);

export async function getSettings() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.from("quotation_settings").select("*").eq("id", 1).maybeSingle<QuotationSettings>();
  return { settings: data, message: data ? "" : loadMessage(error, "Could not load the quotation settings.") };
}

type Found = { quotation: Quotation; items: QuotationItem[]; message: "" } | { quotation: null; items: []; message: string };

export async function getQuotation(id: string): Promise<Found> {
  const { supabase } = await requireAdmin();
  const none = (message: string): Found => ({ quotation: null, items: [], message });
  if (!/^[1-9]\d{0,14}$/.test(id)) return none("Quotation not found.");
  const [q, items] = await Promise.all([
    supabase.from("quotations").select("*").eq("id", Number(id)).maybeSingle<Quotation>(),
    supabase.from("quotation_items").select("*").eq("quotation_id", Number(id)).order("sort_order").returns<QuotationItem[]>(),
  ]);
  if (q.error || items.error) return none(loadMessage(q.error ?? items.error, "Could not load this quotation."));
  if (!q.data) return none("Quotation not found.");
  return { quotation: q.data, items: items.data ?? [], message: "" };
}

// The logo and signature with these ids.
export async function getImages(...ids: (string | null)[]): Promise<Images> {
  const wanted = ids.filter((id): id is string => Boolean(id));
  if (!wanted.length) return {};
  const { supabase } = await requireAdmin();
  const found = await Promise.all(
    wanted.map((id) => supabase.from("quotation_images").select("*").eq("id", id).maybeSingle<{ id: string; type: string; data: string }>()),
  );
  return Object.fromEntries(found.flatMap(({ data }) => (data ? [[data.id, { type: data.type, data: data.data }]] : [])));
}

// What a customer's private link opens. Needs no login: the database gives out
// one quotation, and only for its exact code: 12 characters, or
// 64 until supabase/009_short_links.sql has been run.
export async function getPublicQuotation(token: string): Promise<{ data: PdfData | null; failed: boolean }> {
  await connection();
  if (!supabaseConfigured || !/^([a-z2-9]{12}|[0-9a-f]{64})$/.test(token)) return { data: null, failed: false };
  const { data, error } = await createAnonClient().rpc("public_quotation", { p_token: token });
  return { data: (data as PdfData | null) ?? null, failed: Boolean(error) };
}
