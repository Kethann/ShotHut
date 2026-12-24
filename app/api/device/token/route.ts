import { randomBytes } from "node:crypto";
import { one } from "@/backend/database/query";
import { sha256Hex } from "@/backend/auth/secret-box";

export const runtime = "nodejs";

function err(error: string, status = 400) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * RFC 8628 §3.4 Device Access Token Request. Accepts JSON or form-encoded
 * { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code }.
 * The token is issued exactly once and only its SHA-256 is stored.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown> = {};
  const ct = req.headers.get("content-type") ?? "";
  try {
    body = ct.includes("application/x-www-form-urlencoded") ? Object.fromEntries(new URLSearchParams(await req.text())) : await req.json();
  } catch {
    return err("invalid_request");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return err("invalid_request");
  const deviceCode = typeof body.device_code === "string" ? body.device_code : "";
  if (body.grant_type && body.grant_type !== "urn:ietf:params:oauth:grant-type:device_code") return err("unsupported_grant_type");
  if (!/^[\w-]{20,100}$/.test(deviceCode)) return err("invalid_request");

  const d = await one<{ id: string; status: string; code_expires_at: string; access_token_hash: string | null; event_id: string | null }>(
    "select id, status, code_expires_at, access_token_hash, event_id from public.paired_devices where device_code = $1",
    [deviceCode],
  );
  if (!d) return err("invalid_grant");
  if (d.status === "revoked") return err("access_denied");
  if (d.status === "expired" || (d.status === "pending" && Date.parse(d.code_expires_at) <= Date.now())) return err("expired_token");
  if (d.status === "pending") return err("authorization_pending");
  if (d.access_token_hash) return err("invalid_grant"); // already issued

  const token = randomBytes(32).toString("base64url");
  const issued = await one<{ event_id: string; title: string }>(
    `with u as (
       update public.paired_devices set access_token_hash = $2, last_seen_at = now()
        where id = $1 and status = 'paired' and access_token_hash is null
        returning event_id)
     select u.event_id, e.title from u join public.live_events e on e.id = u.event_id`,
    [d.id, sha256Hex(token)],
  );
  if (!issued) return err("invalid_grant");
  const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  return Response.json(
    {
      access_token: token,
      token_type: "Bearer",
      event_id: issued.event_id,
      event_title: issued.title,
      upload_url: `${origin}/api/events/${issued.event_id}/photos`,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
