import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { localSecret } from "@/backend/auth/session-token";

/**
 * AES-256-GCM for secrets the studio must be able to read back (e.g. event FTP passwords).
 * Key: SECRET_BOX_KEY (any long random string); required in cloud mode, local mode falls back to the session secret.
 */
function key(): Buffer {
  const set = process.env.SECRET_BOX_KEY;
  // Live sites must have their own key: the local fallback is public (it's in the source code).
  if (!set && process.env.NEXT_PUBLIC_APP_MODE === "cloud") throw new Error("SECRET_BOX_KEY must be set in cloud mode.");
  const raw = set || localSecret();
  return createHash("sha256").update(raw).digest();
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${enc.toString("base64url")}`;
}

export function open(sealed: string): string | null {
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Readable random secret without look-alike characters. */
export function randomSecret(len = 12): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(len);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
