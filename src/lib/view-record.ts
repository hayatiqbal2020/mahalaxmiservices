import "server-only";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { cookies } from "next/headers";
import { after } from "next/server";
import { deviceName, isRobot, type ViewAction } from "./quotation-views";
import { createServiceClient } from "./supabase/server";

const COOKIE = "qv";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Only the hosting service sets these, so they are missing on localhost.
function whereFrom(headers: Headers) {
  const ip = (headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim();
  let city = "";
  try {
    city = decodeURIComponent(headers.get("x-vercel-ip-city") ?? "").slice(0, 80);
  } catch {
    // Not readable: leave it out.
  }
  return { ip: isIP(ip) ? ip : null, city };
}

// Remembers that a customer opened their quotation. Call from a route handler.
// Runs after the reply is sent and never throws: the quotation must open even
// when this fails. Robots and signed-in admins are left out.
export async function recordView(request: Request, token: string, action: ViewAction) {
  try {
    const { headers } = request;
    const userAgent = headers.get("user-agent") ?? "";
    if (request.method === "HEAD" || isRobot(userAgent) || /prefetch/.test(headers.get("sec-purpose") ?? headers.get("purpose") ?? "")) return;
    const jar = await cookies();
    if (jar.getAll().some(({ name }) => /^sb-.+-auth-token/.test(name))) return; // the same check as src/proxy.ts
    const supabase = createServiceClient();
    if (!supabase) return;

    const known = jar.get(COOKIE)?.value ?? "";
    const visitor = UUID.test(known) ? known : randomUUID();
    if (visitor !== known)
      jar.set(COOKIE, visitor, { path: "/q", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 90 * 24 * 60 * 60 });

    const { ip, city } = whereFrom(headers);
    after(async () => {
      const { error } = await supabase.rpc("record_quotation_view", {
        p_token: token, p_action: action, p_visitor: visitor, p_device: deviceName(userAgent), p_city: city, p_ip: ip,
      });
      if (error) console.error("Quotation view not recorded:", error.message);
    });
  } catch (err) {
    console.error("Quotation view not recorded:", err instanceof Error ? err.message : err);
  }
}
