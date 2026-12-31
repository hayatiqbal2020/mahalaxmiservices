import {
  idOrNull, isDate, mulDiv, oneLine, paise, rupees, showDate, stateWithCode, taxOn, today, waNumber, type Business, type DocumentAmounts, type DocumentView, type PrintedItem,
} from "./gst.ts";
import type { GstType, Invoice, InvoiceItem } from "./invoice.ts";
import { formatRupees, fromPaise, toPaise } from "./money.ts";

// Credit notes: what can be credited on an invoice and how much, the same in
// the browser and on the server.

export const CREDIT_KINDS = [
  { value: "return", label: "Returned items" },
  { value: "price", label: "Price correction" },
] as const;
export type CreditKind = (typeof CREDIT_KINDS)[number]["value"];
export const kindOf = (value: string) => CREDIT_KINDS.find((k) => k.value === value) ?? CREDIT_KINDS[0];

type Source = "item" | "transport" | "fitting";
export type CreditItem = PrintedItem & { source: Source; invoice_item_id: number | null };

// One line of the invoice with what is left to credit. Money is in paise and
// quantities in hundredths; amounts are before GST.
export type CreditLine = {
  key: string; source: Source; id: number | null; name: string; unit: string; gst: number | null;
  sold: number | null; // the invoiced quantity; none for transport and fitting
  quantity: number; taxable: number; tax: number; // left to credit
  allTaxable: number; allTax: number; // as invoiced
};

// `done` are the lines of this invoice's earlier credit notes.
export function creditLines(inv: Invoice, items: (InvoiceItem & { id: number })[], done: CreditItem[]): CreditLine[] {
  const line = (key: string, source: Source, id: number | null, name: string, unit: string, gst: number | null, sold: number | null, taxable: number, tax: number): CreditLine => {
    const before = done.filter((d) => d.source === source && d.invoice_item_id === id);
    const sum = (of: (d: CreditItem) => number) => before.reduce((all, d) => all + paise(of(d)), 0);
    return {
      key, source, id, name, unit, gst, sold: sold === null ? null : paise(sold), quantity: paise(sold ?? 0) - sum((d) => d.quantity ?? 0),
      taxable: paise(taxable) - sum((d) => d.taxable_amount), tax: paise(tax) - sum((d) => d.tax_amount), allTaxable: paise(taxable), allTax: paise(tax),
    };
  };
  return [
    ...items.map((i) => line(`item${i.id}`, "item", i.id, [i.name, i.size].filter(Boolean).join(" "), i.unit, i.gst_percent, i.quantity, i.taxable_amount, i.tax_amount)),
    ...(inv.transport_amount > 0 ? [line("transport", "transport", null, "Transport", "", inv.transport_gst, null, inv.transport_amount, inv.transport_tax)] : []),
    ...(inv.fitting_amount > 0 ? [line("fitting", "fitting", null, "Fitting / installation", "", inv.fitting_gst, null, inv.fitting_amount, inv.fitting_tax)] : []),
  ];
}

// Returned items are entered as a quantity, everything else as an amount before GST.
export const byQuantity = (line: CreditLine, kind: string) => kind === "return" && line.sold !== null;

export type CreditInput = { kind: string; credit_date: string; reason: string; lines: Record<string, string> };
export type CreditErrors = Record<string, string>; // "reason", "lines", or the key of a line

export function checkCredit(raw: Partial<CreditInput> | null | undefined, inv: Invoice, lines: CreditLine[]) {
  const input = raw ?? {};
  const errors: CreditErrors = {};
  const kind = CREDIT_KINDS.find((k) => k.value === input.kind)?.value;
  const date = oneLine(input.credit_date);
  const reason = oneLine(input.reason);
  if (!kind) errors.kind = "Choose the type.";
  if (!isDate(date)) errors.credit_date = "Choose a date.";
  else if (date > today()) errors.credit_date = "The date cannot be in the future.";
  else if (date < inv.invoice_date) errors.credit_date = `This is before the invoice date, ${showDate(inv.invoice_date)}.`;
  if (reason.length < 3) errors.reason = "Write a short reason.";
  else if (reason.length > 300) errors.reason = "Use 300 characters or fewer.";

  let allDone = true; // nothing is left to credit after this
  const rows = lines.flatMap((l) => {
    const typed = oneLine(input.lines?.[l.key]);
    const value = typed ? toPaise(typed) : 0;
    const counted = byQuantity(l, kind ?? "price");
    const most = counted ? l.quantity : l.taxable;
    if (value === null) errors[l.key] = counted ? "Enter a quantity." : "Enter an amount.";
    else if (value > most) errors[l.key] = most <= 0 ? "Nothing is left to credit here." : `At most ${counted ? `${most / 100} ${l.unit}` : formatRupees(most)}.`;
    if (!value || value > most) {
      if (l.taxable > 0) allDone = false;
      return [];
    }
    // Returning the last ones credits all that is left, so nothing is lost by rounding.
    const taxable = counted ? mulDiv(l.taxable, value, l.quantity) : value;
    // The GST up to and including this credit, less what was credited before.
    const upTo = l.allTaxable - l.taxable + taxable;
    const before = l.allTax - l.tax;
    const tax = taxable === l.taxable ? l.tax : Math.max(0, Math.min(l.tax, taxOn(upTo, l.gst, inv.tax_type) - before));
    if (taxable < l.taxable) allDone = false;
    return [{ line: l, quantity: counted ? value : null, taxable, tax }];
  });

  const left = paise(inv.grand_total) - paise(inv.credited);
  const taxable = rows.reduce((all, r) => all + r.taxable, 0);
  const tax = rows.reduce((all, r) => all + r.tax, 0);
  const exact = taxable + tax;
  // The invoice was rounded to whole rupees. The rounding goes back with the last credit.
  const roundOff = exact > 0 ? (allDone ? left - exact : Math.min(0, left - exact)) : 0;
  const total = exact + roundOff;
  if (total <= 0 && !Object.keys(errors).some((k) => lines.some((l) => l.key === k))) errors.lines = "Enter what to credit in at least one line.";

  const signed = (p: number) => (p < 0 ? "-" : "") + fromPaise(Math.abs(p));
  return {
    errors,
    totals: { taxable, tax, roundOff, total },
    // Ready for the create_credit_note database function.
    values: {
      invoice_id: idOrNull(inv.id), kind: kind ?? "", credit_date: date, reason, before: signed(paise(inv.credited)),
      taxable_total: fromPaise(taxable),
      cgst: fromPaise(inv.tax_type === "cgst_sgst" ? tax / 2 : 0), sgst: fromPaise(inv.tax_type === "cgst_sgst" ? tax / 2 : 0),
      igst: fromPaise(inv.tax_type === "igst" ? tax : 0),
      round_off: signed(roundOff), grand_total: signed(total),
      items: rows.map((r) => ({
        source: r.line.source, invoice_item_id: r.line.id, quantity: r.quantity === null ? null : fromPaise(r.quantity),
        taxable_amount: fromPaise(r.taxable), tax_amount: fromPaise(r.tax),
      })),
    },
  };
}

// --- Saved credit notes -------------------------------------------------------------
export type CreditNote = Pick<DocumentAmounts, "tax_type" | "taxable_total" | "cgst" | "sgst" | "igst" | "round_off" | "grand_total"> & {
  id: number; number: string; invoice_id: number; customer_id: number; invoice_number: string; invoice_date: string;
  kind: CreditKind; reason: string; credit_date: string; gst_type: GstType;
  customer_name: string; company: string; phone: string; email: string; billing_address: string; customer_gstin: string;
  place_of_supply: string; business: Business; share_token: string; share_enabled: boolean; created_at: string;
};
export type PublicCreditNote = Omit<CreditNote, "id" | "invoice_id" | "customer_id" | "share_token" | "share_enabled" | "created_at">;

export function creditListHref(query: { q?: string; page?: number }) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `/admin/credit-notes${params.size ? `?${params}` : ""}`;
}

export function creditView(note: PublicCreditNote): DocumentView {
  return {
    title: "CREDIT NOTE",
    label: note.number,
    dates: [["Date", showDate(note.credit_date)], ["Against invoice", note.invoice_number], ["Invoice date", showDate(note.invoice_date)]],
    to: "Credit to",
    customer: [
      ["", note.customer_name], ["", note.company], ["", note.billing_address], ["Phone", note.phone], ["Email", note.email],
      ["GSTIN", note.customer_gstin], ["Place of supply", stateWithCode(note.place_of_supply)],
    ],
    side: [["Reason", `${kindOf(note.kind).label}: ${note.reason}`]],
    note: "", terms: "", business: note.business,
    amounts: {
      ...note, discount_type: "fixed", discount_value: 0, discount_amount: 0, subtotal: note.taxable_total,
      transport_amount: 0, transport_gst: null, fitting_amount: 0, fitting_gst: null,
    },
    compact: true, taxable: note.gst_type === "regular", noBank: true, totalLabel: "Total credit",
  };
}

// Opens WhatsApp with a message ready. `balance` is what is left on the invoice.
export function creditWhatsapp(note: CreditNote, balance: number, link: string, phone = note.phone) {
  // *Stars* make bold text in WhatsApp, so the ones in typed text are left out.
  const plainText = (v: string) => v.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim();
  const message = [
    `Hello *${plainText(note.customer_name)}* 👋`,
    "",
    "We have made a credit note for you:",
    "",
    `🧾 *Credit note:* ${note.number}`,
    `📄 *For invoice:* ${note.invoice_number}`,
    `💰 *Amount credited:* ${rupees(note.grand_total)}`,
    ...(balance > 0 ? [`⏳ *Balance left:* ${rupees(balance)}`] : []),
    "",
    "👇 *View or download your credit note:*",
    link,
    "",
    "Regards,",
    `*${plainText(note.business.name)}*`,
    ...(note.business.phone ? [`📞 ${plainText(note.business.phone)}`] : []),
  ].join("\n");
  return `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(message)}`;
}
