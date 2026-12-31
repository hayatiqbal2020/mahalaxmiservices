import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { addDays, amountInWords, today } from "../src/lib/gst.ts";
import type { Invoice, InvoiceInput } from "../src/lib/invoice.ts";
import { checkPayment, paymentWhatsapp, receiptView, type Payment, type PublicPayment } from "../src/lib/payment.ts";
import { checkQuotation, checkSettings } from "../src/lib/quotation.ts";
import { ADMIN, as, BUSINESS, form, line, sampleInvoice, SWITCHED_OFF, testDatabase } from "./db.ts";

const input = { amount: "50", payment_date: "2026-06-02", method: "cash", reference: "", note: "" };

describe("the payment form", () => {
  test("amounts, dates, methods and cheque numbers are checked", () => {
    const errors = (over: object, open?: number) => Object.keys(checkPayment({ ...input, ...over }, open).errors);
    assert.deepEqual(errors({}), []);
    for (const amount of ["", "0", "-5", "abc", "1.234"]) assert.deepEqual(errors({ amount }), ["amount"], amount);
    assert.deepEqual(errors({ amount: "100.01" }, 10000), ["amount"]);
    assert.deepEqual(errors({ amount: "100" }, 10000), []);
    assert.deepEqual(errors({ payment_date: addDays(today(), 1) }), ["payment_date"]);
    assert.deepEqual(errors({ payment_date: "2026-02-30" }), ["payment_date"]);
    assert.deepEqual(errors({ method: "gold" }), ["method"]);
    assert.deepEqual(errors({ method: "cheque" }), ["reference"]);
    assert.deepEqual(errors({ note: "x".repeat(1001), reference: "x".repeat(61) }), ["reference", "note"]);
    assert.equal(checkPayment({ ...input, amount: "₹1,250.5" }).values.amount, "1250.50");
  });
  test("paise in words", () => {
    assert.equal(amountInWords(1250.5), "Rupees One Thousand Two Hundred Fifty and Fifty Paise Only");
    assert.equal(amountInWords(0.05), "Rupees Zero and Five Paise Only");
    assert.equal(amountInWords(118), "Rupees One Hundred Eighteen Only");
  });
});

describe("payments in the database", () => {
  let db: PGlite;
  const call = async <T>(who: string | null, sql: string, params: unknown[] = []) => (await as<{ r: T }>(db, who, `select public.${sql} as r`, params))[0].r;
  const draft = (over: Partial<InvoiceInput> = {}) => call<number>(ADMIN, "save_invoice(null, $1)", [sampleInvoice(over).values]);
  const issue = (id: number) => call<string>(ADMIN, "issue_invoice($1, true)", [id]);
  const issued = async (over: Partial<InvoiceInput> = {}) => { const id = await draft(over); await issue(id); return id; };
  const quotation = async (over = {}, status = "accepted") => {
    const id = await call<number>(ADMIN, "save_customer_quotation(null, $1, null)", [checkQuotation(form(over), BUSINESS).values]);
    for (const s of ["sent", "accepted"].slice(0, status === "accepted" ? 2 : 1)) await call(ADMIN, "set_quotation_status($1, $2)", [id, s]);
    return id;
  };
  const pay = (target: object, over: object = {}, who: string | null = ADMIN) =>
    call<number>(who, "record_payment($1)", [{ ...checkPayment({ ...input, ...over }).values, request_key: randomUUID(), ...target }]);
  const cheque = (amount: string) => ({ amount, method: "cheque", reference: "000123" });
  const get = async (id: number) => (await as<Payment>(db, ADMIN, "select * from public.payments where id = $1", [id]))[0];
  const invoice = async (id: number) => (await as<Invoice & { balance: string }>(db, ADMIN, "select * from public.invoice_balances where id = $1", [id]))[0];
  const sums = async (id: number) => { const i = await invoice(id); return [i.paid, i.held, i.balance].map(Number); };
  const applied = async (...ids: number[]) => Promise.all(ids.map(async (id) => Number((await get(id)).applied)));
  const settle = (id: number, cleared: boolean, date: string | null = cleared ? "2026-06-05" : null) => call(ADMIN, "settle_cheque($1, $2, $3)", [id, cleared, date]);
  const reverse = (id: number, reason = "Entered by mistake", who: string | null = ADMIN) => call(who, "reverse_payment($1, $2)", [id, reason]);
  const TOO_MUCH = { code: "BL010" };
  const BLOCKED = { code: "55000" };
  const DENIED = { code: "42501" };
  before(async () => {
    db = await testDatabase();
    await call(ADMIN, "save_quotation_settings($1)", [checkSettings({ ...BUSINESS, logo_id: undefined, validity_days: "15", number_prefix: "QTN" } as never).values]);
  });
  after(() => db.close());

  test("part payments, the balance, and no payment above it", async () => { // the invoice is 118
    const id = await issued();
    assert.deepEqual(await sums(id), [0, 0, 118]);
    const first = await get(await pay({ invoice_id: id }, { amount: "50.50", method: "upi", reference: "UTR1" }));
    assert.match(first.number, /^RCT\/26-27\/\d{4}$/);
    assert.deepEqual([first.state, first.customer_name, first.business.name], ["received", "Test Customer", "Test Business"]);
    assert.deepEqual(await sums(id), [50.5, 0, 67.5]);
    await assert.rejects(pay({ invoice_id: id }, { amount: "67.51" }), TOO_MUCH);
    const second = await get(await pay({ invoice_id: id }, { amount: "67.50" }));
    assert.equal(Number(second.number.slice(-4)), Number(first.number.slice(-4)) + 1); // the refused one used no number
    assert.deepEqual(await sums(id), [118, 0, 0]);
    await assert.rejects(pay({ invoice_id: id }, { amount: "0.01" }), TOO_MUCH);
  });

  test("receipt numbers follow the financial year of the payment", async () => {
    const id = await issued();
    assert.match((await get(await pay({ invoice_id: id }, { amount: "1", payment_date: "2026-03-31" }))).number, /^RCT\/25-26\//);
    assert.match((await get(await pay({ invoice_id: id }, { amount: "1", payment_date: "2026-04-01" }))).number, /^RCT\/26-27\//);
  });

  test("sending the same payment again saves it once", async () => {
    const id = await issued();
    const key = { invoice_id: id, request_key: randomUUID() };
    const first = await pay(key, { amount: "118" });
    assert.equal(await pay(key, { amount: "118" }), first); // even though nothing is left to pay
    assert.deepEqual(await sums(id), [118, 0, 0]);
    await assert.rejects(pay(key, { amount: "20" }), { code: "BL012" });
  });

  test("a cheque counts only when it is cleared, but its amount is kept free", async () => {
    const id = await issued();
    const c = await pay({ invoice_id: id }, cheque("100"));
    assert.deepEqual([(await get(c)).state, await sums(id)], ["pending", [0, 100, 118]]);
    await assert.rejects(pay({ invoice_id: id }, { amount: "19" }), TOO_MUCH);
    await assert.rejects(settle(c, true, "2026-06-01"), { code: "BL011" }); // before it was received
    await assert.rejects(settle(c, true, addDays(today(), 1)), { code: "BL011" });
    await settle(c, true);
    assert.deepEqual([(await get(c)).state, await sums(id)], ["received", [100, 0, 18]]);
    await assert.rejects(settle(c, false), BLOCKED);
  });

  test("a bounced cheque makes the amount due again", async () => {
    const id = await issued();
    const c = await pay({ invoice_id: id }, cheque("118"));
    await settle(c, false);
    assert.deepEqual([(await get(c)).state, await sums(id)], ["bounced", [0, 0, 118]]);
    for (const again of [settle(c, true), reverse(c)]) await assert.rejects(again, BLOCKED);
    await pay({ invoice_id: id }, { amount: "118" });
  });

  test("a payment is reversed with a reason, once, and never deleted", async () => {
    const id = await issued();
    const p = await pay({ invoice_id: id }, { amount: "118" });
    for (const reason of ["", "  ", "x".repeat(301)]) await assert.rejects(reverse(p, reason), { code: "22023" });
    await reverse(p);
    assert.deepEqual([(await get(p)).state, await sums(id)], ["reversed", [0, 0, 118]]);
    await assert.rejects(reverse(p), BLOCKED);
    const log = await as<{ action: string; reason: string; user_name: string }>(db, ADMIN, "select action, reason, user_name from public.activity_log where document = 'payment' and document_id = $1 order by id", [p]);
    assert.deepEqual(log.map((l) => [l.action, l.reason]), [["recorded", ""], ["reversed", "Entered by mistake"]]);
    assert.ok(log.every((l) => l.user_name));
    await assert.rejects(as(db, ADMIN, "delete from public.payments where id = $1", [p]), DENIED);
    await assert.rejects(as(db, ADMIN, "update public.payments set amount = 1 where id = $1", [p]), DENIED);
  });

  test("only issued invoices and accepted quotations take money", async () => {
    await assert.rejects(pay({ invoice_id: await draft() }), BLOCKED);
    await assert.rejects(pay({ quotation_id: await quotation({}, "sent") }), BLOCKED);
    await assert.rejects(pay({}), { code: "22023" });
    await assert.rejects(pay({ invoice_id: 1, quotation_id: 1 }), { code: "22023" });
    await assert.rejects(pay({ invoice_id: 999999 }), { code: "P0002" });
    const id = await issued();
    await assert.rejects(call(ADMIN, "record_payment($1)", [{ ...input, invoice_id: id, request_key: randomUUID(), payment_date: addDays(today(), 1) }]), { code: "BL011" });
    await assert.rejects(call(ADMIN, "record_payment($1)", [{ ...input, invoice_id: id, request_key: randomUUID(), amount: "-5" }]), { code: "23514" });
  });

  test("an advance is used when the quotation's invoice is issued", async () => {
    const q = await quotation({ customer_name: "Advance Person" });
    const inv = await draft({ quotation_id: q, customer_name: "Advance Person" }); // made before the advance, without a customer
    const a = await pay({ quotation_id: q }, { amount: "40" });
    await assert.rejects(pay({ quotation_id: q }, { amount: "78.01" }), TOO_MUCH);
    const c = await pay({ quotation_id: q }, cheque("30"));
    const before = await get(a);
    assert.deepEqual([before.invoice_id, Number(before.applied)], [null, 0]);
    await issue(inv);
    const [after, bill] = [await get(a), await invoice(inv)];
    assert.deepEqual([after.invoice_id, after.invoice_number], [inv, bill.number]);
    assert.deepEqual([after.customer_id, before.customer_id], [bill.customer_id, bill.customer_id]); // one customer, not two
    assert.deepEqual(await sums(inv), [40, 30, 78]);
    await assert.rejects(pay({ quotation_id: q }, { amount: "1" }), { code: "BL013" });
    await settle(c, false);
    assert.deepEqual(await sums(inv), [40, 0, 78]);
  });

  test("an advance above the invoice is left over, and fills up when room appears", async () => {
    const q = await quotation({ items: [line({ quantity: "2" })] }); // 236
    const cash = await pay({ quotation_id: q }, { amount: "100" });
    const late = await pay({ quotation_id: q }, cheque("50"));
    const more = await pay({ quotation_id: q }, { amount: "60" });
    const inv = await issued({ quotation_id: q }); // the invoice is only 118
    assert.deepEqual(await applied(cash, late, more), [100, 0, 18]); // received money first
    assert.deepEqual([(await get(more)), (await get(late))].map((p) => Number(p.amount) - Number(p.applied)), [42, 50]);
    assert.deepEqual(await sums(inv), [118, 50, 0]);
    assert.equal(Number((await invoice(inv)).refundable), 42); // the cheque is not cleared yet
    await reverse(cash);
    assert.deepEqual(await applied(cash, late, more), [0, 50, 60]);
    assert.deepEqual(await sums(inv), [60, 50, 58]);
  });

  test("a bounced or reversed advance is not used", async () => {
    const q = await quotation();
    await settle(await pay({ quotation_id: q }, cheque("118")), false);
    await reverse(await pay({ quotation_id: q }, { amount: "118" }));
    assert.deepEqual(await sums(await issued({ quotation_id: q })), [0, 0, 118]);
  });

  test("an advance follows the customer of its quotation", async () => {
    const q = await quotation();
    const p = await pay({ quotation_id: q });
    await assert.rejects(call(ADMIN, "link_quotation($1, null)", [q]), { code: "BL014" });
    const [{ id }] = await as<{ id: number }>(db, ADMIN, "insert into public.customers (name, state) values ('Right One', 'Jharkhand') returning id");
    await call(ADMIN, "link_quotation($1, $2)", [q, id]);
    assert.equal((await get(p)).customer_id, id);
  });

  test("recording a payment changes nothing else on the invoice", async () => {
    const id = await issued();
    const read = async () => (await as<object>(db, ADMIN, "select * from public.invoices where id = $1", [id]))[0];
    const old = await read();
    await reverse(await pay({ invoice_id: id }));
    assert.deepEqual(await read(), old);
  });

  test("only active admins can see or change payments", async () => {
    const id = await issued();
    const p = await pay({ invoice_id: id });
    for (const who of [null, SWITCHED_OFF]) {
      await assert.rejects(pay({ invoice_id: id }, {}, who), DENIED);
      await assert.rejects(reverse(p, "not allowed", who), DENIED);
      await assert.rejects(call(who, "settle_cheque($1, true, '2026-06-05')", [p]), DENIED);
      await assert.rejects(call(who, "set_payment_share($1, false)", [p]), DENIED);
    }
    for (const table of ["payments", "invoice_balances"]) {
      await assert.rejects(as(db, null, `select * from public.${table}`), DENIED);
      assert.deepEqual(await as(db, SWITCHED_OFF, `select * from public.${table}`), []);
    }
    for (const fn of [`use_advances(${id})`, `lock_payment(${p})`, `invoice_open_amount(${id})`]) await assert.rejects(call(ADMIN, fn), DENIED);
  });

  test("the receipt link shows one receipt and no internal note; the invoice link shows what is paid", async () => {
    const id = await issued();
    const p = await get(await pay({ invoice_id: id }, { note: "SECRET NOTE" }));
    const open = (token: string) => call<{ payment: PublicPayment } | null>(null, "public_payment($1)", [token]);
    const shown = await open(p.share_token);
    assert.equal(shown?.payment.number, p.number);
    for (const hidden of ["SECRET", "customer_id", "request_key", "share_token", "invoice_id"]) assert.ok(!JSON.stringify(shown).includes(hidden), hidden);
    const { share_token } = await invoice(id);
    const paid = async () => Number(await call(null, "public_invoice_paid($1)", [share_token]));
    await pay({ invoice_id: id }, cheque("20"));
    assert.equal(await paid(), 50); // not the waiting cheque
    await call(ADMIN, "set_payment_share($1, false)", [p.id]);
    assert.equal(await open(p.share_token), null);
    await call(ADMIN, "set_invoice_share($1, false)", [id]);
    assert.equal(await paid(), 0);
  });

  test("what a receipt and its WhatsApp message say", async () => {
    const id = await issued();
    const p = await get(await pay({ invoice_id: id }, { ...cheque("50"), note: "SECRET NOTE" }));
    const view = receiptView(p);
    assert.match(view.note, /only after the cheque is cleared/);
    assert.ok(!JSON.stringify(view).includes("SECRET"));
    const read = (q: Payment, balance: number | null) => new URL(paymentWhatsapp(q, balance, "https://x.in/r/abc")).searchParams.get("text") ?? "";
    assert.match(read(p, 118), /received your cheque[\s\S]*counted when the cheque is cleared/);
    const done = { ...p, state: "received" } as Payment;
    for (const part of [p.number, "₹50.00", "000123", "Balance left:* ₹68.00", "https://x.in/r/abc"]) assert.ok(read(done, 68).includes(part), part);
    assert.match(read(done, 0), /fully paid/);
    assert.ok(!/Balance|fully/.test(read(done, null)));
    assert.deepEqual((["bounced", "reversed"] as const).map((state) => receiptView({ ...p, state }).stamp), ["CHEQUE BOUNCED", "REVERSED"]);
  });
});
