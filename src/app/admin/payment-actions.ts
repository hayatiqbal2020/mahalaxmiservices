"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { idOrNull, isDate, oneLine } from "@/lib/gst";
import { checkPayment, type PaymentErrors, type PaymentInput } from "@/lib/payment";

export type PaymentResult = { ok: boolean; message: string; id?: number; errors?: PaymentErrors };
const failed = (message: string): PaymentResult => ({ ok: false, message });
const CHANGED = "This has changed in the meantime. Reload the page to see how it is now.";

// Error codes raised by the functions in supabase/012_payments.sql and 013_credit_notes.sql.
function explain(error: { code?: string }) {
  switch (error.code) {
    case "BL010": return "This is more than what can still be paid. Reload the page to see the newest balance.";
    case "BL011": return "Check the date. It cannot be in the future, or before the cheque was received.";
    case "BL012": return "This payment is already saved. Open Payments to see it.";
    case "BL013": return "The invoice of this quotation is already issued. Open the invoice and record the payment there.";
    case "BL023": return "Money from this payment was already refunded. Reverse the refund on the invoice page first.";
    case "BL025": return "This is more than what can be refunded. Reload the page to see the newest amount.";
    case "55000": return CHANGED;
    case "P0002": return "Not found. Reload the page.";
  }
  return billingMessage(error, "Could not save. Please try again.");
}

function refresh() {
  for (const page of ["payments", "invoices", "quotations", "customers"]) revalidatePath(`/admin/${page}`, "layout");
}

// Saves a payment for an invoice, or an advance for a quotation. `key` is made
// once for each filled-in form: sending it again never saves a second payment.
export async function savePayment(target: { invoice?: number; quotation?: number }, key: string, input: PaymentInput): Promise<PaymentResult> {
  const { supabase } = await requireAdmin();
  const invoice_id = idOrNull(target?.invoice);
  const quotation_id = idOrNull(target?.quotation);
  if (Boolean(invoice_id) === Boolean(quotation_id) || typeof key !== "string" || !/^[0-9a-f]{32}$/.test(key)) return failed(CHANGED);
  const { errors, values } = checkPayment(input);
  if (Object.keys(errors).length) return { ...failed("Please check the marked fields."), errors };
  const { data, error } = await supabase.rpc("record_payment", { p: { ...values, invoice_id, quotation_id, request_key: key } });
  if (error) {
    const message = explain(error);
    return { ...failed(message), ...(error.code === "BL010" && { errors: { amount: message } }) };
  }
  refresh();
  return { ok: true, message: "Saved.", id: Number(data) };
}

// Saves money given back to a customer, above what the invoice asks for.
export async function saveRefund(invoice: number, key: string, input: PaymentInput): Promise<PaymentResult> {
  const { supabase } = await requireAdmin();
  const invoice_id = idOrNull(invoice);
  if (!invoice_id || typeof key !== "string" || !/^[0-9a-f]{32}$/.test(key)) return failed(CHANGED);
  const { errors, values } = checkPayment(input);
  if (Object.keys(errors).length) return { ...failed("Please check the marked fields."), errors };
  const { data, error } = await supabase.rpc("record_refund", { p: { ...values, invoice_id, request_key: key } });
  if (error) {
    const message = error.code === "BL012" ? "This refund is already saved. Open the invoice to see it." : explain(error);
    return { ...failed(message), ...(error.code === "BL025" && { errors: { amount: message } }) };
  }
  refresh();
  return { ok: true, message: "Saved.", id: Number(data) };
}
export async function reverseRefund(id: number, reason: string): Promise<PaymentResult> {
  const why = oneLine(reason);
  if (why.length < 3 || why.length > 300) return failed("Write a short reason (3 to 300 characters).");
  return change(id, "reverse_refund", { p_reason: why }, "The refund is reversed. The amount is to be refunded again.");
}

async function change(id: number, fn: string, args: object, message: string): Promise<PaymentResult> {
  const { supabase } = await requireAdmin();
  if (!idOrNull(id)) return failed("Payment not found.");
  const { error } = await supabase.rpc(fn, { p_id: id, ...args });
  if (error) return failed(explain(error));
  refresh();
  return { ok: true, message };
}

export async function clearCheque(id: number, date: string): Promise<PaymentResult> {
  if (typeof date !== "string" || !isDate(date)) return failed("Choose a date.");
  return change(id, "settle_cheque", { p_cleared: true, p_date: date }, "The cheque is cleared and counted as paid.");
}
export async function bounceCheque(id: number, reason: string): Promise<PaymentResult> {
  return change(id, "settle_cheque", { p_cleared: false, p_reason: oneLine(reason).slice(0, 300) }, "Marked as bounced. The amount is due again.");
}
export async function reversePayment(id: number, reason: string): Promise<PaymentResult> {
  const why = oneLine(reason);
  if (why.length < 3 || why.length > 300) return failed("Write a short reason (3 to 300 characters).");
  return change(id, "reverse_payment", { p_reason: why }, "The payment is reversed.");
}
export async function setPaymentShare(id: number, enabled: boolean): Promise<PaymentResult> {
  return change(id, "set_payment_share", { p_enabled: enabled === true }, enabled ? "The customer link is on." : "The customer link is off.");
}
