"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { billingMessage, getInvoice, getInvoiceSetup } from "@/lib/billing-data";
import { oneLine, type DocumentErrors } from "@/lib/gst";
import { checkInvoice, newInvoice, type InvoiceInput } from "@/lib/invoice";
import { getQuotation } from "@/lib/quotation-data";

export type InvoiceResult = { ok: boolean; message: string; id?: number; code?: string; errors?: DocumentErrors };
const failed = (message: string, code?: string): InvoiceResult => ({ ok: false, message, code });
const badId = (id: unknown) => !Number.isSafeInteger(id) || (id as number) <= 0;

// Error codes raised by the functions in supabase/010_invoices.sql and 013_credit_notes.sql.
function explain(error: { code?: string; message?: string }) {
  switch (error.code) {
    case "BL001": return "Your business details or GST type changed after this draft was saved. Open Edit, check it and save it again.";
    case "BL002": return "The invoice date is in the future. Open Edit and change it.";
    case "BL003": return "An invoice with a later date is already issued.";
    case "BL021": return "This invoice has payments, or a cheque that is not cleared. Reverse them first, or make a credit note instead.";
    case "BL022": return "This invoice has a credit note, so it cannot be cancelled.";
    case "55000": return "This invoice has changed in the meantime. Reload the page to see its current status.";
    case "P0002": return "Invoice not found. It may have been deleted.";
    case "23502": return "Fill in the HSN/SAC and GST % for every item and charge, and your GSTIN in Quotations → Settings, before issuing.";
    case "23505": return "This quotation already has an invoice. Reload the page to open it.";
    case "23503":
      return error.message?.includes("customer")
        ? "The linked customer no longer exists. Remove the link and save again."
        : "One of these items was deleted from Products & Services. Remove it and add it again.";
  }
  return billingMessage(error, "Could not save. Please try again.");
}

function refresh() {
  for (const page of ["invoices", "payments", "credit-notes", "quotations", "customers", "products"]) revalidatePath(`/admin/${page}`, "layout");
}

// Saves a new invoice (id is null) or a draft. All totals are worked out here
// again; the ones shown in the browser are never used.
export async function saveInvoice(id: number | null, input: InvoiceInput): Promise<InvoiceResult> {
  const { supabase } = await requireAdmin();
  if (id !== null && badId(id)) return failed("Invoice not found.");
  const { setup, message } = await getInvoiceSetup();
  if (!setup) return failed(message);
  const { errors, values } = checkInvoice(input, setup.business, setup.settings.gst_type);
  if (Object.keys(errors).length) return { ...failed("Please check the marked fields."), errors };
  const { data, error } = await supabase.rpc("save_invoice", { p_id: id, p: values });
  if (error) return failed(explain(error), error.code);
  refresh();
  return { ok: true, message: "Saved.", id: Number(data) };
}

// A copied document is checked like a typed one; say what is wrong with it.
async function saveCopy(input: InvoiceInput): Promise<InvoiceResult> {
  const result = await saveInvoice(null, input);
  const problems = Object.values(result.errors ?? {});
  return problems.length ? failed(`This could not be copied: ${problems.join(" ")}`) : result;
}

// Makes a draft invoice from an accepted quotation. The database refuses a
// second one while the first is not cancelled.
export async function convertQuotation(id: number): Promise<InvoiceResult> {
  await requireAdmin();
  const [{ quotation: q, items, message }, { setup, message: setupMessage }] = await Promise.all([getQuotation(String(id)), getInvoiceSetup()]);
  if (!q || !setup) return failed(message || setupMessage);
  if (q.status !== "accepted") return failed("Only an accepted quotation can become an invoice.");
  return saveCopy(newInvoice(setup.settings, { ...q, quotation_id: q.id, place_of_supply: q.customer_state, items }));
}

// A new draft with the same customer and items, for another sale.
export async function duplicateInvoice(id: number): Promise<InvoiceResult> {
  await requireAdmin();
  const [{ invoice, items, message }, { setup, message: setupMessage }] = await Promise.all([getInvoice(String(id)), getInvoiceSetup()]);
  if (!invoice || !setup) return failed(message || setupMessage);
  return saveCopy(newInvoice(setup.settings, { ...invoice, quotation_id: null, items }));
}

// Gives a draft its number and locks it. `earlierOk` is the answer to the
// question about a later-dated invoice (code BL003).
export async function issueInvoice(id: number, earlierOk = false): Promise<InvoiceResult> {
  const { supabase } = await requireAdmin();
  if (badId(id)) return failed("Invoice not found.");
  const { data, error } = await supabase.rpc("issue_invoice", { p_id: id, p_earlier_ok: earlierOk === true });
  if (error) return failed(explain(error), error.code);
  refresh();
  return { ok: true, message: `Issued as ${data}.`, id };
}

export async function setInvoiceShare(id: number, enabled: boolean): Promise<InvoiceResult> {
  const { supabase } = await requireAdmin();
  if (badId(id)) return failed("Invoice not found.");
  const { error } = await supabase.rpc("set_invoice_share", { p_id: id, p_enabled: enabled === true });
  if (error) return failed(explain(error), error.code);
  refresh();
  return { ok: true, message: enabled ? "The customer link is on." : "The customer link is off." };
}

export async function deleteInvoice(id: number): Promise<InvoiceResult> {
  const { supabase } = await requireAdmin();
  if (badId(id)) return failed("Invoice not found.");
  const { error } = await supabase.rpc("delete_invoice", { p_id: id });
  if (error) return failed(explain(error), error.code);
  refresh();
  return { ok: true, message: "Deleted." };
}

// The invoice keeps its number and is marked CANCELLED everywhere.
export async function cancelInvoice(id: number, reason: string): Promise<InvoiceResult> {
  const { supabase } = await requireAdmin();
  if (badId(id)) return failed("Invoice not found.");
  const why = oneLine(reason);
  if (why.length < 3 || why.length > 300) return failed("Write a short reason (3 to 300 characters).");
  const { error } = await supabase.rpc("cancel_invoice", { p_id: id, p_reason: why });
  if (error) return failed(explain(error), error.code);
  refresh();
  return { ok: true, message: "The invoice is cancelled." };
}
