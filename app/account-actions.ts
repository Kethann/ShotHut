"use server";
import { checkUserPassword, NewPassword, setUserPassword } from "@/backend/auth/account";
import { getSession, HttpError } from "@/backend/auth/session";
import { rateLimit } from "@/backend/auth/rate-limit";

export type PasswordResult = { ok: true } | { ok: false; error: string };

/** Signed-in user changes their own password; the current one must be right. */
export async function changeMyPassword(current: string, next: string): Promise<PasswordResult> {
  try {
    const s = await getSession();
    if (!s || !s.email) return { ok: false, error: "Please sign in again." };
    if (!(await rateLimit(`pw-change:${s.userId}`, 8, 15 * 60_000))) return { ok: false, error: "Too many tries. Wait 15 minutes and try again." };
    const parsed = NewPassword.safeParse(next);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Choose a longer password." };
    if (typeof current !== "string" || !current) return { ok: false, error: "Enter your current password." };
    if (current === next) return { ok: false, error: "Choose a password that's different from your current one." };
    if (!(await checkUserPassword(s.userId, s.email, current))) return { ok: false, error: "Your current password isn't right." };
    await setUserPassword(s.userId, parsed.data);
    return { ok: true };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, error: e.message };
    console.error("[changeMyPassword]", e);
    return { ok: false, error: "Couldn't change the password. Please try again." };
  }
}
