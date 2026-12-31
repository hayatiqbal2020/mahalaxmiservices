import { amountInWords, isDate, oneLine, rupees, showDate, text, today, waNumber, type Business } from "./gst.ts";
import { formatRupees, fromPaise, toPaise } from "./money.ts";

// Payments, advances and their receipts: the checks shared by the form in the
// browser and the server, and what a receipt says.

export const METHODS = [
  { value: "cash", label: "Cash", reference: "Reference (optional)" },
  { value: "upi", label: "UPI", reference: "UPI reference number (optional)" },
  { value: "bank", label: "Bank transfer", reference: "Bank reference / UTR (optional)" },
  { value: "cheque", label: "Cheque", reference: "Cheque number" },
  { value: "card", label: "Card", reference: "Card slip number (optional)" },
] as const;
export type Method = (typeof METHODS)[number]["value"];
export const methodOf = (value: string) => METHODS.find((m) => m.value === value) ?? METHODS[0];

export const PAYMENT_STATES = [
  { value: "received", label: "Received", tone: "on" },
  { value: "pending", label: "Cheque pending", tone: "warn" },
  { value: "bounced", label: "Cheque bounced", tone: "bad" },
  { value: "reversed", label: "Reversed", tone: "off" },
] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number]["value"];
export const paymentState = (value: string) => PAYMENT_STATES.find((s) => s.value === value) ?? PAYMENT_STATES[0];

// --- The form -------------------------------------------------------------------
export const PAYMENT_FIELDS = ["amount", "payment_date", "method", "reference", "note"] as const;
export type PaymentField = (typeof PAYMENT_FIELDS)[number];
export type PaymentInput = Record<PaymentField, string>;
export type PaymentErrors = Partial<Record<PaymentField, string>>;

export const tooMuch = (open: number) => `This is more than the ${formatRupees(open)} that can still be paid.`;

// `open` is what can still be paid, in paise. The server leaves it out: there
// the database checks it, while nobody else can save a payment.
export function checkPayment(raw: Partial<Record<PaymentField, unknown>> | null | undefined, open?: number) {
  const input = raw ?? {};
  const errors: PaymentErrors = {};
  const amount = toPaise(oneLine(input.amount));
  const date = oneLine(input.payment_date);
  const method = METHODS.find((m) => m.value === input.method)?.value;
  const reference = oneLine(input.reference);
  const note = text(input.note);
  if (!amount) errors.amount = "Enter an amount above 0.";
  else if (open !== undefined && amount > open) errors.amount = tooMuch(open);
  if (!isDate(date)) errors.payment_date = "Choose a date.";
  else if (date > today()) errors.payment_date = "The payment date cannot be in the future.";
  if (!method) errors.method = "Choose how it was paid.";
  if (method === "cheque" && !reference) errors.reference = "Enter the cheque number.";
  else if (reference.length > 60) errors.reference = "Use 60 characters or fewer.";
  if (note.length > 1000) errors.note = "Use 1000 characters or fewer.";
  return { errors, values: { amount: fromPaise(amount ?? 0), payment_date: date, method: method ?? "", reference, note } };
}

// --- Saved payments ---------------------------------------------------------------
export type Payment = {
  id: number; number: string; customer_id: number; invoice_id: number | null; quotation_id: number | null;
  invoice_number: string; quotation_number: string; amount: number; applied: number; payment_date: string; method: Method;
  reference: string; note: string; cheque_status: "pending" | "cleared" | "bounced" | null; cleared_on: string | null; state: PaymentState;
  customer_name: string; company: string; phone: string; billing_address: string; customer_gstin: string;
  business: Business; share_token: string; share_enabled: boolean; created_at: string;
};
export type PublicPayment = Omit<
  Payment, "id" | "customer_id" | "invoice_id" | "quotation_id" | "applied" | "note" | "share_token" | "share_enabled" | "created_at"
>;

// Money received or on its way: not reversed and not bounced.
export const isLive = (p: Pick<Payment, "state">) => p.state === "received" || p.state === "pending";
export const paidFor = (p: Pick<Payment, "quotation_number" | "invoice_number">) =>
  p.quotation_number ? `Advance for quotation ${p.quotation_number}` : `Invoice ${p.invoice_number}`;

export function paymentListHref(query: { q?: string; method?: string; status?: string; page?: number }) {
  const params = new URLSearchParams();
  for (const k of ["q", "method", "status"] as const) if (query[k]) params.set(k, query[k]);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `/admin/payments${params.size ? `?${params}` : ""}`;
}

export type ReceiptView = {
  title: string; label: string; date: string; stamp: string; note: string; amount: string; words: string; amountLabel: string;
  customer: [string, string][]; rows: [string, string][]; business: Business;
};
// What a receipt says, on screen and in the PDF. Never the internal note.
export function receiptView(p: PublicPayment): ReceiptView {
  const cheque = p.method === "cheque";
  return {
    title: "PAYMENT RECEIPT",
    label: p.number,
    date: showDate(p.payment_date),
    stamp: { received: "", pending: "", bounced: "CHEQUE BOUNCED", reversed: "REVERSED" }[p.state],
    amountLabel: p.quotation_number ? "Advance received" : "Amount received",
    amount: rupees(p.amount),
    words: amountInWords(p.amount),
    customer: ([
      ["", p.customer_name], ["", p.company], ["", p.billing_address], ["Phone", p.phone], ["GSTIN", p.customer_gstin],
    ] as [string, string][]).filter(([, v]) => v),
    rows: ([
      ["Payment for", paidFor(p)],
      ["Used for invoice", p.quotation_number && p.invoice_number],
      ["Paid by", methodOf(p.method).label],
      [cheque ? "Cheque number" : "Reference", p.reference],
      ["Cheque cleared on", p.cleared_on ? showDate(p.cleared_on) : ""],
    ] as [string, string][]).filter(([, v]) => v),
    note: {
      received: "", pending: "This receipt is valid only after the cheque is cleared.",
      bounced: "This receipt is not valid: the cheque bounced.", reversed: "This receipt is not valid: the payment was reversed.",
    }[p.state],
    business: p.business,
  };
}

// Opens WhatsApp with a "payment received" message ready. `balance` is what is
// left on the invoice in rupees, or null for an advance. With `phone` as ""
// WhatsApp asks whom to send it to.
export function paymentWhatsapp(p: Payment, balance: number | null, link: string, phone = p.phone) {
  // *Stars* make bold text in WhatsApp, so the ones in typed text are left out.
  const plainText = (v: string) => v.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim();
  const waiting = p.state === "pending";
  const message = [
    `Hello *${plainText(p.customer_name)}* 👋`,
    "",
    waiting ? "Thank you! We have received your cheque. 🙏" : "Thank you! We have received your payment. 🙏",
    "",
    `🧾 *Receipt:* ${p.number}`,
    `💰 *Amount:* ${rupees(p.amount)}`,
    `💳 *Paid by:* ${methodOf(p.method).label}${p.reference ? ` (${plainText(p.reference)})` : ""}`,
    `📄 *For:* ${paidFor(p)}`,
    ...(waiting ? ["⏳ It will be counted when the cheque is cleared."]
      : balance === null ? [] : [balance > 0 ? `⏳ *Balance left:* ${rupees(balance)}` : "✅ *Invoice fully paid*"]),
    "",
    "👇 *View or download your receipt:*",
    link,
    "",
    "Regards,",
    `*${plainText(p.business.name)}*`,
    ...(p.business.phone ? [`📞 ${plainText(p.business.phone)}`] : []),
  ].join("\n");
  return `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(message)}`;
}
