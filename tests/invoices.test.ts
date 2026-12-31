import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { checkCustomer } from "../src/lib/customer.ts";
import { addDays, checkQuotation, checkSettings, documentTable, today, totalRows } from "../src/lib/quotation.ts";
import {
  checkBillingSettings, checkInvoice, financialYear, invoiceInput, invoiceNumber, invoiceStatus, invoiceView, invoiceWhatsapp, missingToIssue, newInvoice, type GstType, type Invoice, type InvoiceInput, type InvoiceItem,
} from "../src/lib/invoice.ts";
import { qrPath } from "../src/lib/upi.ts";
import { ADMIN, as, BUSINESS, form, line, sampleInvoice as check, SWITCHED_OFF, testDatabase } from "./db.ts";

const item = (over = {}) => line({ hsn_sac: "8424", ...over });

describe("invoice calculation", () => {
  test("Regular: CGST and SGST in my state, IGST in another", () => {
    const here = check({ items: [item({ quantity: "2", rate: "1,250.50" })] }).values;
    assert.deepEqual([here.tax_type, here.cgst, here.sgst, here.igst, here.round_off, here.grand_total],
      ["cgst_sgst", "225.09", "225.09", "0.00", "-0.18", "2951.00"]);
    const away = check({ place_of_supply: "Bihar", items: [item({ quantity: "2", rate: "1250.50" })] }).values;
    assert.deepEqual([away.tax_type, away.cgst, away.igst, away.grand_total], ["igst", "0.00", "450.18", "2951.00"]);
  });
  test("Composition and Not registered charge no GST, even when a rate was typed", () => {
    const over = { transport_amount: "50", transport_gst: "18", fitting_amount: "10", fitting_gst: "5" };
    for (const type of ["composition", "unregistered"] as const) {
      const v = check(over, type).values;
      assert.deepEqual([v.tax_type, v.cgst, v.igst, v.transport_gst, v.fitting_gst, v.items[0].gst_percent, v.grand_total],
        ["none", "0.00", "0.00", null, null, null, "160.00"]);
      assert.equal(v.business.gstin, type === "composition" ? BUSINESS.gstin : "");
    }
  });
  test("discount before GST, mixed rates, and the same sums as a quotation", () => {
    const over = {
      items: [item({ rate: "1000", gst_percent: "18" }), item({ rate: "333.33", gst_percent: "5" })],
      discount_value: "7.5", transport_amount: "100", transport_gst: "5", fitting_amount: "300", fitting_gst: "18",
    };
    const inv = check({ ...over, transport_hsn: "9965", fitting_hsn: "9954" }).values;
    const quote = checkQuotation(form(over), BUSINESS).values;
    for (const k of ["subtotal", "discount_amount", "taxable_total", "cgst", "sgst", "round_off", "grand_total"] as const)
      assert.equal(inv[k], quote[k], k);
    assert.deepEqual([inv.transport_tax, inv.fitting_tax], ["5.00", "54.00"]);
    // The printed table shows the charges' HSN/SAC and adds up.
    const saved = Object.fromEntries(Object.entries(inv).map(([k, v]) => [k, typeof v === "string" && /^-?\d+\.\d\d$/.test(v) ? Number(v) : v])) as unknown as Invoice;
    const items = inv.items.map((i) => ({ ...i, quantity: +i.quantity, rate: +i.rate, gst_percent: Number(i.gst_percent), taxable_amount: +i.taxable_amount, tax_amount: +i.tax_amount, line_total: +i.line_total })) as InvoiceItem[];
    const table = documentTable(saved, items);
    assert.deepEqual(table.rows.map((r) => r.hsn), ["8424", "8424", "9965", "9954"]);
    assert.equal(table.amount + Math.round(Number(inv.round_off) * 100), Number(inv.grand_total) * 100);
    assert.ok(totalRows(saved, table).some(([label]) => label === "CGST 2.5%"));
  });
  test("each wrong field is named", () => {
    const { errors } = check({
      customer_name: "", phone: "12", place_of_supply: "x", customer_gstin: "20ABC", invoice_date: addDays(today(), 1), due_date: "2026-01-01",
      po_date: "soon", transport_hsn: "12", items: [item({ quantity: "0", hsn_sac: "1" })],
    });
    assert.deepEqual(Object.keys(errors).sort(), ["customer_gstin", "customer_name", "due_date", "invoice_date", "items.0.hsn_sac", "items.0.quantity",
      "phone", "place_of_supply", "po_date", "transport_hsn"]);
    assert.deepEqual(check({ phone: "" }).errors, {}); // a walk-in customer without a phone
  });
  test("Regular needs an HSN/SAC and GST % on every line and charge; nothing is filled in by itself", () => {
    const over = { items: [item(), line({ gst_percent: "" })], transport_amount: "10", fitting_amount: "" };
    const { values: v, errors } = check(over);
    assert.deepEqual(errors, {}); // a draft can wait
    assert.deepEqual(Object.keys(missingToIssue(v, v.items)), ["items.1.hsn_sac", "items.1.gst_percent", "transport_hsn", "transport_gst"]);
    const zero = check({ items: [item({ gst_percent: "0" })] }).values;
    assert.deepEqual(missingToIssue(zero, zero.items), {});
    const none = check(over, "composition").values;
    assert.deepEqual(missingToIssue(none, none.items), {});
  });
  test("financial years, numbers and settings", () => {
    assert.deepEqual(["2027-03-31", "2027-04-01", "2099-12-31", "2026-01-01"].map(financialYear), ["26-27", "27-28", "99-00", "25-26"]);
    assert.equal(invoiceNumber("26-27", 999999).length, 16);
    const bad = checkBillingSettings({ gst_type: "regular", due_days: "400", transport_hsn: "1", first_number: "INV/1" }, { gstin: "" });
    assert.deepEqual(Object.keys(bad.errors).sort(), ["due_days", "first_number", "gst_type", "transport_hsn"]);
    assert.deepEqual(Object.keys(checkCustomer({ name: "", phone: "1", state: "", email: "a", gstin: "1" }).errors).sort(), ["email", "gstin", "name", "phone", "state"]);
  });
});

describe("copying into a new invoice", () => {
  const settings = { gst_type: "regular" as const, due_days: 7, terms: "Usual terms", transport_hsn: "", fitting_hsn: "" };
  // A saved quotation: the database gives the amounts back as numbers.
  const saved = (over = {}) => {
    const v = checkQuotation(form(over), BUSINESS).values;
    const n = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, typeof x === "string" && /^-?\d+\.\d+$/.test(x) ? Number(x) : x]));
    return { ...n(v), items: v.items.map(n) as unknown as InvoiceItem[] } as Record<string, unknown> & { items: InvoiceItem[] };
  };

  test("a quotation keeps its customer, items, discount, charges, terms and total", () => {
    const q = saved({
      company: "ABC Ltd", site_address: "Site 1", customer_state: "Bihar", terms: "Agreed terms", discount_type: "fixed", discount_value: "50",
      transport_amount: "100", transport_gst: "18", items: [item({ quantity: "2.5", rate: "1250.75" }), item({ name: "Other", rate: "80", gst_percent: "5" })],
    });
    const input = newInvoice(settings, { ...q, quotation_id: 7, place_of_supply: q.customer_state });
    const { errors, values: v } = checkInvoice(input, BUSINESS, "regular");
    assert.deepEqual(errors, {});
    assert.deepEqual([v.company, v.site_address, v.place_of_supply, v.terms, v.quotation_id, v.tax_type], ["ABC Ltd", "Site 1", "Bihar", "Agreed terms", 7, "igst"]);
    assert.deepEqual([Number(v.grand_total), Number(v.discount_amount), Number(v.transport_amount)], [q.grand_total, 50, 100]);
    assert.deepEqual([input.invoice_date, input.due_date, input.internal_notes], [today(), addDays(today(), 7), ""]);
    // Nothing is made up: the missing transport code has to be filled in.
    assert.deepEqual(Object.keys(missingToIssue(v, v.items)), ["transport_hsn"]);
  });
  test("a duplicate starts fresh, and editing a draft changes nothing by itself", () => {
    const inv = { ...check({ po_number: "PO 9", po_date: "2026-05-30", terms: "", discount_value: "10", fitting_amount: "300", fitting_gst: "18", fitting_hsn: "9954" }).values };
    const copy = newInvoice(settings, { ...inv, quotation_id: null, items: inv.items as unknown as InvoiceItem[] });
    assert.deepEqual([copy.po_number, copy.po_date, copy.internal_notes, copy.quotation_id, copy.terms, copy.fitting_hsn], ["", "", "", null, "Usual terms", "9954"]);
    const again = checkInvoice(invoiceInput({ ...inv, items: inv.items as unknown as InvoiceItem[] }), BUSINESS, "regular").values;
    assert.deepEqual(again, inv);
  });
  test("titles, notes and statuses; internal notes are never printed", () => {
    const view = (type: GstType) => invoiceView({ ...check({}, type).values, id: 1, number: null } as unknown as Invoice);
    assert.deepEqual((["regular", "composition", "unregistered"] as const).map((t) => view(t).title), ["TAX INVOICE", "BILL OF SUPPLY", "INVOICE"]);
    assert.match(view("composition").note, /not eligible to collect tax/);
    assert.equal(view("unregistered").business.gstin, "");
    const { amounts, ...printed } = view("regular");
    void amounts; // only its figures are printed
    assert.ok(!JSON.stringify(printed).includes("SECRET"));
    const at = (status: Invoice["status"], days: number, paid = 0, credited = 0) => invoiceStatus({ status, due_date: addDays(today(), days), grand_total: 100, credited, paid }).value;
    assert.deepEqual([at("draft", -1), at("issued", 0), at("issued", -1), at("cancelled", -1)], ["draft", "issued", "overdue", "cancelled"]);
    assert.deepEqual([at("issued", 0, 40), at("issued", -1, 40), at("issued", -1, 100)], ["part", "overdue", "paid"]);
    assert.deepEqual([at("issued", 0, 0, 100), at("issued", -1, 60, 40), at("issued", 0, 0, 40)], ["credited", "paid", "issued"]);
  });
});

describe("sharing an invoice", () => {
  const inv = (over: Partial<Invoice> = {}) => ({
    ...check().values, business: { ...BUSINESS, upi_id: "shop.name@okbank", account_name: "Test & Sons" }, grand_total: 118, credited: 0, paid: 0, held: 0, refundable: 0,
    id: 1, number: "INV/26-27/0001", status: "issued", ...over,
  }) as unknown as Invoice;

  test("the UPI QR has the balance and invoice number, only while something is due", () => {
    const { payment } = invoiceView(inv());
    assert.deepEqual([payment?.paid, payment?.balance], [0, 118]);
    const upi = new URL(payment!.upi);
    assert.deepEqual([upi.protocol, ...["pa", "pn", "am", "cu", "tn"].map((k) => upi.searchParams.get(k))],
      ["upi:", "shop.name@okbank", "Test & Sons", "118.00", "INR", "INV/26-27/0001"]);
    assert.ok(qrPath(payment!.upi).size > 21);
    assert.equal(invoiceView(inv({ business: BUSINESS })).payment?.upi, ""); // no UPI ID filled in
    const part = invoiceView(inv({ paid: 100.5 })).payment!;
    assert.deepEqual([part.paid, part.balance, new URL(part.upi).searchParams.get("am")], [100.5, 17.5, "17.50"]);
    assert.deepEqual(invoiceView(inv({ paid: 118 })).payment, { credited: 0, paid: 118, balance: 0, upi: "" }); // no QR once it is paid
    for (const [status, stamp] of [["draft", "DRAFT"], ["cancelled", "CANCELLED"]] as const) {
      const view = invoiceView(inv({ status }));
      assert.deepEqual([view.payment, view.stamp], [undefined, stamp]);
    }
  });
  test("WhatsApp messages for a new invoice and a reminder", () => {
    const read = (href: string) => ({ to: new URL(href).pathname, text: new URL(href).searchParams.get("text") ?? "" });
    const fresh = read(invoiceWhatsapp("new", inv({ customer_name: "*Ravi*  Kumar" }), "https://x.in/i/abc"));
    assert.equal(fresh.to, "/919000000001");
    for (const part of ["*Ravi Kumar*", "INV/26-27/0001", "₹118.00", "https://x.in/i/abc"]) assert.ok(fresh.text.includes(part), part);
    const reminder = read(invoiceWhatsapp("reminder", inv(), "https://x.in/i/abc", ""));
    assert.equal(reminder.to, "/");
    assert.match(reminder.text, /gentle reminder[\s\S]*Balance due:\* ₹118\.00[\s\S]*already paid/);
    assert.ok(!(fresh.text + reminder.text).includes("SECRET"));
  });
});

describe("invoices in the database", () => {
  let db: PGlite;
  const call = async <T>(who: string | null, sql: string, params: unknown[] = []) =>
    (await as<{ r: T }>(db, who, `select public.${sql} as r`, params))[0].r;
  const save = (over: Partial<InvoiceInput> = {}, id: number | null = null, type: GstType = "regular", business = BUSINESS) =>
    call<number>(ADMIN, "save_invoice($1, $2)", [id, check(over, type, business).values]);
  const issue = (id: number, earlierOk = false) => call<string>(ADMIN, "issue_invoice($1, $2)", [id, earlierOk]);
  const on = (date: string) => ({ invoice_date: date, due_date: date });
  const get = async (id: number) => (await as<Invoice & { fy: string }>(db, ADMIN, "select * from public.invoice_balances where id = $1", [id]))[0];
  const settings = (over: object = {}) => call(ADMIN, "save_billing_settings($1)", [{ gst_type: "regular", due_days: 7, terms: "", transport_hsn: "", fitting_hsn: "", ...over }]);
  const first = (fy: string, n: number) => call(ADMIN, "set_first_invoice_number($1, $2)", [fy, n]);
  const customer = async (over: object = {}) => {
    const v = checkCustomer({ name: "Asha", phone: "+91 90000 00009", state: "Jharkhand", ...over }).values;
    return (await as<{ id: number }>(db, ADMIN, "insert into public.customers (name, company, phone, email, billing_address, site_address, state, gstin) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
      [v.name, v.company, v.phone, v.email, v.billing_address, v.site_address, v.state, v.gstin]))[0].id;
  };
  const quotation = async (status: "draft" | "sent" | "accepted" = "accepted", over = {}) => {
    const id = await call<number>(ADMIN, "save_customer_quotation(null, $1, null)", [checkQuotation(form(over), BUSINESS).values]);
    if (status !== "draft") await call(ADMIN, "set_quotation_status($1, 'sent')", [id]);
    if (status === "accepted") await call(ADMIN, "set_quotation_status($1, 'accepted')", [id]);
    return id;
  };
  const BLOCKED = { code: "55000" };
  const DENIED = { code: "42501" };
  before(async () => {
    db = await testDatabase();
    await call(ADMIN, "save_quotation_settings($1)", [checkSettings({ ...BUSINESS, logo_id: undefined, validity_days: "15", number_prefix: "QTN" } as never).values]);
  });
  after(() => db.close());

  test("a number is given only when issuing, and restarts on 1 April", async () => {
    const draft = await save(on("2026-03-31"));
    assert.deepEqual([(await get(draft)).number, (await get(draft)).status], [null, "draft"]);
    const april = await save(on("2026-04-01"));
    assert.equal(await issue(draft), "INV/25-26/0001");
    assert.equal(await issue(april), "INV/26-27/0001");
    assert.equal(await issue(await save(on("2026-03-31"))), "INV/25-26/0002");
    assert.equal((await get(april)).fy, "26-27");
  });

  test("a failed issue uses no number, and a deleted draft leaves no gap", async () => {
    const start = Number((await issue(await save(on("2026-04-01")))).slice(-4));
    const missing = await save({ items: [line()], ...on("2026-04-01") });
    await assert.rejects(issue(missing), { code: "23502" });
    await assert.rejects(issue(await save({ transport_amount: "10", transport_gst: "18", ...on("2026-04-01") })), { code: "23502" });
    await call(ADMIN, "delete_invoice($1)", [missing]);
    assert.equal(Number((await issue(await save(on("2026-04-01")))).slice(-4)), start + 1);
  });

  test("the first number can be set until the first invoice of the year", async () => {
    await first("24-25", 40);
    await first("24-25", 46); // a typing mistake can be corrected
    assert.equal(await issue(await save(on("2024-05-01"))), "INV/24-25/0046");
    await assert.rejects(first("24-25", 90), BLOCKED);
    assert.equal(await issue(await save(on("2024-05-01"))), "INV/24-25/0047");
    for (const [fy, n] of [["24-26", 1], ["x", 1], ["23-24", 0], ["23-24", 1000000]] as const) await assert.rejects(first(fy, n), { code: "22023" });
  });

  test("numbers never get longer than 16 characters", async () => {
    await first("23-24", 999999);
    const number = await issue(await save(on("2023-05-01")));
    assert.deepEqual([number, number.length], ["INV/23-24/999999", 16]);
    await assert.rejects(issue(await save(on("2023-05-01"))), { code: "23514" });
  });

  test("a cancelled number is never used again", async () => {
    const id = await save(on("2022-05-01"));
    assert.equal(await issue(id), "INV/22-23/0001");
    await db.query("update public.invoices set status = 'cancelled', cancelled_at = now() where id = $1", [id]); // the button comes in stage 5
    assert.equal(await issue(await save(on("2022-05-01"))), "INV/22-23/0002");
    await assert.rejects(call(ADMIN, "delete_invoice($1)", [id]), BLOCKED);
  });

  test("future dates are blocked; an earlier date than the last invoice needs a yes", async () => {
    await assert.rejects(issue(await save(on(addDays(today(), 1)))), { code: "BL002" });
    assert.equal(await issue(await save(on("2021-06-10"))), "INV/21-22/0001");
    const earlier = await save(on("2021-06-09"));
    await assert.rejects(issue(earlier), { code: "BL003" });
    assert.equal((await get(earlier)).number, null);
    assert.equal(await issue(earlier, true), "INV/21-22/0002");
  });

  test("an issued invoice is locked", async () => {
    const id = await save();
    await save({ customer_name: "Edited" }, id);
    await issue(id);
    assert.equal((await get(id)).customer_name, "Edited");
    await assert.rejects(save({}, id), BLOCKED);
    await assert.rejects(call(ADMIN, "delete_invoice($1)", [id]), BLOCKED);
    await assert.rejects(issue(id), BLOCKED);
    for (const sql of ["update public.invoices set grand_total = 1", "delete from public.invoices", "update public.invoice_items set rate = 1", "delete from public.activity_log"])
      await assert.rejects(as(db, ADMIN, sql), DENIED, sql);
  });

  test("issuing is written in the activity log with who and when", async () => {
    const id = await save();
    const number = await issue(id);
    const log = await as<Record<string, string>>(db, ADMIN, "select * from public.activity_log where document = 'invoice' and document_id = $1", [id]);
    assert.deepEqual([log.length, log[0].action, log[0].number, log[0].user_id, log[0].user_name], [1, "issued", number, ADMIN, "admin@example.com"]);
    assert.ok(log[0].at);
  });

  test("only an accepted quotation becomes an invoice, and only once", async () => {
    await assert.rejects(save({ quotation_id: await quotation("sent") }), BLOCKED);
    const q = await quotation();
    const id = await save({ quotation_id: q });
    await assert.rejects(save({ quotation_id: q }), { code: "23505" });
    await save({ quotation_id: null }, id); // editing cannot drop the link
    assert.equal((await get(id)).quotation_id, q);
    await issue(id);
    await assert.rejects(save({ quotation_id: q }), { code: "23505" });
    const [linked] = await as<{ customer_id: number }>(db, ADMIN, "select customer_id from public.quotations where id = $1", [q]);
    assert.equal(linked.customer_id, (await get(id)).customer_id);
    await db.query("update public.invoices set status = 'cancelled' where id = $1", [id]);
    await save({ quotation_id: q }); // cancelled: it can be invoiced again
  });

  test("changing the product, customer or settings does not change an issued invoice", async () => {
    const c = await customer();
    const [{ id: product }] = await as<{ id: number }>(db, ADMIN,
      "insert into public.products (type, category, name, unit, default_rate) values ('product', 'Other', 'Master', 'Nos', 10) returning id");
    const id = await save({ customer_id: c, items: [item({ product_id: product, name: "Master" })] });
    await issue(id);
    const read = async () => JSON.stringify([await get(id), await as(db, ADMIN, "select * from public.invoice_items where invoice_id = $1", [id])]);
    const old = await read();
    await as(db, ADMIN, "update public.products set name = 'Renamed', default_rate = 99 where id = $1", [product]);
    await as(db, ADMIN, "update public.customers set name = 'Renamed' where id = $1", [c]);
    await assert.rejects(as(db, ADMIN, "delete from public.products where id = $1", [product]), { code: "23503" });
    await settings({ gst_type: "composition", terms: "New" });
    await call(ADMIN, "save_quotation_settings($1)", [checkSettings({ ...BUSINESS, name: "New name", validity_days: "15", number_prefix: "QTN" } as never).values]);
    assert.equal(await read(), old);
    await settings();
  });

  test("a draft made with another GST type or GSTIN must be saved again before issuing", async () => {
    const id = await save();
    await settings({ gst_type: "composition" });
    await assert.rejects(issue(id), { code: "BL001" });
    await save({ items: [line()] }, id, "composition");
    await issue(id); // no HSN/SAC needed
    assert.deepEqual([(await get(id)).gst_type, Number((await get(id)).cgst)], ["composition", 0]);
    await settings({ gst_type: "unregistered" });
    const plain = await save({ items: [line()] }, null, "unregistered");
    await issue(plain);
    const inv = await get(plain);
    assert.equal(inv.business.gstin, ""); // even though the settings have one
    assert.equal(inv.business.name, "New name"); // the newest details at the moment of issuing
    await settings();
  });

  test("a wrong total is refused", async () => {
    for (const change of [{ grand_total: "1.00" }, { tax_type: "igst" }, { place_of_supply: "Bihar" }, { gst_type: "composition" }])
      await assert.rejects(call(ADMIN, "save_invoice(null, $1)", [{ ...check().values, ...change }]), { code: "23514" });
  });

  test("customers are suggested by phone, GSTIN or name, never joined", async () => {
    const a = await customer({ name: "Ravi Kumar", phone: "+91 98765 43210" });
    const b = await customer({ name: "Sunita Devi", company: "Devi Traders", phone: "098765 43210" }); // the same phone
    assert.notEqual(a, b);
    const match = (phone: string, name: string) => as<{ id: number; reason: string }>(db, ADMIN, "select * from public.customer_matches($1, $2)", [phone, name]);
    assert.deepEqual((await match("9876543210", "sunita")).map((m) => [m.id, m.reason]), [[b, "same phone, similar name"], [a, "same phone"]]);
    assert.deepEqual((await match("", "devi tr")).map((m) => m.id), [b]);
    assert.deepEqual(await match("98765", "ra"), []); // too short to tell
    assert.deepEqual(await match("", "%%%"), []);
  });

  test("quotations are linked only through the review, with all their revisions", async () => {
    const c = await customer({ name: "Link Test", phone: "9111111111" });
    const id = await quotation("sent", { customer_name: "Link Test", phone: "+91 91111 11111" });
    const revision = await call<number>(ADMIN, "copy_customer_quotation($1, 'revise')", [id]);
    const waiting = async () => (await as<{ id: number; matches: { id: number }[] }>(db, ADMIN, "select * from public.unlinked_quotations(50, 0)")).filter((q) => [id, revision].includes(q.id));
    assert.deepEqual((await waiting()).map((q) => [q.id, q.matches.map((m) => m.id)]), [[revision, [c]]]); // the replaced one is not listed
    await call(ADMIN, "link_quotation($1, $2)", [revision, c]);
    const linked = async () => (await as<{ customer_id: number | null }>(db, ADMIN, "select customer_id from public.quotations where id = any($1) order by id", [[id, revision]])).map((q) => q.customer_id);
    assert.deepEqual([await linked(), await waiting()], [[c, c], []]);
    const copy = await call<number>(ADMIN, "copy_customer_quotation($1, 'duplicate')", [revision]);
    assert.equal((await as<{ customer_id: number }>(db, ADMIN, "select customer_id from public.quotations where id = $1", [copy]))[0].customer_id, c);
    await assert.rejects(call(ADMIN, "customer_from_quotation($1)", [id]), BLOCKED);
    await call(ADMIN, "link_quotation($1, null)", [id]);
    const added = await call<number>(ADMIN, "customer_from_quotation($1)", [id]);
    assert.notEqual(added, c);
    assert.deepEqual(await linked(), [added, added]);
  });

  test("a customer's quotation link does not show the customer record", async () => {
    const id = await quotation();
    await call(ADMIN, "customer_from_quotation($1)", [id]);
    const [{ share_token }] = await as<{ share_token: string }>(db, ADMIN, "select share_token from public.quotations where id = $1", [id]);
    const shown = JSON.stringify(await call(null, "public_quotation($1)", [share_token]));
    assert.ok(shown.includes("Test Customer") && !shown.includes("customer_id"));
  });

  test("the private link opens issued invoices only, and can be switched off", async () => {
    const id = await save();
    const [{ share_token }] = await as<{ share_token: string }>(db, ADMIN, "select share_token from public.invoices where id = $1", [id]);
    const open = () => call<{ invoice: Record<string, unknown>; items: unknown[] } | null>(null, "public_invoice($1)", [share_token]);
    assert.equal(await open(), null); // a draft
    const number = await issue(id, true);
    const shown = await open();
    assert.deepEqual([shown?.invoice.number, shown?.items.length], [number, 1]);
    for (const secret of ["internal_notes", "customer_id", "share_token", "created_by", "SECRET"]) assert.ok(!JSON.stringify(shown).includes(secret), secret);
    await call(ADMIN, "set_invoice_share($1, false)", [id]);
    assert.equal(await open(), null);
    await assert.rejects(call(null, "set_invoice_share($1, true)", [id]), DENIED);
    await assert.rejects(call(SWITCHED_OFF, "set_invoice_share($1, true)", [id]), DENIED);
  });

  test("visitors and switched-off accounts cannot read or change anything", async () => {
    const id = await save();
    const q = await quotation();
    for (const who of [null, SWITCHED_OFF]) {
      for (const [sql, params] of [
        ["save_invoice(null, $1)", [check().values]], ["issue_invoice($1, true)", [id]], ["delete_invoice($1)", [id]],
        ["save_billing_settings($1)", [{}]], ["set_first_invoice_number('30-31', 5)", []], ["link_quotation($1, null)", [q]],
        ["customer_from_quotation($1)", [q]], ["copy_customer_quotation($1, 'duplicate')", [q]], ["save_customer_quotation(null, $1, null)", [{}]],
      ] as const) await assert.rejects(call(who, sql, [...params]), DENIED, sql);
      await assert.rejects(as(db, who, "insert into public.customers (name, state) values ('X', 'Bihar')"), DENIED);
    }
    for (const table of ["customers", "invoices", "invoice_items", "billing_settings", "billing_counters", "activity_log"]) {
      await assert.rejects(as(db, null, `select * from public.${table}`), DENIED);
      assert.equal((await as(db, SWITCHED_OFF, `select * from public.${table}`)).length, 0);
    }
    assert.equal((await as(db, SWITCHED_OFF, "select * from public.unlinked_quotations(50, 0)")).length, 0);
    for (const sql of ["next_billing_number('INV', '2026-06-01')", "log_activity('x', 'invoice', 1, '')"]) await assert.rejects(call(ADMIN, sql), DENIED);
  });
});
