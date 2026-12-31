import "server-only";
import { connection } from "next/server";
import { requireAdmin } from "./admin";
import type { CreditItem, CreditNote, PublicCreditNote } from "./credit";
import type { Customer } from "./customer";
import { billingSetupMessage, financialYear, invoiceLabel, type BillingSettings, type Invoice, type InvoiceItem, type PublicInvoice } from "./invoice";
import { paise, today, type Images } from "./gst";
import type { Payment, PublicPayment } from "./payment";
import { isShareToken, quotationLabel } from "./quotation";
import { getQuotation, getSettings, setupNeeded } from "./quotation-data";
import { supabaseConfigured } from "./supabase/env";
import { createAnonClient } from "./supabase/server";

export const billingMessage = (error: { code?: string } | null, fallback: string) => (setupNeeded(error) ? billingSetupMessage : fallback);

export async function getCustomer(id: unknown): Promise<{ customer: Customer | null; message: string }> {
  const { supabase } = await requireAdmin();
  if (typeof id !== "string" || !/^[1-9]\d{0,14}$/.test(id)) return { customer: null, message: "Customer not found." };
  const { data, error } = await supabase.from("customers").select("*").eq("id", Number(id)).maybeSingle<Customer>();
  if (error) return { customer: null, message: billingMessage(error, "Could not load this customer.") };
  return { customer: data, message: data ? "" : "Customer not found." };
}

type Found = { invoice: Invoice; items: InvoiceItem[]; message: "" } | { invoice: null; items: []; message: string };

export async function getInvoice(id: string): Promise<Found> {
  const { supabase } = await requireAdmin();
  const none = (message: string): Found => ({ invoice: null, items: [], message });
  if (!/^[1-9]\d{0,14}$/.test(id)) return none("Invoice not found.");
  const [inv, items] = await Promise.all([
    supabase.from("invoice_balances").select("*").eq("id", Number(id)).maybeSingle<Invoice>(),
    supabase.from("invoice_items").select("*").eq("invoice_id", Number(id)).order("sort_order").returns<InvoiceItem[]>(),
  ]);
  if (inv.error || items.error) return none(billingMessage(inv.error ?? items.error, "Could not load this invoice."));
  if (!inv.data) return none("Invoice not found.");
  return { invoice: inv.data, items: items.data ?? [], message: "" };
}

// What an invoice's private link opens. Needs no login: the database gives out
// one invoice, and only for its exact code.
export async function getPublicInvoice(token: string) {
  await connection();
  if (!supabaseConfigured || !isShareToken(token)) return { data: null, failed: false };
  const supabase = createAnonClient();
  const [found, money] = await Promise.all([
    supabase.rpc("public_invoice", { p_token: token }),
    supabase.rpc("public_invoice_money", { p_token: token }),
  ]);
  const error = found.error ?? money.error; // never ask for a payment that may already be made
  const data = found.data as { invoice: Omit<PublicInvoice, "paid" | "credited">; items: InvoiceItem[]; images: Images } | null;
  if (error || !data) return { data: null, failed: Boolean(error) };
  return { data: { ...data, invoice: { ...data.invoice, ...(money.data as { paid: number; credited: number }) } }, failed: false };
}

export async function getPayment(id: string): Promise<{ payment: Payment | null; message: string }> {
  const { supabase } = await requireAdmin();
  if (!/^[1-9]\d{0,14}$/.test(id)) return { payment: null, message: "Payment not found." };
  const { data, error } = await supabase.from("payments").select("*").eq("id", Number(id)).maybeSingle<Payment>();
  if (error) return { payment: null, message: billingMessage(error, "Could not load this payment.") };
  return { payment: data, message: data ? "" : "Payment not found." };
}

// What a receipt's private link opens. Needs no login, like an invoice's.
export async function getPublicPayment(token: string) {
  await connection();
  if (!supabaseConfigured || !isShareToken(token)) return { data: null, failed: false };
  const { data, error } = await createAnonClient().rpc("public_payment", { p_token: token });
  return { data: data as { payment: PublicPayment; images: Images } | null, failed: Boolean(error) };
}

const LINES = "source, invoice_item_id, quantity, taxable_amount, tax_amount";
// What was credited on an invoice so far, line by line.
export async function getCredited(invoice: number): Promise<{ done: CreditItem[] | null; message: string }> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.from("credit_note_items").select(LINES).eq("invoice_id", invoice).returns<CreditItem[]>();
  return error ? { done: null, message: billingMessage(error, "Could not load the credit notes.") } : { done: data, message: "" };
}

export async function getCreditNote(id: string): Promise<{ note: CreditNote; items: CreditItem[]; message: "" } | { note: null; items: []; message: string }> {
  const { supabase } = await requireAdmin();
  const none = (message: string) => ({ note: null, items: [] as [], message });
  if (!/^[1-9]\d{0,14}$/.test(id)) return none("Credit note not found.");
  const [note, items] = await Promise.all([
    supabase.from("credit_notes").select("*").eq("id", Number(id)).maybeSingle<CreditNote>(),
    supabase.from("credit_note_items").select("*").eq("credit_note_id", Number(id)).order("sort_order").returns<CreditItem[]>(),
  ]);
  if (note.error || items.error) return none(billingMessage(note.error ?? items.error, "Could not load this credit note."));
  return note.data ? { note: note.data, items: items.data ?? [], message: "" } : none("Credit note not found.");
}

// What a credit note's private link opens. Needs no login, like an invoice's.
export async function getPublicCreditNote(token: string) {
  await connection();
  if (!supabaseConfigured || !isShareToken(token)) return { data: null, failed: false };
  const { data, error } = await createAnonClient().rpc("public_credit_note", { p_token: token });
  return { data: data as { note: PublicCreditNote; items: CreditItem[]; images: Images } | null, failed: Boolean(error) };
}

export type PaymentTarget = {
  invoice?: number; quotation?: number; label: string; customer: string;
  refund?: boolean; // money goes back to the customer
  total: number; credited?: number; paid: number; held: number; // rupees
  open: number; // paise that can still be paid, or refunded
};
// What a new payment is for: ?invoice=5, or ?quotation=5 for an advance.
export async function getPaymentTarget(query: { invoice?: unknown; quotation?: unknown }): Promise<{ target: PaymentTarget | null; message: string }> {
  const { supabase } = await requireAdmin();
  const none = (message: string) => ({ target: null, message });
  const finish = (t: Omit<PaymentTarget, "open">) => {
    const open = paise(t.total) - paise(t.credited ?? 0) - paise(t.paid) - paise(t.held);
    if (open > 0) return { target: { ...t, open }, message: "" };
    return none(t.held > 0 ? `Nothing is left to pay on ${t.label} while a cheque is waiting.` : `${t.label} is already fully paid.`);
  };
  if (typeof query.invoice === "string") {
    const { invoice: inv, message } = await getInvoice(query.invoice);
    if (!inv) return none(message);
    if (inv.status !== "issued") return none("Only an issued invoice can be paid.");
    return finish({ invoice: inv.id, label: invoiceLabel(inv), customer: inv.customer_name, total: inv.grand_total, credited: inv.credited, paid: inv.paid, held: inv.held });
  }
  if (typeof query.quotation === "string") {
    const { quotation: q, message } = await getQuotation(query.quotation);
    if (!q) return none(message);
    if (q.status !== "accepted") return none("Only an accepted quotation can have an advance.");
    const [advances, issued] = await Promise.all([
      supabase.from("payments").select("amount, state").eq("quotation_id", q.id).is("invoice_id", null).returns<Pick<Payment, "amount" | "state">[]>(),
      supabase.from("invoices").select("id").eq("quotation_id", q.id).eq("status", "issued").limit(1),
    ]);
    const error = advances.error ?? issued.error;
    if (error) return none(billingMessage(error, "Could not load this quotation."));
    if (issued.data?.length) return none("The invoice of this quotation is already issued. Open the invoice and record the payment there.");
    const sum = (state: string) => (advances.data ?? []).reduce((all, p) => all + (p.state === state ? paise(p.amount) : 0), 0) / 100;
    return finish({ quotation: q.id, label: quotationLabel(q), customer: q.customer_name, total: q.grand_total, paid: sum("received"), held: sum("pending") });
  }
  return none("Open an unpaid invoice and press Record payment.");
}

// What a refund on an invoice is for.
export async function getRefundTarget(id: string): Promise<{ target: PaymentTarget | null; message: string }> {
  const { invoice: inv, message } = await getInvoice(id);
  if (!inv) return { target: null, message };
  if (inv.refundable <= 0) return { target: null, message: "Nothing is to be refunded on this invoice." };
  return {
    target: {
      refund: true, invoice: inv.id, label: invoiceLabel(inv), customer: inv.customer_name, total: inv.grand_total, credited: inv.credited,
      paid: (paise(inv.paid) + paise(inv.refundable)) / 100, held: inv.held, open: paise(inv.refundable),
    },
    message: "",
  };
}

// What a draft is made with: the business details and the billing settings.
export async function getInvoiceSetup() {
  const { supabase } = await requireAdmin();
  const [{ settings: business, message }, billing] = await Promise.all([
    getSettings(),
    supabase.from("billing_settings").select("*").eq("id", 1).maybeSingle<BillingSettings>(),
  ]);
  if (!business || !billing.data) return { setup: null, message: message || billingMessage(billing.error, "Could not load the billing settings.") };
  return { setup: { business, settings: billing.data }, message: "" };
}

// The billing settings, and the invoice numbers of the current financial year.
export async function getBillingSettings() {
  const { supabase } = await requireAdmin();
  const fy = financialYear(today());
  const [settings, counter, issued] = await Promise.all([
    supabase.from("billing_settings").select("*").eq("id", 1).maybeSingle<BillingSettings>(),
    supabase.from("billing_counters").select("last").eq("kind", "INV").eq("fy", fy).maybeSingle<{ last: number }>(),
    supabase.from("invoices").select("id").eq("fy", fy).limit(1),
  ]);
  const error = settings.error ?? counter.error ?? issued.error;
  if (error || !settings.data) return { settings: null, message: billingMessage(error, "Could not load the billing settings.") };
  return { settings: settings.data, fy, next: (counter.data?.last ?? 0) + 1, started: Boolean(issued.data?.length), message: "" };
}
