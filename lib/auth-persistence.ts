import type { CookieOptions } from "@supabase/ssr";

export const REMEMBER_COOKIE = "shothut_remember";
export const REMEMBER_TTL_S = 60 * 60 * 24 * 14;

/** Apply the same persistence choice to login and refreshed Supabase cookies. */
export function authCookieOptions(options: CookieOptions, remember: boolean): CookieOptions {
  // Deleting old auth-cookie chunks must retain its expiry.
  if (options.maxAge !== undefined && options.maxAge <= 0) return options;
  if (options.expires && options.expires.getTime() <= Date.now()) return options;
  const result = { ...options };
  delete result.maxAge;
  delete result.expires;
  if (remember) result.maxAge = REMEMBER_TTL_S;
  return result;
}
