import {
  addDays, businessOf, checkDocument, idOrNull, isDate, isHsn, itemInputs, oneLine, paise, rupees, showDate, STATES, stateWithCode, taxTypeFor, text, today, waNumber,
  type Business, type DocumentAmounts, type DocumentErrors, type DocumentItem, type DocumentView, type ItemInput,
} from "./gst.ts";
import { fromPaise } from "./money.ts";
import { upiLink } from "./upi.ts";

// Invoices: the checks and calculations shared by the form in the browser and
// the server. The GST rules themselves are in gst.ts, the same for quotations.

export const GST_TYPES = [
  { value: "regular", label: "Regular", title: "TAX INVOICE", note: "" },
  { value: "composition", label: "Composition", title: "BILL OF SUPPLY", note: "Composition taxable person, not eligible to collect tax on supplies" },
  { value: "unregistered", label: "Not registered", title: "INVOICE", note: "" },
] as const;
export type GstType = (typeof GST_TYPES)[number]["value"];
export const gstType = (value: string) => GST_TYPES.find((t) => t.value === value) ?? GST_TYPES[0];

// The financial year of a date: 2027-03-31 -> "26-27", 2027-04-01 -> "27-28".
export function financialYear(date: string) {
  const start = Number(date.slice(0, 4)) - (date.slice(5, 7) < "04" ? 1 : 0);
  return [start, start + 1].map((y) => String(y % 100).padStart(2, "0")).join("-");
}
export const invoiceNumber = (fy: string, n: number) => `INV/${fy}/${String(n).padStart(4, "0")}`;

// --- The form -------------------------------------------------------------------
export const INVOICE_FIELDS = [
  "customer_name", "company", "phone", "email", "billing_address", "site_address", "customer_gstin", "place_of_supply",
  "po_number", "po_date", "invoice_date", "due_date", "discount_type", "discount_value",
  "transport_amount", "transport_gst", "transport_hsn", "fitting_amount", "fitting_gst", "fitting_hsn",
  "terms", "internal_notes",
] as const;
export type InvoiceField = (typeof INVOICE_FIELDS)[number];
export type InvoiceInput = Record<InvoiceField, string> & {
  customer_id: number | null; quotation_id: number | null; items: ItemInput[];
};

export function checkInvoice(raw: Partial<InvoiceInput> | null | undefined, business: Business, type: GstType) {
  const input = raw ?? {};
  const regular = type === "regular";
  const { fields: f, errors, totals, taxType, values } = checkDocument(input, INVOICE_FIELDS, {
    phoneNeeded: false, // someone who walks in may not give one
    taxType: (v) => (regular ? taxTypeFor({ gstin: "yes", state: business.state }, v.place_of_supply) : "none"),
  });
  if (!STATES.includes(f.place_of_supply)) errors.place_of_supply = "Choose the place of supply.";
  if (f.po_number.length > 60) errors.po_number = "Use 60 characters or fewer.";
  if (f.po_date && !isDate(f.po_date)) errors.po_date = "Choose a date.";
  if (!isDate(f.invoice_date)) errors.invoice_date = "Choose a date.";
  else if (f.invoice_date > today()) errors.invoice_date = "The invoice date cannot be in the future.";
  if (!isDate(f.due_date)) errors.due_date = "Choose a date.";
  else if (isDate(f.invoice_date) && f.due_date < f.invoice_date) errors.due_date = "This is before the invoice date.";
  for (const k of ["transport_hsn", "fitting_hsn"] as const) {
    f[k] = f[k].replace(/\s/g, "");
    if (f[k] && !isHsn(f[k])) errors[k] = "HSN/SAC is 4 to 8 digits.";
  }
  return {
    errors,
    totals,
    taxType,
    // Ready for the save_invoice database function.
    values: {
      ...values,
      gst_type: type,
      customer_id: idOrNull(input.customer_id),
      quotation_id: idOrNull(input.quotation_id),
      po_date: f.po_date || null,
      transport_hsn: f.transport_hsn,
      fitting_hsn: f.fitting_hsn,
      transport_tax: fromPaise(totals.transportTax),
      fitting_tax: fromPaise(totals.fittingTax),
      // Without GST there are no GST percentages, and unregistered means no GSTIN.
      ...(!regular && { transport_gst: null, fitting_gst: null, items: values.items.map((i) => ({ ...i, gst_percent: null })) }),
      business: { ...businessOf(business), ...(type === "unregistered" && { gstin: "" }) },
    },
  };
}

// What a Regular invoice still needs before it can be issued: an HSN/SAC and a
// GST % on every line. The keys are the names of the form's boxes.
export function missingToIssue(
  inv: { gst_type: string } & Record<"transport_amount" | "transport_gst" | "transport_hsn" | "fitting_amount" | "fitting_gst" | "fitting_hsn", string | number | null>,
  items: { hsn_sac: string; gst_percent: string | number | null }[],
) {
  const missing: DocumentErrors = {};
  if (inv.gst_type !== "regular") return missing;
  const empty = (v: string | number | null) => v === null || String(v).trim() === "";
  items.forEach((item, i) => {
    if (empty(item.hsn_sac)) missing[`items.${i}.hsn_sac`] = "Enter the HSN/SAC.";
    if (empty(item.gst_percent)) missing[`items.${i}.gst_percent`] = "Enter the GST %.";
  });
  for (const k of ["transport", "fitting"] as const) {
    if (!(Number(inv[`${k}_amount`]) > 0)) continue;
    if (empty(inv[`${k}_hsn`])) missing[`${k}_hsn`] = "Enter the HSN/SAC.";
    if (empty(inv[`${k}_gst`])) missing[`${k}_gst`] = "Enter the GST %.";
  }
  return missing;
}

// --- Saved invoices ---------------------------------------------------------------
export type InvoiceItem = DocumentItem;
export type Invoice = DocumentAmounts & {
  id: number; number: string | null; status: "draft" | "issued" | "cancelled"; gst_type: GstType;
  customer_id: number | null; quotation_id: number | null;
  customer_name: string; company: string; phone: string; email: string; billing_address: string; site_address: string;
  customer_gstin: string; place_of_supply: string; po_number: string; po_date: string | null;
  invoice_date: string; due_date: string; transport_hsn: string; transport_tax: number; fitting_hsn: string; fitting_tax: number;
  // From the credit notes, payments and refunds. held: cheques that are not
  // cleared yet; refundable: money received above what the invoice asks for.
  credited: number; paid: number; held: number; refundable: number;
  terms: string; internal_notes: string; business: Business; share_token: string; share_enabled: boolean;
  issued_at: string | null; cancelled_at: string | null; created_at: string; updated_at: string;
};

// Worked out from the invoice and its payments, never set by hand. "Overdue" is
// past its due date with something still to pay.
export const INVOICE_STATUSES = [
  { value: "draft", label: "Draft", tone: "off" },
  { value: "issued", label: "Issued", tone: "info" },
  { value: "part", label: "Part paid", tone: "warn" },
  { value: "paid", label: "Paid", tone: "on" },
  { value: "overdue", label: "Overdue", tone: "bad" },
  { value: "credited", label: "Fully credited", tone: "off" },
  { value: "cancelled", label: "Cancelled", tone: "off" },
] as const;
export function invoiceStatus(inv: Pick<Invoice, "status" | "due_date" | "grand_total" | "credited" | "paid">) {
  const value = inv.status !== "issued" ? inv.status
    : inv.credited > 0 && inv.credited >= inv.grand_total ? "credited"
    : invoiceBalance(inv) <= 0 ? "paid"
    : inv.due_date < today() ? "overdue"
    : inv.paid > 0 ? "part" : "issued";
  return INVOICE_STATUSES.find((s) => s.value === value) ?? INVOICE_STATUSES[0];
}
// What is still to be paid, in rupees. Nothing on a draft or a cancelled invoice.
export const invoiceBalance = (inv: Pick<Invoice, "status" | "grand_total" | "credited" | "paid">) =>
  inv.status === "issued" ? (paise(inv.grand_total) - paise(inv.credited) - paise(inv.paid)) / 100 : 0;
export const invoiceLabel = (inv: Pick<Invoice, "id" | "number">) => inv.number ?? `Draft #${inv.id}`;

export function invoiceListHref(query: { q?: string; status?: string; page?: number }) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `/admin/invoices${params.size ? `?${params}` : ""}`;
}

// The parts of an invoice that its private link gives out.
export type PublicInvoice = Omit<
  Invoice,
  "id" | "held" | "refundable" | "internal_notes" | "customer_id" | "quotation_id" | "share_token" | "share_enabled" | "created_at" | "updated_at" | "issued_at" | "cancelled_at"
>;
export const COPIES = ["Original for Recipient", "Duplicate for Transporter", "Triplicate for Supplier"];

// What the printed invoice says around its table. Never the internal notes.
export function invoiceView(inv: PublicInvoice): DocumentView {
  const type = gstType(inv.gst_type);
  const balance = invoiceBalance(inv);
  return {
    title: type.title,
    label: inv.number ?? "Draft, no number yet",
    dates: [
      ["Invoice date", showDate(inv.invoice_date)], ["Due date", showDate(inv.due_date)],
      ["PO number", inv.po_number], ["PO date", inv.po_date ? showDate(inv.po_date) : ""],
    ],
    to: "Bill to",
    customer: [
      ["", inv.customer_name], ["", inv.company], ["", inv.billing_address], ["Phone", inv.phone], ["Email", inv.email],
      ["GSTIN", inv.customer_gstin], ["Place of supply", stateWithCode(inv.place_of_supply)],
    ],
    side: [["Site / delivery address", inv.site_address]],
    note: type.note, terms: inv.terms, business: inv.business, amounts: inv,
    compact: true,
    taxable: type.value === "regular",
    stamp: { draft: "DRAFT", issued: "", cancelled: "CANCELLED" }[inv.status],
    ...(inv.status === "issued" && {
      payment: { credited: inv.credited, paid: inv.paid, balance, upi: balance > 0 && inv.number ? upiLink(inv.business, balance, inv.number) : "" },
    }),
  };
}

// Opens WhatsApp with a message ready: a new invoice, or a reminder for an
// overdue one. With `phone` as "" WhatsApp asks whom to send it to.
export function invoiceWhatsapp(kind: "new" | "reminder", inv: Invoice, link: string, phone = inv.phone) {
  // *Stars* make bold text in WhatsApp, so the ones in typed text are left out.
  const plainText = (v: string) => v.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim();
  const word = inv.gst_type === "composition" ? "bill of supply" : "invoice";
  const fresh = kind === "new";
  const message = [
    `Hello *${plainText(inv.customer_name)}* 👋`,
    "",
    ...(fresh ? ["Thank you for your business! 🙏", `Your ${word} is ready:`] : [`A gentle reminder that payment for this ${word} is pending:`]),
    "",
    `🧾 *${word.charAt(0).toUpperCase() + word.slice(1)}:* ${inv.number}`,
    fresh ? `💰 *Total:* ${rupees(inv.grand_total)}` : `💰 *Balance due:* ${rupees(invoiceBalance(inv))}`,
    `📅 *${fresh ? "Pay by" : "Was due on"}:* ${showDate(inv.due_date)}`,
    "",
    `👇 *View or download your ${word}:*`,
    link,
    "",
    fresh ? "Any questions? Just reply to this message. 😊" : "If you have already paid, please ignore this message or send us the payment details. 😊",
    "",
    "Regards,",
    `*${plainText(inv.business.name)}*`,
    ...(inv.business.phone ? [`📞 ${plainText(inv.business.phone)}`] : []),
  ].join("\n");
  return `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(message)}`;
}

// --- Filling in the form ------------------------------------------------------------
type Source = Partial<Record<keyof InvoiceInput, unknown>> & { items: DocumentItem[] };
const asText = (v: unknown) => (v === null || v === undefined ? "" : String(v));

// A saved draft as text for the form's boxes. An unused amount is left empty.
export function invoiceInput(inv: Source): InvoiceInput {
  const fields = Object.fromEntries(INVOICE_FIELDS.map((k) => [k, asText(inv[k])])) as Record<InvoiceField, string>;
  for (const k of ["discount_value", "transport_amount", "fitting_amount"] as const) if (!Number(fields[k])) fields[k] = "";
  if (!fields.discount_type) fields.discount_type = "percent";
  return { ...fields, customer_id: idOrNull(inv.customer_id), quotation_id: idOrNull(inv.quotation_id), items: itemInputs(inv.items) };
}

// A new invoice, dated today: empty, or with what is copied from elsewhere.
export function newInvoice(settings: BillingSettings, from: Source): InvoiceInput {
  const input = invoiceInput(from);
  const date = today();
  return {
    ...input,
    invoice_date: date,
    due_date: addDays(date, settings.due_days),
    po_number: "", po_date: "", internal_notes: "", // these belong to one invoice
    terms: input.terms || settings.terms,
    transport_hsn: input.transport_hsn || settings.transport_hsn,
    fitting_hsn: input.fitting_hsn || settings.fitting_hsn,
  };
}

// --- Billing settings ---------------------------------------------------------------
export type BillingSettings = { gst_type: GstType; due_days: number; terms: string; transport_hsn: string; fitting_hsn: string };
export const BILLING_FIELDS = ["gst_type", "due_days", "terms", "transport_hsn", "fitting_hsn", "first_number"] as const;
export type BillingField = (typeof BILLING_FIELDS)[number];
export type BillingInput = Record<BillingField, string>;

// `first_number` is left empty when it was not changed.
export function checkBillingSettings(input: Partial<Record<BillingField, unknown>>, business: { gstin: string }) {
  const errors: Partial<Record<BillingField, string>> = {};
  const type = GST_TYPES.find((t) => t.value === input.gst_type)?.value;
  const days = oneLine(input.due_days);
  const terms = text(input.terms);
  const first = oneLine(input.first_number);
  const hsn = (k: "transport_hsn" | "fitting_hsn") => {
    const v = oneLine(input[k]).replace(/\s/g, "");
    if (v && !isHsn(v)) errors[k] = "HSN/SAC is 4 to 8 digits.";
    return v;
  };
  if (!type) errors.gst_type = "Choose your GST type.";
  else if (type !== "unregistered" && !business.gstin) errors.gst_type = "Add your GSTIN in Quotations → Settings first.";
  if (!/^\d{1,3}$/.test(days) || Number(days) > 365) errors.due_days = "Enter 0 to 365 days.";
  if (terms.length > 4000) errors.terms = "Use 4000 characters or fewer.";
  if (first && (!/^\d{1,6}$/.test(first) || Number(first) < 1)) errors.first_number = "Enter only the last part of the number, such as 46.";
  return {
    errors,
    first: first ? Number(first) : null,
    values: { gst_type: type ?? "regular", due_days: Number(days) || 0, terms, transport_hsn: hsn("transport_hsn"), fitting_hsn: hsn("fitting_hsn") },
  };
}

export const billingSetupMessage =
  "Billing needs a one-time database update: run supabase/010_invoices.sql, supabase/012_payments.sql and supabase/013_credit_notes.sql, in this order, in the Supabase SQL Editor.";
