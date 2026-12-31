import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { deviceName, isRobot, summaryText, type ViewSummary } from "../src/lib/quotation-views.ts";
import { checkQuotation } from "../src/lib/quotation.ts";
import { ADMIN, as, BUSINESS, form, SWITCHED_OFF, testDatabase } from "./db.ts";

const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0";

describe("devices", () => {
  test("names", () => {
    assert.deepEqual([ANDROID, IPHONE, EDGE, "something"].map(deviceName), ["Chrome on Android", "Safari on iPhone", "Edge on Windows", "Unknown browser"]);
  });
  test("link previews and robots are recognised, phones are not", () => {
    for (const ua of ["", "WhatsApp/2.23.20.0", "facebookexternalhit/1.1", "TelegramBot (like TwitterBot)", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "curl/8.0"])
      assert.ok(isRobot(ua), ua);
    for (const ua of [ANDROID, IPHONE, EDGE, ANDROID.replace("; K", "; CUBOT X30")]) assert.ok(!isRobot(ua), ua);
  });
  test("summary", () => {
    const s = (over: Partial<ViewSummary>): ViewSummary => ({ quotation_id: 1, views: 0, pdf_views: 0, downloads: 0, visitors: 1, last_at: "2026-06-01", tracked: true, ...over });
    assert.equal(summaryText(s({ views: 4, downloads: 1, visitors: 2 })), "Viewed 4 times on 2 devices. PDF downloaded once.");
    assert.equal(summaryText(s({ pdf_views: 1, downloads: 2 })), "PDF viewed once and downloaded 2 times on 1 device.");
    assert.equal(summaryText(s({ last_at: null })), "");
  });
});

describe("database", () => {
  const DENIED = /permission denied/;
  const [A, B] = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"];
  let db: PGlite;
  let id: number;
  let token: string;
  const RECORD = "select public.record_quotation_view($1, $2, $3, 'Chrome on Android', 'Ranchi', $4) as added";
  const record = async (visitor = A, action = "page", link = token) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      return (await tx.query<{ added: boolean }>(RECORD, [link, action, visitor, "203.0.113.7"])).rows[0].added;
    });
  const summary = async (who: string | null = ADMIN) =>
    (await as<ViewSummary>(db, who, "select * from public.quotation_view_summary($1)", [[id]]))[0];

  before(async () => {
    db = await testDatabase();
    [{ id }] = await as<{ id: number }>(db, ADMIN, "select public.save_quotation(null, $1) as id", [checkQuotation(form(), BUSINESS).values]);
    [{ share_token: token }] = (await db.query<{ share_token: string }>("select share_token from public.quotations where id = $1", [id])).rows;
  });
  after(() => db.close());

  test("repeats within 30 minutes count once; other devices and actions count", async () => {
    assert.deepEqual([await record(), await record(), await record(B), await record(A, "pdf_download")], [true, false, true, true]);
    await db.exec("update public.quotation_views set at = at - interval '31 minutes'");
    assert.equal(await record(), true);
    const s = await summary();
    assert.deepEqual([s.views, s.pdf_views, s.downloads, s.visitors].map(Number), [3, 0, 1, 2]);
  });
  test("wrong and switched-off links are not recorded", async () => {
    assert.equal(await record(B, "pdf_view", "aaaaaaaaaaaa"), false);
    await as(db, ADMIN, "select public.set_quotation_share($1, false)", [id]);
    assert.equal(await record(B, "pdf_view"), false);
    await as(db, ADMIN, "select public.set_quotation_share($1, true)", [id]);
  });
  test("only the server adds views and only active admins read them", async () => {
    for (const who of [null, SWITCHED_OFF, ADMIN]) {
      await assert.rejects(as(db, who, RECORD, [token, "page", B, null]), DENIED);
      await assert.rejects(as(db, who, "select public.forget_view_ips()"), DENIED);
    }
    await assert.rejects(as(db, null, "select * from public.quotation_views"), DENIED);
    await assert.rejects(summary(null), DENIED);
    assert.equal((await as(db, SWITCHED_OFF, "select * from public.quotation_views")).length, 0);
    assert.equal(await summary(SWITCHED_OFF), undefined);
    await assert.rejects(as(db, ADMIN, "delete from public.quotation_views"), DENIED);
  });
  test("only quotations sent after views began are tracked", async () => {
    assert.equal((await summary()).tracked, false); // a draft
    await as(db, ADMIN, "select public.set_quotation_status($1, 'sent')", [id]);
    assert.equal((await summary()).tracked, true);
    await db.exec("update public.quotation_view_tracking set started_at = now() + interval '1 day'");
    assert.equal((await summary()).tracked, false);
  });
  test("IP addresses go after 90 days, the views stay", async () => {
    await db.exec("update public.quotation_views set at = now() - interval '91 days' where visitor = '" + B + "'");
    await db.exec("select public.forget_view_ips()");
    const { rows } = await db.query<{ visitor: string; ip: string | null }>("select visitor, ip from public.quotation_views");
    assert.equal(rows.length, 4);
    for (const r of rows) assert.equal(r.ip === null, r.visitor === B);
  });
  test("one link cannot fill the database", async () => {
    await db.query("insert into public.quotation_views (quotation_id, action, visitor) select $1, 'page', gen_random_uuid() from generate_series(1, 200)", [id]);
    assert.equal(await record("cccccccc-cccc-4ccc-8ccc-cccccccccccc"), false);
  });
});
