import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { formatRupees, fromPaise, toPaise } from "../src/lib/money.ts";
import { checkProduct, matchItems, productListHref, readProductQuery, searchFilters } from "../src/lib/product.ts";
import { ADMIN, as, sampleQuotation, SWITCHED_OFF, testDatabase } from "./db.ts";

const good = {
  type: "product", category: "Extinguisher", name: "Test item", size: "6 kg", unit: "Nos",
  hsn_sac: "", default_rate: "100", gst_percent: "", description: "",
};

describe("money", () => {
  test("reads and writes exact paise", () => {
    assert.equal(toPaise("1,250.5"), 125050);
    assert.equal(toPaise(1250.05), 125005);
    assert.equal(toPaise("0"), 0);
    for (const bad of ["", "-1", "1.234", "abc", "1e5", "."]) assert.equal(toPaise(bad), null, bad);
    assert.equal(fromPaise(125005), "1250.05");
  });
  test("uses Indian commas", () => {
    assert.equal(formatRupees(12500000), "₹1,25,000.00");
    assert.equal(formatRupees(99999), "₹999.99");
    assert.equal(formatRupees(100000), "₹1,000.00");
    assert.equal(formatRupees(1234567890), "₹1,23,45,678.90");
  });
});

describe("product checks", () => {
  test("accepts good values and tidies spaces", () => {
    const { errors, values } = checkProduct({ ...good, name: "  ABC   type ", default_rate: "1,250.5", gst_percent: "5 %" });
    assert.deepEqual(errors, {});
    assert.equal(values.name, "ABC type");
    assert.equal(values.default_rate, "1250.50");
    assert.equal(values.gst_percent, "5.00");
    assert.equal(values.hsn_sac, null);
  });
  test("a rate of 0 is allowed, an empty or negative one is not", () => {
    assert.equal(checkProduct({ ...good, default_rate: "0" }).errors.default_rate, undefined);
    assert.ok(checkProduct({ ...good, default_rate: "" }).errors.default_rate);
    assert.ok(checkProduct({ ...good, default_rate: "-5" }).errors.default_rate);
  });
  test("the item picker finds every typed word in the name, size or category", () => {
    const items = [["ABC Fire Extinguisher", "6 kg", "Extinguisher"], ["ABC Fire Extinguisher", "4 kg", "Extinguisher"], ["Refill", "6 kg", "Refilling"]]
      .map(([name, size, category]) => ({ name, size, category }));
    const count = (q: string) => matchItems(items, q).length;
    assert.deepEqual(["", " abc  6 ", "6 KG", "refilling", "abc 9", "%"].map(count), [3, 1, 2, 1, 0, 0]);
  });
  test("the wholesale price is optional", () => {
    assert.equal(checkProduct(good).values.wholesale_price, null);
    assert.equal(checkProduct({ ...good, wholesale_price: "0" }).values.wholesale_price, "0.00");
    assert.equal(checkProduct({ ...good, wholesale_price: "1,050.5" }).values.wholesale_price, "1050.50");
    assert.ok(checkProduct({ ...good, wholesale_price: "-5" }).errors.wholesale_price);
  });
  test("gives a message for each wrong field", () => {
    const { errors } = checkProduct({ type: "x", category: "", name: " ", unit: "", hsn_sac: "12a", default_rate: "x", gst_percent: "101" });
    assert.deepEqual(Object.keys(errors).sort(), ["category", "default_rate", "gst_percent", "hsn_sac", "name", "type", "unit"]);
    assert.doesNotThrow(() => checkProduct({ name: 5, type: null }));
  });
});

describe("list address and search", () => {
  test("ignores unknown filters and keeps known ones", () => {
    const q = readProductQuery({ q: " abc  6 ", type: "product", category: "Nope", status: "inactive", sort: "-rate", page: "3" });
    assert.deepEqual(q, { q: "abc 6", type: "product", category: "", status: "inactive", sort: "-rate", page: 3 });
    assert.equal(readProductQuery({ page: "-1", sort: "x" }).page, 1);
    assert.equal(productListHref({ q: "abc 6", sort: "name", page: 1 }), "/admin/products?q=abc+6");
  });
  test("one filter per word, with special characters made safe", () => {
    assert.deepEqual(searchFilters("abc 6", ["name", "size"]), [
      'name.ilike."%abc%",size.ilike."%abc%"',
      'name.ilike."%6%",size.ilike."%6%"',
    ]);
    assert.deepEqual(searchFilters('a"),id.gt.0', ["name"]), ['name.ilike."%a\\"),id.gt.0%"']);
    assert.deepEqual(searchFilters("5%", ["name"]), ['name.ilike."%5\\\\%%"']);
  });
});

describe("products table", () => {
  let db: PGlite;
  const add = (who: string | null, over: Record<string, unknown> = {}) => {
    const row = { type: "product", category: "Extinguisher", name: "Test item", size: "", unit: "Nos", default_rate: "10.50", ...over };
    const keys = Object.keys(row);
    return as<{ id: number }>(db, who,
      `insert into public.products (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row));
  };
  before(async () => { db = await testDatabase(); });
  after(() => db.close());

  test("an active admin can add, read, edit and switch off an item", async () => {
    const [{ id }] = await add(ADMIN, { name: "Crud item" });
    await as(db, ADMIN, "update public.products set default_rate = 20, is_active = false where id = $1", [id]);
    const [row] = await as<{ default_rate: string; is_active: boolean }>(db, ADMIN, "select * from public.products where id = $1", [id]);
    assert.equal(row.default_rate, "20.00");
    assert.equal(row.is_active, false);
  });

  test("blocks duplicates, ignoring letter case and extra spaces", async () => {
    await add(ADMIN, { name: "Dup item", size: "6 kg" });
    await assert.rejects(add(ADMIN, { name: " dup   ITEM ", size: "6  KG" }), { code: "23505" });
    await add(ADMIN, { name: "Dup item", size: "" });
    await assert.rejects(add(ADMIN, { name: "Dup item" }), { code: "23505" }); // empty size is a value
    await add(ADMIN, { name: "Dup item", size: "4 kg" });
    await add(ADMIN, { name: "Dup item", size: "6 kg", type: "service", category: "Refilling" });
  });

  test("the database refuses wrong values", async () => {
    await assert.rejects(add(ADMIN, { name: "Bad", default_rate: -1 }), { code: "23514" });
    await assert.rejects(add(ADMIN, { name: "Bad", wholesale_price: -1 }), { code: "23514" });
    await assert.rejects(add(ADMIN, { name: "Bad", category: "Nope" }), { code: "23514" });
    await assert.rejects(add(ADMIN, { name: "Bad", gst_percent: 101 }), { code: "23514" });
  });

  test("visitors and switched-off accounts have no access", async () => {
    const [{ id }] = await add(ADMIN, { name: "Private item" });
    await assert.rejects(as(db, null, "select * from public.products"), { code: "42501" });
    await assert.rejects(add(null), { code: "42501" });
    await assert.rejects(add(SWITCHED_OFF), { code: "42501" });
    assert.equal((await as(db, SWITCHED_OFF, "select * from public.products")).length, 0);
    assert.equal((await as(db, SWITCHED_OFF, "delete from public.products where id = $1 returning id", [id])).length, 0);
  });

  test("an unused item can be deleted, a used one cannot", async () => {
    const [{ id: free }] = await add(ADMIN, { name: "Free item" });
    const [{ id: used }] = await add(ADMIN, { name: "Used item" });
    assert.equal((await as(db, ADMIN, "delete from public.products where id = $1 returning id", [free])).length, 1);
    for (const quotation of [1, 2]) await as(db, ADMIN, "select public.save_quotation(null, $1)", [sampleQuotation([used, used], `Customer ${quotation}`)]);
    const [{ n }] = await as<{ n: number }>(db, ADMIN, "select public.product_quotation_count($1) as n", [used]);
    assert.equal(n, 2);
    await assert.rejects(as(db, ADMIN, "delete from public.products where id = $1", [used]), { code: "23503" });
  });
});
