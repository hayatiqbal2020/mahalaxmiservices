import { formatRupees, fromPaise, toPaise } from "./money.ts";
import { PRODUCT_UNITS } from "./product.ts";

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

// GST state codes: the first two digits of a GSTIN.
const STATE_CODES: Record<string, string> = {
  "35": "Andaman and Nicobar Islands", "37": "Andhra Pradesh", "12": "Arunachal Pradesh", "18": "Assam",
  "10": "Bihar", "04": "Chandigarh", "22": "Chhattisgarh", "26": "Dadra and Nagar Haveli and Daman and Diu",
  "07": "Delhi", "30": "Goa", "24": "Gujarat", "06": "Haryana", "02": "Himachal Pradesh",
  "01": "Jammu and Kashmir", "20": "Jharkhand", "29": "Karnataka", "32": "Kerala", "38": "Ladakh",
  "31": "Lakshadweep", "23": "Madhya Pradesh", "27": "Maharashtra", "14": "Manipur", "17": "Meghalaya",
  "15": "Mizoram", "13": "Nagaland", "21": "Odisha", "34": "Puducherry", "03": "Punjab", "08": "Rajasthan",
  "11": "Sikkim", "33": "Tamil Nadu", "36": "Telangana", "16": "Tripura", "09": "Uttar Pradesh",
  "05": "Uttarakhand", "19": "West Bengal",
};
export const STATES = Object.values(STATE_CODES).sort();
export const stateOfGstin = (gstin: string) => STATE_CODES[gstin.trim().slice(0, 2)];

export type Business = {
  name: string; address: string; phone: string; email: string; state: string; gstin: string;
  account_name: string; bank_name: string; account_number: string; ifsc: string; upi_id: string;
  logo_id: string | null; signature_id: string | null;
};
export const BUSINESS_KEYS = [
  "name", "address", "phone", "email", "state", "gstin", "account_name", "bank_name", "account_number", "ifsc",
  "upi_id", "logo_id", "signature_id",
] as const;
export type QuotationSettings = Business & { terms: string; validity_days: number; number_prefix: string };

// The part of a settings row that is copied onto a quotation.
export const businessOf = (s: Business) =>
  Object.fromEntries(BUSINESS_KEYS.map((k) => [k, s[k] ?? null])) as unknown as Business;

export type QuotationItem = {
  product_id?: number | null;
  name: string; size: string; description: string; unit: string; hsn_sac: string;
  quantity: number; rate: number; gst_percent: number | null;
  taxable_amount: number; tax_amount: number; line_total: number; sort_order: number;
};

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
  id: number; enquiry_id: number | null; internal_notes: string;
  share_token: string; share_enabled: boolean; created_at: string; updated_at: string;
};
export type Images = Record<string, { type: string; data: string }>;

// --- Dates (always India time) ---------------------------------------------
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // 2026-12-31
export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function isDate(v: string) {
  if (!/^20\d\d-\d\d-\d\d$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
export const showDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" });

export const quotationLabel = (q: { number: string; revision: number }) =>
  q.revision ? `${q.number} R${q.revision}` : q.number;

export function quotationStatus(q: { status: string; valid_until: string }, on = today()) {
  const value = q.status === "sent" && q.valid_until < on ? "expired" : q.status;
  return QUOTATION_STATUSES.find((s) => s.value === value) ?? QUOTATION_STATUSES[0];
}

// --- Phone and GSTIN --------------------------------------------------------
// "093041 26825" or "9304126825" -> "919304126825". Empty when not a phone number.
export function waNumber(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) return `91${digits}`;
  return digits.length > 10 && digits.length <= 15 ? digits : "";
}

// 15 characters, with a check character at the end that catches typing mistakes.
export function isGstin(v: string) {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v) || !stateOfGstin(v)) return false;
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const n = chars.indexOf(v[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(n / 36) + (n % 36);
  }
  return chars[(36 - (sum % 36)) % 36] === v[14];
}

// --- Calculation ------------------------------------------------------------
// Everything is a whole number: money in paise, quantities and percentages in
// hundredths. BigInt keeps the products exact; halves round up.
function mulDiv(a: number, b: number, c: number) {
  const top = BigInt(a) * BigInt(b);
  const by = BigInt(c);
  return Number((top + by / BigInt(2)) / by);
}

export type CalcInput = {
  lines: { quantity: number; rate: number; gst: number | null }[];
  discountType: string;
  discountValue: number; // paise, or hundredths of a percent
  transport: { amount: number; gst: number | null };
  fitting: { amount: number; gst: number | null };
  taxType: "none" | "cgst_sgst" | "igst";
};

export function taxTypeFor(business: { gstin: string; state: string }, customerState: string): CalcInput["taxType"] {
  if (!business.gstin) return "none";
  return business.state === customerState ? "cgst_sgst" : "igst";
}

export function calculate(input: CalcInput) {
  const { taxType } = input;
  // CGST and SGST are each worked out on half the rate, so they are always equal.
  const tax = (amount: number, gst: number | null) => {
    if (taxType === "none" || !gst) return 0;
    return taxType === "igst" ? mulDiv(amount, gst, 10000) : 2 * mulDiv(amount, gst, 20000);
  };
  const gross = input.lines.map((l) => mulDiv(l.quantity, l.rate, 100));
  const subtotal = gross.reduce((a, b) => a + b, 0);
  const discount =
    input.discountType === "percent" ? mulDiv(subtotal, input.discountValue, 10000) : input.discountValue;

  // Each line's share of the discount. Working from the running total makes
  // the shares add up to the discount exactly.
  let running = 0;
  let given = 0;
  const lines = input.lines.map((l, i) => {
    running += gross[i];
    const upTo = subtotal ? mulDiv(discount, running, subtotal) : 0;
    const taxable = gross[i] - (upTo - given);
    given = upTo;
    const lineTax = tax(taxable, l.gst);
    return { gross: gross[i], taxable, tax: lineTax, total: taxable + lineTax };
  });

  const { transport, fitting } = input;
  const taxable = subtotal - discount + transport.amount + fitting.amount;
  const totalTax =
    lines.reduce((sum, l) => sum + l.tax, 0) + tax(transport.amount, transport.gst) + tax(fitting.amount, fitting.gst);
  const exact = taxable + totalTax;
  const grand = Math.floor((exact + 50) / 100) * 100;
  return {
    lines, subtotal, discount, taxable,
    cgst: taxType === "cgst_sgst" ? totalTax / 2 : 0,
    sgst: taxType === "cgst_sgst" ? totalTax / 2 : 0,
    igst: taxType === "igst" ? totalTax : 0,
    roundOff: grand - exact,
    grand,
  };
}

// --- Checking and saving the form ---------------------------------------------
export type ItemInput = {
  product_id: number | null;
  name: string; size: string; description: string; unit: string; hsn_sac: string;
  quantity: string; rate: string; gst_percent: string;
};
export const CUSTOMER_FIELDS = [
  "customer_name", "company", "phone", "email", "billing_address", "site_address", "customer_state",
  "customer_gstin", "service",
] as const;
export const OTHER_FIELDS = [
  "quote_date", "valid_until", "discount_type", "discount_value", "transport_amount", "transport_gst",
  "fitting_amount", "fitting_gst", "terms", "internal_notes",
] as const;
export type QuotationField = (typeof CUSTOMER_FIELDS)[number] | (typeof OTHER_FIELDS)[number];
export type QuotationInput = Record<QuotationField, string> & { enquiry_id: number | null; items: ItemInput[] };
export type QuotationErrors = Record<string, string>; // "phone", "items", "items.0.rate"

const LIMITS: Partial<Record<QuotationField, number>> = {
  customer_name: 120, company: 160, phone: 20, email: 200, billing_address: 500, site_address: 500, service: 120,
  terms: 4000, internal_notes: 4000,
};
const MAX_ITEMS = 200;
const MAX_PAISE = 99_99_99_999_00; // just under 100 crore rupees
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");
const oneLine = (v: unknown) => text(v).replace(/\s+/g, " ");
const percent = (v: string) => toPaise(v.replace("%", "")); // "18" -> 1800

export function checkQuotation(raw: Partial<QuotationInput> | null | undefined, business: Business) {
  const input = raw ?? {};
  const errors: QuotationErrors = {};
  const f = Object.fromEntries(
    [...CUSTOMER_FIELDS, ...OTHER_FIELDS].map((k) => [
      k, ["billing_address", "site_address", "terms", "internal_notes"].includes(k) ? text(input[k]) : oneLine(input[k]),
    ]),
  ) as Record<QuotationField, string>;
  f.customer_gstin = f.customer_gstin.replace(/\s/g, "").toUpperCase();

  for (const [k, max] of Object.entries(LIMITS))
    if (f[k as QuotationField].length > max) errors[k] = `Use ${max} characters or fewer.`;
  if (!f.customer_name) errors.customer_name = "Enter the customer's name.";
  if (!waNumber(f.phone)) errors.phone = "Enter a phone number with at least 10 digits.";
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) errors.email = "Enter a valid email address.";
  if (!STATES.includes(f.customer_state)) errors.customer_state = "Choose the customer's state.";
  if (f.customer_gstin && !isGstin(f.customer_gstin)) errors.customer_gstin = "This GSTIN is not correct. Please check it.";
  if (!isDate(f.quote_date)) errors.quote_date = "Choose a date.";
  if (!isDate(f.valid_until)) errors.valid_until = "Choose a date.";
  else if (!errors.quote_date && f.valid_until < f.quote_date) errors.valid_until = "This is before the quotation date.";

  const money = (key: string, v: string) => {
    const paise = v ? toPaise(v) : 0;
    if (paise === null || paise > MAX_PAISE) errors[key] = "Enter an amount of 0 or more.";
    return paise ?? 0;
  };
  const gst = (key: string, v: string) => {
    if (!v) return null;
    const p = percent(v);
    if (p === null || p > 10000) errors[key] = "Enter 0 to 100.";
    return p;
  };

  const rows = Array.isArray(input.items) ? input.items.slice(0, MAX_ITEMS + 1) : [];
  if (!rows.length) errors.items = "Add at least one item.";
  if (rows.length > MAX_ITEMS) errors.items = `Use ${MAX_ITEMS} items or fewer.`;
  const items = rows.map((row, i) => {
    const at = (k: string) => `items.${i}.${k}`;
    const item = {
      product_id: Number.isSafeInteger(row?.product_id) && Number(row.product_id) > 0 ? Number(row.product_id) : null,
      name: oneLine(row?.name), size: oneLine(row?.size), description: text(row?.description),
      unit: oneLine(row?.unit), hsn_sac: oneLine(row?.hsn_sac).replace(/\s/g, ""),
    };
    if (!item.name) errors[at("name")] = "Enter a name.";
    else if (item.name.length > 160) errors[at("name")] = "Use 160 characters or fewer.";
    if (item.size.length > 40) errors[at("size")] = "Use 40 characters or fewer.";
    if (item.description.length > 1000) errors[at("description")] = "Use 1000 characters or fewer.";
    if (!PRODUCT_UNITS.includes(item.unit)) errors[at("unit")] = "Choose a unit.";
    if (item.hsn_sac && !/^\d{4,8}$/.test(item.hsn_sac)) errors[at("hsn_sac")] = "HSN/SAC is 4 to 8 digits.";
    const quantity = toPaise(oneLine(row?.quantity)); // hundredths
    if (!quantity || quantity > 9999999) errors[at("quantity")] = "Enter a quantity above 0.";
    const rate = toPaise(oneLine(row?.rate));
    if (rate === null || rate > 9999999999) errors[at("rate")] = "Enter a rate of 0 or more.";
    return { ...item, quantity: quantity ?? 0, rate: rate ?? 0, gst: gst(at("gst_percent"), oneLine(row?.gst_percent)) };
  });

  const discountType = f.discount_type === "fixed" ? "fixed" : "percent";
  let discountValue = money("discount_value", f.discount_value);
  if (discountType === "percent" && discountValue > 10000) errors.discount_value = "Enter 0 to 100.";
  const transport = { amount: money("transport_amount", f.transport_amount), gst: gst("transport_gst", f.transport_gst) };
  const fitting = { amount: money("fitting_amount", f.fitting_amount), gst: gst("fitting_gst", f.fitting_gst) };

  // Amounts that are wrong count as 0, so the live total still works.
  const taxType = taxTypeFor(business, f.customer_state);
  const lines = items.map((l) => ({ quantity: l.quantity, rate: l.rate, gst: l.gst }));
  const run = () => calculate({ lines, discountType, discountValue, transport, fitting, taxType });
  if (errors.discount_value) discountValue = 0;
  let totals = run();
  if (discountType === "fixed" && discountValue > totals.subtotal) {
    errors.discount_value = "The discount is more than the items total.";
    discountValue = 0;
    totals = run();
  }
  if (totals.grand > MAX_PAISE) errors.items ??= "The total is too large.";

  return {
    errors,
    totals,
    taxType,
    // Ready for the save_quotation database function.
    values: {
      ...f,
      enquiry_id: Number.isSafeInteger(input.enquiry_id) && Number(input.enquiry_id) > 0 ? input.enquiry_id : null,
      discount_type: discountType,
      discount_value: fromPaise(discountValue),
      transport_amount: fromPaise(transport.amount),
      transport_gst: transport.gst === null ? null : fromPaise(transport.gst),
      fitting_amount: fromPaise(fitting.amount),
      fitting_gst: fitting.gst === null ? null : fromPaise(fitting.gst),
      tax_type: taxType,
      subtotal: fromPaise(totals.subtotal),
      discount_amount: fromPaise(totals.discount),
      taxable_total: fromPaise(totals.taxable),
      cgst: fromPaise(totals.cgst),
      sgst: fromPaise(totals.sgst),
      igst: fromPaise(totals.igst),
      round_off: (totals.roundOff < 0 ? "-" : "") + fromPaise(Math.abs(totals.roundOff)),
      grand_total: fromPaise(totals.grand),
      business: businessOf(business),
      items: items.map(({ gst: itemGst, quantity, rate, ...item }, i) => ({
        ...item,
        quantity: fromPaise(quantity),
        rate: fromPaise(rate),
        gst_percent: itemGst === null ? null : fromPaise(itemGst),
        taxable_amount: fromPaise(totals.lines[i].taxable),
        tax_amount: fromPaise(totals.lines[i].tax),
        line_total: fromPaise(totals.lines[i].total),
      })),
    },
  };
}

// --- Showing a saved quotation ------------------------------------------------
// A database amount (which may be negative, like the round-off) in paise.
export const paise = (v: number) => Math.round(v * 100);
export const rupees = (v: number) => formatRupees(paise(v));
export const plain = (v: number) => String(Number(v)); // 2.50 -> "2.5"

// True when GST applies but a line or charge has no GST %.
export const gstMissing = (q: PublicQuotation, items: QuotationItem[]) =>
  q.tax_type !== "none" &&
  (items.some((i) => i.gst_percent === null) ||
    (q.transport_amount > 0 && q.transport_gst === null) ||
    (q.fitting_amount > 0 && q.fitting_gst === null));

// One row of the printed table. Money is in paise; `amount` includes GST.
export type TableRow = {
  name: string; description: string; hsn: string; quantity: number; unit: string; rate: number;
  discount: number; gst: number | null; tax: number; amount: number;
};

// The table for screen and PDF: the items, then transport and fitting, and the
// sum of each column.
export function quotationTable(q: PublicQuotation, items: QuotationItem[]) {
  const rows: TableRow[] = items.map((i) => ({
    name: [i.name, i.size].filter(Boolean).join(" "),
    description: i.description,
    hsn: i.hsn_sac,
    quantity: i.quantity,
    unit: i.unit,
    rate: paise(i.rate),
    discount: mulDiv(paise(i.quantity), paise(i.rate), 100) - paise(i.taxable_amount),
    gst: i.gst_percent,
    tax: paise(i.tax_amount),
    amount: paise(i.line_total),
  }));
  for (const [name, value, gst] of [
    ["Transport", q.transport_amount, q.transport_gst],
    ["Fitting / installation", q.fitting_amount, q.fitting_gst],
  ] as const) {
    if (!(value > 0)) continue;
    const rate = paise(value);
    // Worked out the same way as when it was saved.
    const c = calculate({
      lines: [], discountType: "percent", discountValue: 0, taxType: q.tax_type as CalcInput["taxType"],
      transport: { amount: rate, gst: gst === null ? null : paise(gst) }, fitting: { amount: 0, gst: null },
    });
    const tax = c.cgst + c.sgst + c.igst;
    rows.push({ name, description: "", hsn: "", quantity: 1, unit: "Nos", rate, discount: 0, gst, tax, amount: rate + tax });
  }
  const sum = (key: "discount" | "tax" | "amount") => rows.reduce((total, r) => total + r[key], 0);
  return {
    rows,
    quantity: rows.reduce((total, r) => total + paise(r.quantity), 0) / 100,
    discount: sum("discount"),
    tax: sum("tax"),
    amount: sum("amount"),
  };
}

// The rows between the table and the grand total: how the total splits into
// the amount before GST and each GST rate.
export function totalRows(q: PublicQuotation, table: ReturnType<typeof quotationTable>): [string, string][] {
  const rows: [string, string][] = [];
  if (q.discount_amount > 0)
    rows.push(
      ["Total before discount", rupees(q.subtotal + q.transport_amount + q.fitting_amount)],
      [q.discount_type === "percent" ? `Discount (${plain(q.discount_value)}%)` : "Discount", `- ${rupees(q.discount_amount)}`],
    );
  if (q.tax_type !== "none") {
    rows.push(["Taxable amount", rupees(q.taxable_total)]);
    const byRate = new Map<number, number>();
    for (const { gst, tax } of table.rows) if (gst) byRate.set(gst, (byRate.get(gst) ?? 0) + tax);
    for (const [gst, tax] of [...byRate].sort((a, b) => a[0] - b[0])) {
      if (q.tax_type === "igst") rows.push([`IGST ${plain(gst)}%`, formatRupees(tax)]);
      else for (const name of ["CGST", "SGST"]) rows.push([`${name} ${plain(gst / 2)}%`, formatRupees(tax / 2)]);
    }
  }
  if (q.round_off) rows.push(["Round-off", rupees(q.round_off)]);
  return rows;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join("-");
  for (const [size, name] of [[1e7, "Crore"], [1e5, "Lakh"], [1000, "Thousand"], [100, "Hundred"]] as const)
    if (n >= size) return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(" ");
  return "";
}
// 125000 -> "Rupees One Lakh Twenty-Five Thousand Only" (totals are whole rupees)
export const amountInWords = (amount: number) => `Rupees ${words(Math.round(amount)) || "Zero"} Only`;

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
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) errors.email = "Enter a valid email address.";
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
