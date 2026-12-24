"use client";
import { createBrowserClient, parseCookieHeader, serializeCookieHeader, type CookieOptions } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authCookieOptions, REMEMBER_COOKIE, REMEMBER_TTL_S } from "@/shared/auth-persistence";

let client: SupabaseClient | undefined;

export function setRememberMe(remember: boolean): void {
  document.cookie = serializeCookieHeader(REMEMBER_COOKIE, remember ? "1" : "0", {
    path: "/", sameSite: "lax", secure: location.protocol === "https:",
    ...(remember ? { maxAge: REMEMBER_TTL_S } : {}),
  });
}

export function supabaseBrowser(): SupabaseClient {
  if (!client) {
    client = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll: () => parseCookieHeader(document.cookie).map(({ name, value }) => ({ name, value: value ?? "" })),
          setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
            const remember = parseCookieHeader(document.cookie).some((c) => c.name === REMEMBER_COOKIE && c.value === "1");
            for (const { name, value, options } of list) {
              document.cookie = serializeCookieHeader(name, value, authCookieOptions(options, remember));
            }
          },
        },
      },
    );
  }
  return client;
}
