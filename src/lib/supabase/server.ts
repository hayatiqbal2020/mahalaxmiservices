import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { supabaseKey, supabaseUrl } from "./env";
import { timedFetch } from "./timeout";

// Client tied to the signed-in admin's session (stored in cookies).
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl, supabaseKey, {
    global: { fetch: timedFetch },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(list) {
        try {
          list.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called while rendering a page, where cookies are read-only.
          // src/proxy.ts refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

// Client with no session: saving enquiries, sign-up, password-reset emails.
export function createAnonClient() {
  return createSupabaseClient(supabaseUrl, supabaseKey, {
    global: { fetch: timedFetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
// Recording who opened a quotation link needs the secret key.
export const viewsRecorded = Boolean(secretKey);

// Full-access client for the few tasks only allowed with the secret key
// (setting another user's password, recording quotation views). Server only: the key is read
// from .env and never sent to the browser. Returns null when it is not set.
export function createServiceClient() {
  if (!secretKey) return null;
  return createSupabaseClient(supabaseUrl, secretKey, {
    global: { fetch: timedFetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
