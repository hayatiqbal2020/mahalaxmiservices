import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { checkCredit, creditLines, creditView, creditWhatsapp, type CreditInput, type CreditItem, type CreditNote } from "../src/lib/credit.ts";
import { addDays, documentTable, paise, today } from "../src/lib/gst.ts";
import { invoiceStatus, invoiceView, type GstType, type Invoice, type InvoiceInput, type InvoiceItem } from "../src/lib/invoice.ts";
import { checkPayment } from "../src/lib/payment.ts";
import { checkQuotation, checkSettings } from "../src/lib/quotation.ts";
import { ADMIN, as, BUSINESS, form, line, sampleInvoice, SWITCHED_OFF, testDatabase } from "./db.ts";

type Saved = Invoice & { balance: number };
type Item = InvoiceItem & { id: number };

describe("credit notes, refunds and cancelling", () => {
  let db: PGlite;
  const call = async <T>(who: string | null, sql: string, params: unknown[] = []) => (await as<{ r: T }>(db, who, `select public.${sql} as r`, params))[0].r;
  const rows = async <T>(sql: string, params: unknown[] = []) => (await as<{ j: T }>(db, ADMIN, `select to_jsonb(x) as j from (${sql}) x`, params)).map((r) => r.j);
  const issued = async (over: Partial<InvoiceInput> = {}, type: GstType = "regular") => {
    const id = await call<number>(ADMIN, "save_invoice(null, $1)", [sampleInvoice(over, type).values]);
    await call(ADMIN, "issue_invoice($1, true)", [id]);
    return id;
  };
  const invoice = async (id: number) => (await rows<Saved>("select * from public.invoice_balances where id = $1", [id]))[0];
  const money = async (id: number) => { const i = await invoice(id); return { credited: i.credited, paid: i.paid, balance: i.balance, refundable: i.refundable }; };
  const linesOf = async (id: number) => {
    const inv = await invoice(id);
    const items = await rows<Item>("select * from public.invoice_items where invoice_id = $1 order by sort_order", [id]);
    return { inv, lines: creditLines(inv, items, await rows<CreditItem>("select * from public.credit_note_items where invoice_id = $1", [id])) };
  };
  // `lines` are what is typed: by position, or "transport" / "fitting".
  const check = async (id: number, lines: Record<string, string>, over: Partial<CreditInput> = {}) => {
    const { inv, lines: all } = await linesOf(id);
    const typed = Object.fromEntries(Object.entries(lines).map(([k, v]) => [/^\d$/.test(k) ? all[Number(k)].key : k, v]));
    return checkCredit({ kind: "return", credit_date: "2026-06-05", reason: "Returned by customer", lines: typed, ...over }, inv, all);
  };
  const send = (values: object, who: string | null = ADMIN) => call<number>(who, "create_credit_note($1)", [{ request_key: randomUUID(), ...values }]);
  const credit = async (id: number, lines: Record<string, string>, over: Partial<CreditInput> = {}) => {
    const { errors, values } = await check(id, lines, over);
    assert.deepEqual(errors, {});
    return send(values);
  };
  const note = async (id: number) => (await rows<CreditNote>("select * from public.credit_notes where id = $1", [id]))[0];
  const pay = (id: number, amount: string, over: object = {}) =>
    call<number>(ADMIN, "record_payment($1)", [{ ...checkPayment({ amount, payment_date: "2026-06-02", method: "cash" }).values, invoice_id: id, request_key: randomUUID(), ...over }]);
  const refund = (id: number, amount: string, over: object = {}, who: string | null = ADMIN) =>
    call<number>(who, "record_refund($1)", [{ ...checkPayment({ amount, payment_date: "2026-06-06", method: "upi" }).values, invoice_id: id, request_key: randomUUID(), ...over }]);
  const cancel = (id: number, reason = "Wrong customer", who: string | null = ADMIN) => call(who, "cancel_invoice($1, $2)", [id, reason]);
  const price = { kind: "price", reason: "Price was wrong" };
  const I = (over = {}) => line({ hsn_sac: "8424", ...over });
  const mixed: Partial<InvoiceInput> = {
    discount_value: "7.5", transport_amount: "199.99", transport_gst: "18", transport_hsn: "996511",
    items: [I({ quantity: "3", rate: "1450.55" }), I({ quantity: "7", rate: "33.33", gst_percent: "12" }), I({ quantity: "2.5", rate: "99.95", gst_percent: "5", unit: "Kg" })],
  };
  const BLOCKED = { code: "55000" };
  const TOO_MUCH = { code: "BL024" };
  const DENIED = { code: "42501" };
  before(async () => {
    db = await testDatabase();
    await call(ADMIN, "save_quotation_settings($1)", [checkSettings({ ...BUSINESS, logo_id: undefined, validity_days: "15", number_prefix: "QTN" } as never).values]);
  });
  after(() => db.close());

  test("returned items use the original rate, discount and GST", async () => {
    const id = await issued({ discount_value: "10", items: [I({ quantity: "4", rate: "100" })] }); // 360 + 64.80 = 424.80 -> 425
    const n = await note(await credit(id, { 0: "1" }));
    assert.match(n.number, /^CN\/26-27\/\d{4}$/);
    assert.deepEqual([n.taxable_total, n.cgst, n.sgst, n.igst, n.round_off, n.grand_total], [90, 8.1, 8.1, 0, 0, 106.2]);
    assert.deepEqual([n.invoice_number, n.invoice_date], [(await invoice(id)).number, "2026-06-01"]);
    assert.deepEqual(await money(id), { credited: 106.2, paid: 0, balance: 318.8, refundable: 0 });
  });

  test("another state gets IGST; without GST there is none", async () => {
    const igst = await note(await credit(await issued({ place_of_supply: "Bihar" }), { 0: "1" }));
    assert.deepEqual([igst.cgst, igst.igst, igst.grand_total], [0, 18, 118]);
    await db.query("update public.billing_settings set gst_type = 'composition'");
    const none = await note(await credit(await issued({}, "composition"), { 0: "1" }));
    await db.query("update public.billing_settings set gst_type = 'regular'");
    assert.deepEqual([none.gst_type, none.cgst, none.igst, none.grand_total], ["composition", 0, 0, 100]);
  });

  test("crediting in any number of steps ends at exactly the invoice total", async () => {
    for (const steps of [
      [{ 0: "3", 1: "7", 2: "2.5", transport: "199.99" }],
      [{ 0: "1" }, { 1: "3", 2: "0.7" }, { 0: "1", 1: "1", transport: "50" }, { 0: "1", 1: "3", 2: "1.8", transport: "149.99" }],
    ] as Record<string, string>[][]) {
      const id = await issued(mixed);
      for (const step of steps) await credit(id, step);
      const inv = await invoice(id);
      assert.deepEqual([inv.credited, inv.balance, invoiceStatus(inv).value], [inv.grand_total, 0, "credited"]);
      const [sums] = await rows<Record<string, number>>("select sum(cgst) cgst, sum(sgst) sgst, sum(taxable_total) taxable, sum(round_off) round from public.credit_notes where invoice_id = $1", [id]);
      assert.deepEqual([sums.cgst, sums.sgst, sums.taxable, sums.round], [inv.cgst, inv.sgst, inv.taxable_total, inv.round_off]);
      assert.deepEqual(Object.keys((await check(id, { 0: "1" })).errors).length, 1);
    }
  });

  test("a price correction, and then returning the same items", async () => {
    const id = await issued({ items: [I({ quantity: "2" })] }); // 200 + 36
    const first = await note(await credit(id, { 0: "50" }, price));
    assert.deepEqual([first.taxable_total, first.grand_total], [50, 59]);
    const back = await check(id, { 0: "1" });
    assert.equal(back.values.taxable_total, "75.00"); // half of what is left
    await credit(id, { 0: "2" });
    assert.equal((await invoice(id)).credited, 236);
  });

  test("never more than was invoiced", async () => {
    const id = await issued({ items: [I({ quantity: "4" })] });
    await credit(id, { 0: "3" });
    assert.deepEqual(Object.keys((await check(id, { 0: "2" })).errors), [(await linesOf(id)).lines[0].key]);
    assert.deepEqual(Object.keys((await check(id, { 0: "100.01" }, price)).errors), [(await linesOf(id)).lines[0].key]);
    // The same limits again in the database, whatever the server sends.
    const { values } = await check(id, { 0: "1" });
    const item = values.items[0];
    await assert.rejects(send({ ...values, items: [{ ...item, quantity: "2" }] }), TOO_MUCH);
    await assert.rejects(send({ ...values, taxable_total: "200", grand_total: "218", items: [{ ...item, taxable_amount: "200" }] }), TOO_MUCH);
    await assert.rejects(send({ ...values, items: [item, item] }), TOO_MUCH);
    await assert.rejects(send({ ...values, items: [] }), { code: "23514" });
    await assert.rejects(send({ ...values, grand_total: "117.99" }), { code: "23514" });
    await assert.rejects(send({ ...values, before: "0.00" }), { code: "BL020" });
    const other = (await linesOf(await issued())).lines[0].id;
    await assert.rejects(send({ ...values, items: [{ ...item, invoice_item_id: other }] }), { code: "P0002" });
    assert.equal((await rows("select 1 from public.credit_notes where invoice_id = $1", [id])).length, 1);
  });

  test("a reason, a type, a sensible date and something to credit are needed", async () => {
    const id = await issued();
    const errors = async (lines: Record<string, string>, over = {}) => Object.keys((await check(id, lines, over)).errors);
    assert.deepEqual(await errors({ 0: "1" }, { reason: " x " }), ["reason"]);
    assert.deepEqual(await errors({ 0: "1" }, { kind: "gift" }), ["kind"]);
    assert.deepEqual(await errors({ 0: "1" }, { credit_date: "2026-05-31" }), ["credit_date"]);
    assert.deepEqual(await errors({ 0: "1" }, { credit_date: addDays(today(), 1) }), ["credit_date"]);
    assert.deepEqual(await errors({}), ["lines"]);
    assert.equal((await errors({ 0: "abc" })).length, 1);
    const { values } = await check(id, { 0: "1" });
    await assert.rejects(send({ ...values, credit_date: "2026-05-31" }), { code: "BL011" });
    await assert.rejects(send({ ...values, reason: "  " }), { code: "23514" });
  });

  test("sending it twice makes one credit note", async () => {
    const id = await issued({ items: [I({ quantity: "2" })] });
    const { values } = await check(id, { 0: "1" });
    const request_key = randomUUID();
    assert.equal(await send({ ...values, request_key }), await send({ ...values, request_key }));
    assert.equal((await invoice(id)).credited, 118);
  });

  test("only issued invoices can be credited", async () => {
    const draft = await call<number>(ADMIN, "save_invoice(null, $1)", [sampleInvoice().values]);
    await assert.rejects(send((await check(draft, { 0: "1" })).values), BLOCKED);
    const id = await issued();
    const { values } = await check(id, { 0: "1" });
    await cancel(id);
    await assert.rejects(send(values), BLOCKED);
  });

  test("credit lowers the balance; what was paid above it can be refunded", async () => {
    const id = await issued({ items: [I({ quantity: "2" })] }); // 236
    await pay(id, "200");
    await credit(id, { 0: "1" }); // 118
    assert.deepEqual(await money(id), { credited: 118, paid: 118, balance: 0, refundable: 82 });
    await assert.rejects(pay(id, "1"), { code: "BL010" });
    await assert.rejects(refund(id, "82.01"), { code: "BL025" });
    await assert.rejects(refund(id, "10", { payment_date: addDays(today(), 1) }), { code: "BL011" });
    const r = await refund(id, "50");
    assert.deepEqual(await money(id), { credited: 118, paid: 118, balance: 0, refundable: 32 });
    await call(ADMIN, "reverse_refund($1, $2)", [r, "Not sent"]);
    await assert.rejects(call(ADMIN, "reverse_refund($1, $2)", [r, "Again"]), BLOCKED);
    const key = { request_key: randomUUID() };
    assert.equal(await refund(id, "82", key), await refund(id, "82", key));
    assert.deepEqual(await money(id), { credited: 118, paid: 118, balance: 0, refundable: 0 });
    const log = await rows<{ action: string; reason: string }>("select action, reason from public.activity_log where document = 'refund' and document_id = $1 order by id", [r]);
    assert.deepEqual(log, [{ action: "recorded", reason: "" }, { action: "reversed", reason: "Not sent" }]);
  });

  test("part of the balance is credited, the rest can still be paid", async () => {
    const id = await issued({ items: [I({ quantity: "2" })] });
    await pay(id, "100");
    await credit(id, { 0: "1" });
    assert.deepEqual(await money(id), { credited: 118, paid: 100, balance: 18, refundable: 0 });
    await assert.rejects(refund(id, "1"), { code: "BL025" });
    await pay(id, "18");
    assert.equal((await invoice(id)).balance, 0);
  });

  test("a payment that was refunded cannot be reversed first", async () => {
    const id = await issued();
    const p = await pay(id, "118");
    await credit(id, { 0: "1" });
    const r = await refund(id, "118");
    await assert.rejects(call(ADMIN, "reverse_payment($1, $2)", [p, "Mistake"]), { code: "BL023" });
    await call(ADMIN, "reverse_refund($1, $2)", [r, "Mistake"]);
    await call(ADMIN, "reverse_payment($1, $2)", [p, "Mistake"]);
    assert.deepEqual(await money(id), { credited: 118, paid: 0, balance: 0, refundable: 0 });
  });

  test("the part of an advance that is not needed can be refunded", async () => {
    const q = await call<number>(ADMIN, "save_customer_quotation(null, $1, null)", [checkQuotation(form({ items: [line({ quantity: "2" })] }), BUSINESS).values]);
    for (const s of ["sent", "accepted"]) await call(ADMIN, "set_quotation_status($1, $2)", [q, s]);
    await call(ADMIN, "record_payment($1)", [{ ...checkPayment({ amount: "200", payment_date: "2026-06-02", method: "cash" }).values, quotation_id: q, request_key: randomUUID() }]);
    const id = await issued({ quotation_id: q }); // 118
    assert.deepEqual(await money(id), { credited: 0, paid: 118, balance: 0, refundable: 82 });
    await refund(id, "82");
    assert.equal((await invoice(id)).refundable, 0);
  });

  test("cancelling keeps the number and needs a reason", async () => {
    const id = await issued();
    const { number } = await invoice(id);
    for (const reason of ["", " a ", "x".repeat(301)]) await assert.rejects(cancel(id, reason), { code: "22023" });
    await cancel(id);
    const inv = await invoice(id);
    assert.deepEqual([inv.status, inv.number, inv.balance, invoiceView(inv).stamp], ["cancelled", number, 0, "CANCELLED"]);
    await assert.rejects(cancel(id), BLOCKED);
    await assert.rejects(pay(id, "10"), BLOCKED);
    const log = await rows<{ action: string; reason: string }>("select action, reason from public.activity_log where document = 'invoice' and document_id = $1 order by id", [id]);
    assert.deepEqual(log.at(-1), { action: "cancelled", reason: "Wrong customer" });
    assert.notEqual((await invoice(await issued())).number, number); // never used again
  });

  test("payments, waiting cheques and credit notes block cancelling", async () => {
    const id = await issued();
    const cheque = await pay(id, "50", { method: "cheque", reference: "123" });
    await assert.rejects(cancel(id), { code: "BL021" });
    await call(ADMIN, "settle_cheque($1, false)", [cheque]);
    const cash = await pay(id, "50");
    await assert.rejects(cancel(id), { code: "BL021" });
    await call(ADMIN, "reverse_payment($1, $2)", [cash, "Mistake"]);
    await cancel(id); // only bounced and reversed ones are left
    const other = await issued();
    await credit(other, { 0: "1" });
    await assert.rejects(cancel(other), { code: "BL022" });
  });

  test("a cancelled invoice frees its quotation", async () => {
    const q = await call<number>(ADMIN, "save_customer_quotation(null, $1, null)", [checkQuotation(form(), BUSINESS).values]);
    for (const s of ["sent", "accepted"]) await call(ADMIN, "set_quotation_status($1, $2)", [q, s]);
    const id = await issued({ quotation_id: q });
    await assert.rejects(issued({ quotation_id: q }), { code: "23505" });
    await cancel(id);
    await issued({ quotation_id: q });
  });

  test("a credit note never changes the invoice and cannot be changed itself", async () => {
    const id = await issued();
    const read = () => rows("select * from public.invoices where id = $1", [id]);
    const old = await read();
    const n = await credit(id, { 0: "1" });
    assert.deepEqual(await read(), old);
    for (const sql of ["update public.credit_notes set reason = 'other' where id = $1", "delete from public.credit_notes where id = $1", "delete from public.credit_note_items where credit_note_id = $1"])
      await assert.rejects(as(db, ADMIN, sql, [n]), DENIED);
  });

  test("only active admins; the private link shows one credit note without internal data", async () => {
    const id = await issued({ items: [I({ quantity: "2" })] });
    const { values } = await check(id, { 0: "1" });
    const n = await note(await credit(id, { 0: "1" }));
    for (const who of [null, SWITCHED_OFF]) {
      await assert.rejects(send({ ...values, before: "118.00" }, who), DENIED);
      await assert.rejects(refund(id, "1", {}, who), DENIED);
      await assert.rejects(cancel(id, "no no", who), DENIED);
      await assert.rejects(call(who, "reverse_refund(1, 'no no')"), DENIED);
      await assert.rejects(call(who, "set_credit_note_share($1, false)", [n.id]), DENIED);
    }
    for (const t of ["credit_notes", "credit_note_items", "refunds"]) {
      await assert.rejects(as(db, null, `select * from public.${t}`), DENIED);
      assert.deepEqual(await as(db, SWITCHED_OFF, `select * from public.${t}`), []);
    }
    const open = () => call<object | null>(null, "public_credit_note($1)", [n.share_token]);
    const shown = JSON.stringify(await open());
    assert.ok(shown.includes(n.number) && shown.includes("Test item"));
    for (const hidden of ["customer_id", "invoice_id", "request_key", "share_token", "invoice_item_id"]) assert.ok(!shown.includes(hidden), hidden);
    await call(ADMIN, "set_credit_note_share($1, false)", [n.id]);
    assert.equal(await open(), null);
    const { share_token } = await invoice(id);
    assert.deepEqual(await call(null, "public_invoice_money($1)", [share_token]), { paid: 0, credited: 118 });
  });

  test("what the credit note and its message say", async () => {
    const id = await issued({ items: [I({ quantity: "2" })], discount_value: "10" });
    const n = await note(await credit(id, { 0: "30" }, price));
    const items = await rows<CreditItem>("select * from public.credit_note_items where credit_note_id = $1", [n.id]);
    const view = creditView(n);
    assert.deepEqual([view.title, view.dates[1][1], view.side[0][1]], ["CREDIT NOTE", n.invoice_number, "Price correction: Price was wrong"]);
    const table = documentTable(view.amounts, items);
    assert.deepEqual([table.rows[0].quantity, table.rows[0].rate, table.discount, table.taxable, table.amount], [null, null, 0, 3000, paise(n.grand_total)]);
    const text = new URL(creditWhatsapp(n, 50, "https://x.in/c/abc")).searchParams.get("text") ?? "";
    for (const part of [n.number, n.invoice_number, "₹35.40", "Balance left:* ₹50.00", "https://x.in/c/abc"]) assert.ok(text.includes(part), part);
  });
});
