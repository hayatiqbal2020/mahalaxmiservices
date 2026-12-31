"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { billingMessage, getCredited, getInvoice } from "@/lib/billing-data";
import { checkCredit, creditLines, type CreditErrors, type CreditInput } from "@/lib/credit";
import { idOrNull } from "@/lib/gst";
import type { InvoiceItem } from "@/lib/invoice";

export type CreditResult = { ok: boolean; message: string; id?: number; errors?: CreditErrors };
const failed = (message: string): CreditResult => ({ ok: false, message });
const CHANGED = "This invoice has changed in the meantime. Reload the page to see how it is now.";

// Error codes raised by the functions in supabase/013_credit_notes.sql.
function explain(error: { code?: string }) {
  switch (error.code) {
    case "BL011": return "Check the date. It cannot be in the future or before the invoice date.";
    case "BL012": return "This credit note is already saved. Open Credit Notes to see it.";
    case "BL020": case "BL024": case "55000": return CHANGED;
    case "P0002": return "Not found. Reload the page.";
  }
  return billingMessage(error, "Could not save. Please try again.");
}

function refresh() {
  for (const page of ["credit-notes", "invoices", "payments", "quotations", "customers"]) revalidatePath(`/admin/${page}`, "layout");
}

// Makes a credit note. All amounts are worked out here again. `key` is made once
// for each filled-in form, and `seen` is what was already credited when it was
// opened: together they make sure nothing is credited twice.
export async function saveCreditNote(invoiceId: number, key: string, seen: number, input: CreditInput): Promise<CreditResult> {
  const { supabase } = await requireAdmin();
  if (!idOrNull(invoiceId) || typeof key !== "string" || !/^[0-9a-f]{32}$/.test(key)) return failed(CHANGED);
  const before = await supabase.from("credit_notes").select("id").eq("request_key", key).eq("invoice_id", invoiceId).maybeSingle<{ id: number }>();
  if (before.error) return failed(explain(before.error));
  if (before.data) return { ok: true, message: "Saved.", id: before.data.id };
  const [{ invoice, items, message }, { done, message: doneMessage }] = await Promise.all([getInvoice(String(invoiceId)), getCredited(invoiceId)]);
  if (!invoice || !done) return failed(message || doneMessage);
  if (invoice.status !== "issued" || invoice.credited !== seen) return failed(CHANGED);
  const { errors, values } = checkCredit(input, invoice, creditLines(invoice, items as (InvoiceItem & { id: number })[], done));
  if (Object.keys(errors).length) return { ...failed("Please check the marked fields."), errors };
  const { data, error } = await supabase.rpc("create_credit_note", { p: { ...values, request_key: key } });
  if (error) return failed(explain(error));
  refresh();
  return { ok: true, message: "Saved.", id: Number(data) };
}

export async function setCreditNoteShare(id: number, enabled: boolean): Promise<CreditResult> {
  const { supabase } = await requireAdmin();
  if (!idOrNull(id)) return failed("Credit note not found.");
  const { error } = await supabase.rpc("set_credit_note_share", { p_id: id, p_enabled: enabled === true });
  if (error) return failed(explain(error));
  refresh();
  return { ok: true, message: enabled ? "The customer link is on." : "The customer link is off." };
}
