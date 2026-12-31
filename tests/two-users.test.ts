import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import EmbeddedPostgres from "embedded-postgres";
import { checkQuotation } from "../src/lib/quotation.ts";
import { ADMIN, BUSINESS, form, line, sampleInvoice, setUp } from "./db.ts";

// The in-memory database of the other tests has one connection. Two people
// working at the same moment need a real server: a throwaway one on this
// computer, removed afterwards.
const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); });
});

describe("two people at the same moment", () => {
  type Client = ReturnType<EmbeddedPostgres["getPgClient"]>;
  let pg: EmbeddedPostgres;
  let a: Client;
  let b: Client;
  const folder = mkdtempSync(join(tmpdir(), "mahalaxmi-test-"));
  const one = async <T>(who: Client, sql: string, params: unknown[] = []) => (await who.query(`select public.${sql} as r`, params)).rows[0].r as T;
  const draft = (who: Client, over = {}) => one<string>(who, "save_invoice(null, $1)", [JSON.stringify(sampleInvoice(over).values)]);

  before(async () => {
    pg = new EmbeddedPostgres({ databaseDir: join(folder, "db"), port: await freePort(), persistent: false, onLog: () => {}, onError: () => {} });
    await pg.initialise();
    await pg.start();
    [a, b] = [pg.getPgClient(), pg.getPgClient()];
    await Promise.all([a.connect(), b.connect()]);
    await setUp((s) => a.query(s));
    await a.query("update public.quotation_settings set state = $1, gstin = $2", [BUSINESS.state, BUSINESS.gstin]);
    for (const c of [a, b]) {
      await c.query("select set_config('test.uid', $1, false)", [ADMIN]);
      await c.query("set role authenticated");
    }
  });
  after(async () => {
    await Promise.allSettled([a?.end(), b?.end()]);
    await pg?.stop();
    rmSync(folder, { recursive: true, force: true });
  });

  test("issuing together gives every invoice its own number, without gaps", async () => {
    const mine = await Promise.all(Array.from({ length: 20 }, () => draft(a)));
    const theirs = await Promise.all(Array.from({ length: 20 }, () => draft(b)));
    const run = async (who: Client, ids: string[]) => {
      const got: string[] = [];
      for (const id of ids) got.push(await one<string>(who, "issue_invoice($1)", [id]));
      return got;
    };
    const numbers = (await Promise.all([run(a, mine), run(b, theirs)])).flat().sort();
    assert.deepEqual(numbers, Array.from({ length: 40 }, (_, i) => `INV/26-27/${String(i + 1).padStart(4, "0")}`));
  });

  test("the second person waits; if the first one fails, the number is not lost", async () => {
    const [x, y] = [await draft(a), await draft(b)];
    await a.query("begin");
    const taken = await one<string>(a, "issue_invoice($1)", [x]);
    let done = false;
    const waiting = one<string>(b, "issue_invoice($1)", [y]).then((n) => { done = true; return n; });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(done, false);
    await a.query("rollback");
    assert.equal(await waiting, taken);
  });

  test("the same draft cannot be issued twice", async () => {
    const id = await draft(a);
    const results = await Promise.allSettled([a, b].map((who) => one<string>(who, "issue_invoice($1)", [id])));
    assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  });

  test("the first number cannot change while an invoice is being issued", async () => {
    const id = await draft(a, { invoice_date: "2025-06-01", due_date: "2025-06-01" });
    await a.query("begin");
    assert.equal(await one<string>(a, "issue_invoice($1)", [id]), "INV/25-26/0001");
    const waiting = one(b, "set_first_invoice_number('25-26', 50)");
    const refused = assert.rejects(waiting, { code: "55000" });
    await a.query("commit");
    await refused;
  });

  const pay = (who: Client, target: object, amount: string, key: string = randomUUID()) =>
    one<string>(who, "record_payment($1)", [JSON.stringify({ request_key: key, amount, payment_date: "2026-06-02", method: "cash", reference: "", note: "", ...target })]);

  test("two payments together cannot be more than the balance", async () => {
    const id = await draft(a);
    await one(a, "issue_invoice($1, true)", [id]);
    const results = await Promise.allSettled([a, b].map((who) => pay(who, { invoice_id: id }, "100")));
    assert.deepEqual(results.map((r) => (r.status === "rejected" ? r.reason.code : "saved")).sort(), ["BL010", "saved"]);
  });

  test("the same payment sent twice at once is saved once", async () => {
    const id = await draft(a);
    await one(a, "issue_invoice($1, true)", [id]);
    const key = randomUUID();
    const [x, y] = await Promise.all([a, b].map((who) => pay(who, { invoice_id: id }, "10", key)));
    assert.equal(x, y);
  });

  test("an advance saved while the invoice is being issued is never lost", async () => {
    const q = await one<string>(a, "save_customer_quotation(null, $1, null)", [JSON.stringify(checkQuotation(form({ customer_name: "Advance Person", items: [line()] }), BUSINESS).values)]);
    for (const status of ["sent", "accepted"]) await one(a, "set_quotation_status($1, $2)", [q, status]);
    const id = await draft(a, { quotation_id: Number(q) });
    await a.query("begin");
    await one(a, "issue_invoice($1, true)", [id]);
    const waiting = pay(b, { quotation_id: Number(q) }, "50");
    const refused = assert.rejects(waiting, { code: "BL013" });
    await a.query("commit");
    await refused;
  });

  test("two credit notes, or a refund twice, at the same moment", async () => {
    const id = await draft(a);
    await one(a, "issue_invoice($1, true)", [id]);
    await pay(a, { invoice_id: id }, "118");
    const [{ id: item }] = (await a.query("select id from public.invoice_items where invoice_id = $1", [id])).rows;
    const credit = (who: Client) => one<string>(who, "create_credit_note($1)", [JSON.stringify({
      request_key: randomUUID(), invoice_id: id, kind: "price", credit_date: "2026-06-03", reason: "Agreed price", before: "0.00",
      taxable_total: "60", cgst: "5.40", sgst: "5.40", igst: "0", round_off: "0", grand_total: "70.80",
      items: [{ source: "item", invoice_item_id: item, quantity: null, taxable_amount: "60", tax_amount: "10.80" }],
    })]);
    const codes = (results: PromiseSettledResult<unknown>[]) => results.map((r) => (r.status === "rejected" ? r.reason.code : "saved")).sort();
    assert.deepEqual(codes(await Promise.allSettled([credit(a), credit(b)])), ["BL020", "saved"]);
    const refund = (who: Client) => one(who, "record_refund($1)", [JSON.stringify({ request_key: randomUUID(), invoice_id: id, amount: "70.80", payment_date: "2026-06-04", method: "cash", reference: "", note: "" })]);
    assert.deepEqual(codes(await Promise.allSettled([refund(a), refund(b)])), ["BL025", "saved"]);
  });
});
