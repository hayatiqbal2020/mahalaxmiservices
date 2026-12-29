import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import {
  addDays, amountInWords, checkQuotation, checkSettings, imageType, isDate, isGstin, quotationStatus, quotationTable, totalRows, waNumber,
  whatsappHref, type PublicQuotation, type QuotationInput, type QuotationItem,
} from "../src/lib/quotation.ts";
import { ADMIN, as, BUSINESS, form, line, SWITCHED_OFF, testDatabase } from "./db.ts";

const check = (over: Partial<QuotationInput>, business = BUSINESS) => checkQuotation(form(over), business);

describe("calculation", () => {
  test("same state: GST is split equally into CGST and SGST", () => {
    const { values: v } = check({ items: [line({ quantity: "2", rate: "1,250.50" })] });
    assert.equal(v.tax_type, "cgst_sgst");
    assert.deepEqual([v.subtotal, v.cgst, v.sgst, v.igst], ["2501.00", "225.09", "225.09", "0.00"]);
    assert.deepEqual([v.round_off, v.grand_total], ["-0.18", "2951.00"]);
  });
  test("another state: IGST", () => {
    const { values: v } = check({ customer_state: "Bihar", items: [line({ quantity: "2", rate: "1250.50" })] });
    assert.deepEqual([v.tax_type, v.cgst, v.sgst, v.igst, v.grand_total], ["igst", "0.00", "0.00", "450.18", "2951.00"]);
  });
  test("no business GSTIN: no GST at all", () => {
    const { values: v } = check({ transport_amount: "50", transport_gst: "18" }, { ...BUSINESS, gstin: "" });
    assert.deepEqual([v.tax_type, v.cgst, v.igst, v.grand_total, v.items[0].tax_amount], ["none", "0.00", "0.00", "150.00", "0.00"]);
  });
  test("percentage and fixed discounts come off before GST", () => {
    const items = [line({ rate: "1000" })];
    assert.equal(check({ items, discount_value: "10" }).values.grand_total, "1062.00");
    const fixed = check({ items, discount_type: "fixed", discount_value: "250" }).values;
    assert.deepEqual([fixed.discount_amount, fixed.taxable_total, fixed.grand_total], ["250.00", "750.00", "885.00"]);
  });
  test("a discount is spread over the lines and adds up exactly", () => {
    const items = ["33.33", "33.33", "33.34"].map((rate) => line({ rate }));
    const { totals } = check({ items, discount_type: "fixed", discount_value: "10" });
    assert.equal(totals.lines.reduce((s, l) => s + l.gross - l.taxable, 0), 1000);
    assert.ok(totals.lines.every((l) => l.taxable >= 0));
    const all = check({ items, discount_type: "fixed", discount_value: "100" });
    assert.deepEqual([all.errors, all.values.grand_total], [{}, "0.00"]);
  });
  test("mixed GST rates, with transport and fitting at their own rate", () => {
    const { values: v } = check({
      items: [line({ rate: "1000", gst_percent: "18" }), line({ rate: "500", gst_percent: "5" }), line({ rate: "200", gst_percent: "0" })],
      transport_amount: "100", transport_gst: "5", fitting_amount: "300", fitting_gst: "18",
    });
    // 180 + 25 + 0 + 5 + 54 = 264
    assert.deepEqual([v.taxable_total, v.cgst, v.sgst, v.grand_total], ["2100.00", "132.00", "132.00", "2364.00"]);
    const rows = totalRows(asSaved(v), tableOf(v)).map((r) => r.join(" "));
    assert.ok(rows.includes("CGST 2.5% ₹15.00") && rows.includes("SGST 9% ₹117.00"), rows.join("|"));
  });
  test("the table shows GST in rupees and amounts with GST", () => {
    const { values: v } = check({
      items: [line({ quantity: "4", rate: "1350" }), line({ quantity: "2", rate: "4700" })], transport_amount: "800", transport_gst: "18",
    });
    const table = tableOf(v);
    assert.deepEqual(table.rows.map((r) => [r.tax, r.amount]), [[97200, 637200], [169200, 1109200], [14400, 94400]]);
    assert.deepEqual([table.quantity, table.discount, table.tax, table.amount, v.grand_total], [7, 0, 280800, 1840800, "18408.00"]);
  });
  test("the table always adds up to the grand total", () => {
    const items = [line({ quantity: "2.5", rate: "33.33" }), line({ rate: "99.99", gst_percent: "5" }), line({ rate: "10.01", gst_percent: "" })];
    for (const customer_state of ["Jharkhand", "Bihar"])
      for (const gstin of [BUSINESS.gstin, ""])
        for (const discount_value of ["", "7.5"]) {
          const { values: v } = check(
            { items, customer_state, discount_value, transport_amount: "50.05", transport_gst: "12", fitting_amount: "0.33", fitting_gst: "18" },
            { ...BUSINESS, gstin });
          const table = tableOf(v);
          const q = asSaved(v);
          const paise = (n: number) => Math.round(n * 100);
          assert.equal(table.amount + paise(q.round_off), paise(q.grand_total));
          assert.equal(table.tax, paise(q.cgst) + paise(q.sgst) + paise(q.igst));
          assert.equal(table.discount, paise(q.discount_amount));
        }
  });
  test("the total is rounded to the nearest rupee", () => {
    const at = (rate: string) => check({ items: [line({ rate, gst_percent: "0" })] }).values;
    assert.deepEqual([at("99.49").grand_total, at("99.49").round_off], ["99.00", "-0.49"]);
    assert.deepEqual([at("99.50").grand_total, at("99.50").round_off], ["100.00", "0.50"]);
  });
  test("no floating point errors, even with large amounts", () => {
    assert.equal(check({ items: [line({ quantity: "3", rate: "0.1", gst_percent: "0" })] }).values.subtotal, "0.30");
    assert.equal(check({ items: [line({ quantity: "9999.99", rate: "9999.99", gst_percent: "0" })] }).values.subtotal, "99999800.00");
  });
});

const asSaved = (v: ReturnType<typeof check>["values"]) =>
  JSON.parse(JSON.stringify(v), (k, x) =>
    typeof x === "string" && /^-?\d+\.\d\d$/.test(x) ? Number(x) : x) as PublicQuotation;

const tableOf = (v: ReturnType<typeof check>["values"]) =>
  quotationTable(asSaved(v), (asSaved(v) as unknown as { items: QuotationItem[] }).items);

describe("words, dates and phone numbers", () => {
  test("amount in words uses lakh and crore", () => {
    for (const [n, text] of [
      [0, "Rupees Zero Only"], [15, "Rupees Fifteen Only"], [2951, "Rupees Two Thousand Nine Hundred Fifty-One Only"],
      [125000, "Rupees One Lakh Twenty-Five Thousand Only"], [100000, "Rupees One Lakh Only"],
      [12345678, "Rupees One Crore Twenty-Three Lakh Forty-Five Thousand Six Hundred Seventy-Eight Only"],
      [1500000000, "Rupees One Hundred Fifty Crore Only"],
    ] as const) assert.equal(amountInWords(n), text);
  });
  test("dates and the Expired status", () => {
    assert.equal(addDays("2026-12-25", 15), "2027-01-09");
    assert.equal(isDate("2026-02-30"), false);
    const q = { status: "sent", valid_until: "2026-06-16" };
    assert.equal(quotationStatus(q, "2026-06-16").value, "sent");
    assert.equal(quotationStatus(q, "2026-06-17").value, "expired");
    assert.equal(quotationStatus({ ...q, status: "accepted" }, "2027-01-01").value, "accepted");
  });
  test("phone numbers for WhatsApp", () => {
    for (const p of ["9000000001", "09000000001", "+91 90000 00001", "91-9000000001"]) assert.equal(waNumber(p), "919000000001");
    assert.equal(waNumber("12345"), "");
  });
  test("the WhatsApp message", () => {
    const v = check({ items: [line({ rate: "125000", gst_percent: "0" })] }).values;
    const href = whatsappHref({ ...asSaved(v), number: "QTN-2026-001", revision: 1 }, [], "https://x.test/q/abc");
    assert.ok(href.startsWith("https://wa.me/919000000001?text="));
    assert.equal(decodeURIComponent(href.split("text=")[1]),
      [
        "Hello *Test Customer* 👋", "", "Thank you for your enquiry! 🙏", "Your quotation is ready:", "",
        "📄 *Quotation:* QTN-2026-001 R1", "🧯 *For:* Refilling", "💰 *Total:* ₹1,25,000.00",
        "", "👇 *View or download your quotation:*", "https://x.test/q/abc", "",
        "Any questions? Just reply to this message. 😊", "", "Regards,", "*Test Business*", "📞 9000000000",
      ].join("\n"));
    const anyone = whatsappHref({ ...asSaved(v), number: "QTN-2026-001", revision: 1 }, [], "https://x.test/q/abc", "");
    assert.equal(anyone, href.replace("919000000001", ""));
  });
});

describe("checks", () => {
  test("a message for each wrong field", () => {
    const { errors } = check({
      customer_name: " ", phone: "123", customer_state: "", customer_gstin: "20ACJFM2800M1ZX", valid_until: "2026-05-01",
      discount_type: "fixed", discount_value: "101", items: [line({ quantity: "0" }), line({ rate: "-1", gst_percent: "101" })],
    });
    assert.deepEqual(Object.keys(errors).sort(), [
      "customer_gstin", "customer_name", "customer_state", "discount_value", "items.0.quantity", "items.1.gst_percent",
      "items.1.rate", "phone", "valid_until"]);
    assert.ok(check({ items: [] }).errors.items);
    assert.doesNotThrow(() => checkQuotation({ items: [null, 5] } as never, BUSINESS));
    assert.ok(checkQuotation(null, BUSINESS).errors.customer_name);
  });
  test("GSTIN", () => {
    assert.ok(isGstin("20ACJFM2800M1ZG"));
    assert.equal(isGstin("20ACJFM2800M1ZH"), false);
    assert.equal(isGstin("99ACJFM2800M1ZG"), false);
  });
  test("settings and picture types", () => {
    const { errors } = checkSettings({ name: "", state: "x", gstin: "1", validity_days: "400", number_prefix: "a b!", ifsc: "1", upi_id: "x" });
    assert.deepEqual(Object.keys(errors).sort(), ["gstin", "ifsc", "name", "number_prefix", "state", "upi_id", "validity_days"]);
    assert.equal(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
    assert.equal(imageType(new TextEncoder().encode("<svg onload=alert(1)>")), null);
  });
});

describe("quotations in the database", () => {
  let db: PGlite;
  type Row = { id: number; number: string; revision: number; status: string; share_token: string; enquiry_id: number | null };
  const call = async <T>(who: string | null, sql: string, params: unknown[] = []) =>
    (await as<{ r: T }>(db, who, `select public.${sql} as r`, params))[0].r;
  const save = (over: Partial<QuotationInput> = {}, id: number | null = null) =>
    call<number>(ADMIN, "save_quotation($1, $2)", [id, check(over).values]);
  const status = (id: number, to: string) => call(ADMIN, "set_quotation_status($1, $2)", [id, to]);
  const get = async (id: number) => (await as<Row>(db, ADMIN, "select * from public.quotations where id = $1", [id]))[0];
  const BLOCKED = { code: "55000" };
  const DENIED = { code: "42501" };
  before(async () => { db = await testDatabase(); });
  after(() => db.close());

  test("numbers are unique, restart each year and are never reused", async () => {
    const ids = await Promise.all([save(), save(), save()]);
    const numbers = (await Promise.all(ids.map(get))).map((q) => q.number);
    assert.deepEqual(numbers.sort(), ["QTN-2026-001", "QTN-2026-002", "QTN-2026-003"]);
    await call(ADMIN, "delete_quotation($1)", [ids[2]]);
    assert.equal((await get(await save())).number, "QTN-2026-004");
    assert.equal((await get(await save({ quote_date: "2027-01-01", valid_until: "2027-01-02" }))).number, "QTN-2027-001");
    await db.exec("update public.quotation_counters set last = 999 where year = 2026");
    assert.equal((await get(await save())).number, "QTN-2026-1000");
  });

  test("saving is all or nothing", async () => {
    const id = await save({ items: [line(), line()] });
    const bad = check({ customer_name: "Changed" }).values;
    bad.items[0].unit = "Bad";
    await assert.rejects(call(ADMIN, "save_quotation($1, $2)", [id, bad]), { code: "23514" });
    const [r] = await as<{ customer_name: string; n: number }>(db, ADMIN,
      "select customer_name, (select count(*)::int from public.quotation_items where quotation_id = q.id) n from public.quotations q where id = $1", [id]);
    assert.deepEqual([r.customer_name, r.n], ["Test Customer", 2]);
    const wrong = check({}).values;
    wrong.grand_total = "1.00"; // totals that do not add up are refused
    await assert.rejects(call(ADMIN, "save_quotation(null, $1)", [wrong]), { code: "23514" });
  });

  test("draft, sent, then accepted or rejected; only drafts change", async () => {
    const id = await save();
    await assert.rejects(status(id, "accepted"), BLOCKED);
    await save({ customer_name: "Edited" }, id);
    await status(id, "sent");
    await assert.rejects(save({}, id), BLOCKED);
    await assert.rejects(call(ADMIN, "delete_quotation($1)", [id]), BLOCKED);
    await assert.rejects(status(id, "sent"), BLOCKED);
    await status(id, "accepted");
    await assert.rejects(status(id, "rejected"), BLOCKED);
    await assert.rejects(call(ADMIN, "copy_quotation($1, 'revise')", [id]), BLOCKED);
    await assert.rejects(call(ADMIN, "set_quotation_status($1, null)", [id]), BLOCKED);
  });

  test("a missing GST % blocks sending, unless the business has no GSTIN", async () => {
    await assert.rejects(status(await save({ items: [line(), line({ gst_percent: "" })] }), "sent"), { code: "23502" });
    await assert.rejects(status(await save({ transport_amount: "10" }), "sent"), { code: "23502" });
    const v = checkQuotation(form({ items: [line({ gst_percent: "" })] }), { ...BUSINESS, gstin: "" }).values;
    await status(await call<number>(ADMIN, "save_quotation(null, $1)", [v]), "sent");
  });

  test("sending moves the enquiry to Quoted, but not back from Won", async () => {
    const enquiry = async (s: string) => (await db.query<{ id: number }>(
      "insert into public.enquiry (name, phone, status) values ('E', '9000000001', $1) returning id", [s])).rows[0].id;
    for (const [from, to] of [["new", "quoted"], ["contacted", "quoted"], ["won", "won"], ["lost", "lost"]]) {
      const e = await enquiry(from);
      const id = await save({ enquiry_id: e });
      await status(id, "sent");
      const [r] = (await db.query<{ status: string }>("select status from public.enquiry where id = $1", [e])).rows;
      assert.equal(r.status, to);
      await as(db, ADMIN, "delete from public.enquiry where id = $1", [e]); // the quotation stays
      assert.equal((await get(id)).enquiry_id, null);
    }
  });

  test("revise keeps the number and supersedes the old one; duplicate gets a new number", async () => {
    const id = await save({ items: [line({ name: "A" }), line({ name: "B" })] });
    await status(id, "sent");
    const first = await get(id);
    const r1 = await call<number>(ADMIN, "copy_quotation($1, 'revise')", [id]);
    const rev = await get(r1);
    assert.deepEqual([rev.number, rev.revision, rev.status, (await get(id)).status], [first.number, 1, "draft", "superseded"]);
    assert.notEqual(rev.share_token, first.share_token);
    await assert.rejects(call(ADMIN, "copy_quotation($1, 'revise')", [id]), BLOCKED);
    const items = await as<{ name: string }>(db, ADMIN, "select name from public.quotation_items where quotation_id = $1 order by sort_order", [r1]);
    assert.deepEqual(items.map((i) => i.name), ["A", "B"]);
    await call(ADMIN, "delete_quotation($1)", [r1]); // the earlier version is current again
    assert.equal((await get(id)).status, "sent");
    const copy = await get(await call<number>(ADMIN, "copy_quotation($1, 'duplicate')", [id]));
    assert.notEqual(copy.number, first.number);
    assert.deepEqual([copy.revision, copy.status], [0, "draft"]);
  });

  test("changing a product or the settings does not change a quotation", async () => {
    const [{ id: product }] = await as<{ id: number }>(db, ADMIN,
      "insert into public.products (type, category, name, unit, default_rate) values ('product', 'Other', 'Master', 'Nos', 10) returning id");
    const id = await save({ items: [line({ product_id: product, name: "Master", rate: "10" })] });
    const read = async () => JSON.stringify(await call(null, "public_quotation($1)", [(await get(id)).share_token]));
    const old = await read();
    await as(db, ADMIN, "update public.products set name = 'Renamed', default_rate = 99 where id = $1", [product]);
    await call(ADMIN, "save_quotation_settings($1)", [{ ...checkSettings({ name: "New name", state: "Bihar", validity_days: "7", number_prefix: "abc" }).values,
      logo: { type: "image/png", data: "iVBORw0KGgo=" } }]);
    assert.equal(await read(), old);
    assert.match((await get(await save())).number, /^ABC-2026-/);
    const [s] = await as<{ logo_id: string }>(db, ADMIN, "select logo_id from public.quotation_settings");
    assert.match(s.logo_id, /^[0-9a-f]{64}$/);
  });

  test("the private link shows one quotation, without internal notes, and can be switched off", async () => {
    const { id, share_token } = await get(await save());
    assert.match(share_token, /^[a-km-np-z2-9]{12}$/);
    const shown = JSON.stringify(await call(null, "public_quotation($1)", [share_token]));
    assert.ok(shown.includes("Test Customer"));
    for (const secret of ["SECRET NOTE", "internal_notes", "enquiry_id", "created_by", "product_id", share_token])
      assert.ok(!shown.includes(secret), secret);
    assert.equal(await call(null, "public_quotation($1)", [String(id)]), null);
    assert.equal(await call(null, "public_quotation(null)"), null);
    await call(ADMIN, "set_quotation_share($1, false)", [id]);
    assert.equal(await call(null, "public_quotation($1)", [share_token]), null);
  });

  test("visitors and switched-off accounts cannot read or change anything", async () => {
    const id = await save();
    const v = check({}).values;
    for (const who of [null, SWITCHED_OFF]) {
      for (const [sql, params] of [
        ["save_quotation(null, $1)", [v]], ["set_quotation_status($1, 'sent')", [id]], ["copy_quotation($1, 'duplicate')", [id]],
        ["delete_quotation($1)", [id]], ["set_quotation_share($1, false)", [id]], ["save_quotation_settings($1)", [{}]],
      ] as const) await assert.rejects(call(who, sql, [...params]), DENIED, sql);
    }
    for (const table of ["quotations", "quotation_items", "quotation_settings", "quotation_images"]) {
      await assert.rejects(as(db, null, `select * from public.${table}`), DENIED);
      assert.equal((await as(db, SWITCHED_OFF, `select * from public.${table}`)).length, 0);
    }
    // Admins too can only change things through the functions.
    await assert.rejects(as(db, ADMIN, "update public.quotations set status = 'accepted'"), DENIED);
    await assert.rejects(call(ADMIN, "next_quotation_number('2026-01-01')"), DENIED);
  });

  test("the short link update gives older quotations a short code, once", async () => {
    const id = await save();
    const old = "ab".repeat(32);
    await db.query("update public.quotations set share_token = $1 where id = $2", [old, id]);
    const update = readFileSync(new URL("../supabase/009_short_links.sql", import.meta.url), "utf8");
    await db.exec(update);
    const { share_token } = await get(id);
    assert.match(share_token, /^[a-km-np-z2-9]{12}$/);
    assert.ok(await call(null, "public_quotation($1)", [share_token]));
    assert.equal(await call(null, "public_quotation($1)", [old]), null);
    await db.exec(update);
    assert.equal((await get(id)).share_token, share_token);
    await assert.rejects(call(ADMIN, "new_share_code()"), DENIED);
    await call(ADMIN, "delete_quotation($1)", [id]);
  });
});
