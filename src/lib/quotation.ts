import {
  businessOf, checkDocument, documentTable, idOrNull, isDate, isEmail, isGstin, oneLine, rupees, showDate, STATES, taxTypeFor, text, today, waNumber,
  type Business, type DocumentErrors, type DocumentItem, type DocumentView, type ItemInput,
} from "./gst.ts";

// The rules shared with invoices: GST, dates, checks and the printed table.
export * from "./gst.ts";

// Quotations: the checks and calculations shared by the form in the browser
// (live totals) and the server, which always works everything out again.

export const QUOTATION_STATUSES = [
  { value: "draft", label: "Draft", tone: "off" },
  { value: "sent", label: "Sent", tone: "info" },
  { value: "expired", label: "Expired", tone: "warn" }, // sent, and past its valid-until date
  { value: "accepted", label: "Accepted", tone: "on" },
  { value: "rejected", label: "Rejected", tone: "bad" },
  { value: "superseded", label: "Superseded", tone: "off" },
] as const;

export type QuotationSettings = Business & { terms: string; validity_days: number; number_prefix: string };

export type QuotationItem = DocumentItem;

// What the printed quotation shows; also all that a customer's link returns.
export type PublicQuotation = {
  number: string; revision: number; status: string;
  customer_name: string; company: string; phone: string; email: string;
  billing_address: string; site_address: string; customer_state: string; customer_gstin: string;
  service: string; quote_date: string; valid_until: string;
  discount_type: string; discount_value: number;
  transport_amount: number; transport_gst: number | null; fitting_amount: number; fitting_gst: number | null;
  tax_type: string; subtotal: number; discount_amount: number; taxable_total: number;
  cgst: number; sgst: number; igst: number; round_off: number; grand_total: number;
  terms: string; business: Business;
  sent_at: string | null; accepted_at: string | null; rejected_at: string | null;
};
export type Quotation = PublicQuotation & {
  id: number; enquiry_id: number | null; customer_id?: number | null; internal_notes: string;
  share_token: string; share_enabled: boolean; created_at: string; updated_at: string;
};

export const quotationLabel = (q: { number: string; revision: number }) =>
  q.revision ? `${q.number} R${q.revision}` : q.number;

// The code in a private link: 12 characters, or 64 until
// supabase/009_short_links.sql has been run.
export const isShareToken = (token: string) => /^([a-z2-9]{12}|[0-9a-f]{64})$/.test(token);

export function quotationStatus(q: { status: string; valid_until: string }, on = today()) {
  const value = q.status === "sent" && q.valid_until < on ? "expired" : q.status;
  return QUOTATION_STATUSES.find((s) => s.value === value) ?? QUOTATION_STATUSES[0];
}

// --- Checking and saving the form ---------------------------------------------
export const CUSTOMER_FIELDS = [
  "customer_name", "company", "phone", "email", "billing_address", "site_address", "customer_state",
  "customer_gstin", "service",
] as const;
export const OTHER_FIELDS = [
  "quote_date", "valid_until", "discount_type", "discount_value", "transport_amount", "transport_gst",
  "fitting_amount", "fitting_gst", "terms", "internal_notes",
] as const;
export type QuotationField = (typeof CUSTOMER_FIELDS)[number] | (typeof OTHER_FIELDS)[number];
export type QuotationInput = Record<QuotationField, string> & { enquiry_id: number | null; customer_id?: number | null; items: ItemInput[] };
export type QuotationErrors = DocumentErrors;

export function checkQuotation(raw: Partial<QuotationInput> | null | undefined, business: Business) {
  const input = raw ?? {};
  const { fields: f, errors, totals, taxType, values } = checkDocument(input, [...CUSTOMER_FIELDS, ...OTHER_FIELDS], {
    phoneNeeded: true,
    taxType: (v) => taxTypeFor(business, v.customer_state),
  });
  if (f.service.length > 120) errors.service = "Use 120 characters or fewer.";
  if (!STATES.includes(f.customer_state)) errors.customer_state = "Choose the customer's state.";
  if (!isDate(f.quote_date)) errors.quote_date = "Choose a date.";
  if (!isDate(f.valid_until)) errors.valid_until = "Choose a date.";
  else if (!errors.quote_date && f.valid_until < f.quote_date) errors.valid_until = "This is before the quotation date.";
  return {
    errors,
    totals,
    taxType,
    // Ready for the save_quotation database function.
    values: { ...values, enquiry_id: idOrNull(input.enquiry_id), business: businessOf(business) },
  };
}

export const quotationTable: (q: PublicQuotation, items: QuotationItem[]) => ReturnType<typeof documentTable> = documentTable;

export const quotationView = (q: PublicQuotation): DocumentView => ({
  title: "QUOTATION",
  label: quotationLabel(q),
  dates: [["Date", showDate(q.quote_date)], ["Valid until", showDate(q.valid_until)]],
  to: "Quotation for",
  customer: [
    ["", q.customer_name], ["", q.company], ["", q.billing_address], ["State", q.customer_state], ["Phone", q.phone],
    ["Email", q.email], ["GSTIN", q.customer_gstin],
  ],
  side: [["Site address", q.site_address], ["Service", q.service]],
  note: "", terms: q.terms, business: q.business, amounts: q,
});

// Opens WhatsApp with the message ready. With `phone` as "" WhatsApp asks whom to
// send it to.
export function whatsappHref(q: PublicQuotation, items: QuotationItem[], link: string, phone = q.phone) {
  // *Stars* make bold text in WhatsApp, so the ones in typed text are left out.
  const text = (v: string) => v.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim();
  const message = [
    `Hello *${text(q.customer_name)}* 👋`,
    "",
    "Thank you for your enquiry! 🙏",
    "Your quotation is ready:",
    "",
    `📄 *Quotation:* ${quotationLabel(q)}`,
    `🧯 *For:* ${text(q.service || items[0]?.name || "Your requirement")}`,
    `💰 *Total:* ${rupees(q.grand_total)}`,
    "",
    "👇 *View or download your quotation:*",
    link,
    "",
    "Any questions? Just reply to this message. 😊",
    "",
    "Regards,",
    `*${text(q.business.name)}*`,
    ...(q.business.phone ? [`📞 ${text(q.business.phone)}`] : []),
  ].join("\n");
  return `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(message)}`;
}

// --- Settings -------------------------------------------------------------------
export const SETTINGS_LIMITS = {
  name: 160, address: 500, phone: 40, email: 200, state: 60, gstin: 15, account_name: 160, bank_name: 160,
  account_number: 40, ifsc: 11, upi_id: 100, terms: 4000, validity_days: 3, number_prefix: 10,
} as const;
export type SettingsField = keyof typeof SETTINGS_LIMITS;
export type SettingsInput = Record<SettingsField, string>;
export const SETTINGS_FIELDS = Object.keys(SETTINGS_LIMITS) as SettingsField[];

export function checkSettings(input: Partial<Record<SettingsField, unknown>>) {
  const v = Object.fromEntries(
    SETTINGS_FIELDS.map((k) => [k, ["address", "terms"].includes(k) ? text(input[k]) : oneLine(input[k])]),
  ) as SettingsInput;
  for (const k of ["gstin", "ifsc", "number_prefix"] as const) v[k] = v[k].replace(/\s/g, "").toUpperCase();
  const errors: Partial<Record<SettingsField, string>> = {};
  for (const k of SETTINGS_FIELDS)
    if (v[k].length > SETTINGS_LIMITS[k]) errors[k] = `Use ${SETTINGS_LIMITS[k]} characters or fewer.`;
  if (!v.name) errors.name = "Enter the business name.";
  if (!STATES.includes(v.state)) errors.state = "Choose your state.";
  if (v.gstin && !isGstin(v.gstin)) errors.gstin = "This GSTIN is not correct. Please check it.";
  if (v.email && !isEmail(v.email)) errors.email = "Enter a valid email address.";
  if (v.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.ifsc)) errors.ifsc = "An IFSC has 11 characters, such as ABCD0123456.";
  if (v.account_number && !/^[0-9A-Za-z -]+$/.test(v.account_number)) errors.account_number = "Use digits only.";
  if (v.upi_id && !/^[\w.-]+@[\w.-]+$/.test(v.upi_id)) errors.upi_id = "A UPI ID looks like name@bank.";
  if (!/^\d{1,3}$/.test(v.validity_days) || Number(v.validity_days) > 365) errors.validity_days = "Enter 0 to 365 days.";
  if (!/^[A-Z0-9]{1,10}$/.test(v.number_prefix)) errors.number_prefix = "Use 1 to 10 letters or digits.";
  return { errors, values: v };
}

// The real type of an uploaded picture, read from its first bytes.
export const MAX_IMAGE_BYTES = 300 * 1024;
export function imageType(bytes: Uint8Array) {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  return starts(0xff, 0xd8, 0xff) ? "image/jpeg" : null;
}

// --- List page ------------------------------------------------------------------
export function quotationListHref(query: { q?: string; status?: string; page?: number }) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `/admin/quotations${params.size ? `?${params}` : ""}`;
}

export const quotationsSetupMessage =
  "Quotations need a one-time database update: run supabase/006_products.sql and then supabase/007_quotations.sql in the Supabase SQL Editor.";
