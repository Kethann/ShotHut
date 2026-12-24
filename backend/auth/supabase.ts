import "server-only";
import { cookies } from "next/headers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/backend/env";
import { authCookieOptions, REMEMBER_COOKIE } from "@/shared/auth-persistence";

/** Cloud mode only: request-scoped client acting as the signed-in user. */
export async function supabaseServer(): Promise<SupabaseClient> {
  const store = await cookies();
  return createServerClient(serverEnv.supabaseUrl, serverEnv.supabaseAnonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        try {
          const remember = store.get(REMEMBER_COOKIE)?.value === "1";
          for (const { name, value, options } of list) store.set(name, value, authCookieOptions(options, remember));
        } catch {
          // Server Component: middleware refreshes the session instead.
        }
      },
    },
  });
}

let admin: SupabaseClient | undefined;

/** Cloud mode only: service-role client, used for Supabase Auth admin (creating creator logins). */
export function supabaseAdmin(): SupabaseClient {
  if (!admin) {
    admin = createClient(serverEnv.supabaseUrl, serverEnv.supabaseServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return admin;
}
