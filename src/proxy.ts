import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/admin-next";
import { supabaseConfigured, supabaseKey, supabaseUrl } from "@/lib/supabase/env";
import { timedFetch, withDeadline } from "@/lib/supabase/timeout";

// Pages under /admin that work without being signed in.
const PUBLIC = [
  "/admin/login",
  "/admin/signup",
  "/admin/forgot-password",
  "/admin/reset-password",
  "/admin/signout",
];

// Runs only for /admin: keeps the login session fresh and sends visitors who
// are not signed in to the login page. The real permission check is
// requireAdmin() plus the database rules; this is the fast first gate.
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const to = (path: string, query = "") => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = query;
    return NextResponse.redirect(url);
  };

  if (pathname === "/admin") return to("/admin/dashboard");
  // Opening the login page while still logged in goes straight to the panel.
  // Not when a reason is given: that visitor was just sent here by the panel.
  const skipLogin =
    supabaseConfigured &&
    pathname === "/admin/login" &&
    request.method === "GET" &&
    !request.nextUrl.searchParams.has("reason") &&
    request.cookies.getAll().some(({ name }) => /^sb-.+-auth-token/.test(name));
  // These pages do not need a login, so they never wait on the database.
  if (PUBLIC.includes(pathname) && !skipLogin) return NextResponse.next();
  if (!supabaseConfigured) return to("/admin/login");

  // Remembered through the login, so a link from an email still opens its page.
  const next = `next=${encodeURIComponent(pathname + search)}`;

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    global: { fetch: timedFetch },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });
  // Checks the login token on this server (and renews it when it has expired)
  // without calling Supabase on every click.
  const result = await withDeadline(supabase.auth.getClaims());
  if (skipLogin) {
    if (!result?.data?.claims) return response; // the login has ended: show the form
    const target = safeNext(request.nextUrl.searchParams.get("next"));
    const redirect = NextResponse.redirect(new URL(target, request.url));
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  // Database unreachable: say so, and keep the login cookies for next time.
  if (!result || isAuthRetryableFetchError(result.error))
    return to("/admin/login", `?reason=offline&${next}`);

  if (!result.data?.claims) {
    const redirect = to("/admin/login", `?${next}`);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return response;
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
