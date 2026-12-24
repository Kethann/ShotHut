import "server-only";
import { z } from "zod";
import { HttpError } from "@/backend/auth/session";
import { IS_LOCAL } from "@/shared/config";
import { one, q } from "@/backend/database/query";
import { hashPassword, verifyPassword } from "@/backend/auth/password";

/** The one password rule, used for new logins, resets and changes. */
export const NewPassword = z.string().min(8, "Password must be at least 8 characters").max(72, "Password must be 72 characters or fewer");

/** Sets a login's password (local database or Supabase Auth). */
export async function setUserPassword(userId: string, password: string): Promise<void> {
  const pw = NewPassword.parse(password);
  if (IS_LOCAL) {
    await q("update auth.users set encrypted_password = $2 where id = $1", [userId, await hashPassword(pw)]);
    return;
  }
  const { supabaseAdmin } = await import("@/backend/auth/supabase");
  const { error } = await supabaseAdmin().auth.admin.updateUserById(userId, { password: pw });
  if (error) throw new HttpError(400, error.message);
}

/** True when `password` is this login's current password. */
export async function checkUserPassword(userId: string, email: string, password: string): Promise<boolean> {
  if (IS_LOCAL) {
    const u = await one<{ encrypted_password: string }>("select encrypted_password from auth.users where id = $1", [userId]);
    return !!u && (await verifyPassword(password, u.encrypted_password));
  }
  // A throwaway client, so checking the password never touches the user's own session cookies.
  const { createClient } = await import("@supabase/supabase-js");
  const { serverEnv } = await import("@/backend/env");
  const probe = createClient(serverEnv.supabaseUrl, serverEnv.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await probe.auth.signInWithPassword({ email, password });
  if (error || data.user?.id !== userId) return false;
  // "local" ends only this check's session; the default ("global") would sign the user out everywhere.
  await probe.auth.signOut({ scope: "local" }).catch(() => undefined);
  return true;
}
