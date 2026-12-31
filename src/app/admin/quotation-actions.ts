"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import type { Product } from "@/lib/product";
import {
  checkQuotation, checkSettings, idOrNull, imageType, MAX_IMAGE_BYTES, quotationsSetupMessage,
  type QuotationErrors, type QuotationInput, type SettingsInput,
} from "@/lib/quotation";
import { getSettings, setupNeeded } from "@/lib/quotation-data";

export type QuotationResult = { ok: boolean; message: string; id?: number; errors?: QuotationErrors };
const failed = (message: string): QuotationResult => ({ ok: false, message });
const NO_FUNCTION = "PGRST202"; // a database update has not been run
const badId = (id: unknown) => !Number.isSafeInteger(id) || (id as number) <= 0;

// Error codes raised by the functions in supabase/007_quotations.sql.
function explain(error: { code?: string; message?: string }) {
  if (setupNeeded(error)) return quotationsSetupMessage;
  if (error.code === "55000") return "This quotation has changed in the meantime. Reload the page to see its current status.";
  if (error.code === "P0002") return "Quotation not found. It may have been deleted.";
  if (error.code === "23502") return "Fill in the GST % for every item and charge before marking it as sent.";
  if (error.code === "23503" && error.message?.includes("customer")) return "The linked customer no longer exists. Remove the link and save again.";
  if (error.code === "23503")
    return error.message?.includes("enquiry")
      ? "The linked enquiry was deleted. Remove the link and save again."
      : "One of these items was deleted from Products & Services. Remove it and add it again.";
  return "Could not save. Please try again.";
}

function refresh() {
  revalidatePath("/admin/quotations", "layout");
  revalidatePath("/admin/enquiries", "layout");
  revalidatePath("/admin/products", "layout");
  revalidatePath("/admin/customers", "layout");
}

// Saves a new quotation (id is null) or a draft. All totals are worked out
// here again; the ones shown in the browser are never used.
export async function saveQuotation(id: number | null, input: QuotationInput): Promise<QuotationResult> {
  const { supabase } = await requireAdmin();
  if (id !== null && badId(id)) return failed("Quotation not found.");
  const { settings, message } = await getSettings();
  if (!settings) return failed(message);
  const { errors, values } = checkQuotation(input, settings);
  if (Object.keys(errors).length) return { ...failed("Please check the marked fields."), errors };
  let { data, error } = await supabase.rpc("save_customer_quotation", { p_id: id, p: values, p_customer_id: idOrNull(input.customer_id) });
  // Until supabase/010_invoices.sql has been run there are no customers yet.
  if (error?.code === NO_FUNCTION) ({ data, error } = await supabase.rpc("save_quotation", { p_id: id, p: values }));
  if (error) return failed(explain(error));
  refresh();
  return { ok: true, message: "Saved.", id: Number(data) };
}

async function change(fn: string, args: Record<string, unknown>, message: string, older?: string): Promise<QuotationResult> {
  const { supabase } = await requireAdmin();
  if (badId(args.p_id)) return failed("Quotation not found.");
  let { data, error } = await supabase.rpc(fn, args);
  if (error?.code === NO_FUNCTION && older) ({ data, error } = await supabase.rpc(older, args));
  if (error) return failed(explain(error));
  refresh();
  return { ok: true, message, id: Number(data) || undefined };
}

export async function setQuotationStatus(id: number, status: "sent" | "accepted" | "rejected") {
  return change("set_quotation_status", { p_id: id, p_status: status }, `Marked as ${status}.`);
}
export async function copyQuotation(id: number, mode: "revise" | "duplicate") {
  return change("copy_customer_quotation", { p_id: id, p_mode: mode }, "Copied.", "copy_quotation");
}
export async function deleteQuotation(id: number) {
  return change("delete_quotation", { p_id: id }, "Deleted.");
}
export async function setQuotationShare(id: number, enabled: boolean) {
  return change("set_quotation_share", { p_id: id, p_enabled: enabled === true }, enabled ? "The customer link is on." : "The customer link is off.");
}

// All active items, for the item picker. The form loads them once and searches
// them in the browser.
export type PickItem = Pick<Product, "id" | "name" | "size" | "category" | "unit" | "hsn_sac" | "default_rate" | "gst_percent" | "description">;
export async function listProducts(): Promise<{ items: PickItem[]; message: string }> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("products")
    .select("id, name, size, category, unit, hsn_sac, default_rate, gst_percent, description")
    .eq("is_active", true)
    .order("name")
    .order("default_rate")
    .limit(1000)
    .returns<PickItem[]>();
  if (error) return { items: [], message: setupNeeded(error) ? quotationsSetupMessage : "Could not load your items. Please try again." };
  return { items: data ?? [], message: "" };
}

// A new picture as base64, null to remove it, undefined to keep the current one.
export type Picture = string | null | undefined;

export async function saveQuotationSettings(input: SettingsInput, logo?: Picture, signature?: Picture): Promise<QuotationResult> {
  const { supabase } = await requireAdmin();
  const { errors, values } = checkSettings(input ?? {});
  if (Object.keys(errors).length) return { ...failed("Please check the marked fields."), errors: errors as QuotationErrors };

  const pictures: Record<string, unknown> = {};
  for (const [name, data] of [["logo", logo], ["signature", signature]] as const) {
    if (data === undefined) continue;
    if (data === null) {
      pictures[name] = null;
      continue;
    }
    const bytes = typeof data === "string" ? Buffer.from(data, "base64") : Buffer.alloc(0);
    const type = imageType(bytes);
    if (!type || bytes.length > MAX_IMAGE_BYTES) return { ...failed(""), errors: { [name]: "Use a PNG or JPG picture up to 300 KB." } };
    pictures[name] = { type, data: bytes.toString("base64") };
  }
  const { error } = await supabase.rpc("save_quotation_settings", { p: { ...values, ...pictures } });
  if (error) return failed(explain(error));
  refresh();
  return { ok: true, message: "Settings saved. New quotations will use them." };
}
