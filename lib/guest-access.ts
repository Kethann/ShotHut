import "server-only";
import { cookies } from "next/headers";
import { getSession, HttpError } from "@/lib/auth";
import { IS_LOCAL } from "@/lib/config";
import { one } from "@/lib/db";
import { localSecret, signToken, verifyToken } from "@/lib/session-token";

const TTL = 60 * 60 * 12;
const cookieName = (eventId: string) => `shothut_guest_${eventId}`;
function secret() {
  const value = process.env.GUEST_ACCESS_SECRET || process.env.SECRET_BOX_KEY;
  if (value && value.length >= 32) return value;
  if (IS_LOCAL) return localSecret();
  throw new HttpError(503, "Private gallery access is not configured. Please contact the studio.");
}

export function requirePrivateGallerySetup() {
  secret();
  if (!IS_LOCAL && process.env.EVENT_MEDIA_PRIVATE !== "true")
    throw new HttpError(503, "Protect event files at the storage origin before enabling selfie-only access. See the private gallery setup guide.");
}

export async function grantGuestMatch(eventId: string, personId: string, req: Request) {
  const token = await signToken({ purpose: "guest-match", eventId, personId, exp: Math.floor(Date.now() / 1000) + TTL }, secret());
  const secure = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")) === "https";
  (await cookies()).set(cookieName(eventId), token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: TTL });
}

export async function guestMatch(eventId: string): Promise<string | null> {
  const raw = (await cookies()).get(cookieName(eventId))?.value;
  if (!raw) return null;
  const grant = await verifyToken<{ purpose: string; eventId: string; personId: string; exp: number }>(raw, secret());
  if (!grant || grant.purpose !== "guest-match" || grant.eventId !== eventId || typeof grant.personId !== "string") return null;
  const found = await one<{ id: string }>("select id from public.person_clusters where id = $1 and event_id = $2 and not is_hidden", [grant.personId, eventId]);
  return found?.id ?? null;
}

export async function guestPhotoAllowed(studio: { event_id: string; tenant_id: string; guest_selfie_only: boolean }, photoId: string): Promise<boolean> {
  if (!studio.guest_selfie_only) return true;
  requirePrivateGallerySetup();
  const session = await getSession();
  if (session?.profile.tenant_id === studio.tenant_id) return true;
  const person = await guestMatch(studio.event_id);
  if (!person) return false;
  return !!await one("select 1 from public.detected_faces where event_id = $1 and photo_id = $2 and person_cluster_id = $3 limit 1", [studio.event_id, photoId, person]);
}
