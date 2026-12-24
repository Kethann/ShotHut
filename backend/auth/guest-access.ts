import "server-only";
import { cookies } from "next/headers";
import { getSession, HttpError } from "@/backend/auth/session";
import { IS_LOCAL } from "@/shared/config";
import { one } from "@/backend/database/query";
import { facesAvailable } from "@/backend/photo-ai/faces";
import { localSecret, signToken, verifyToken } from "@/backend/auth/session-token";

const TTL = 60 * 60 * 12;
const cookieName = (eventId: string) => `shothut_guest_${eventId}`;
function secret() {
  const value = process.env.GUEST_ACCESS_SECRET || process.env.SECRET_BOX_KEY;
  if (value && value.length >= 32) return value;
  if (IS_LOCAL) return localSecret();
  throw new HttpError(503, "Private gallery access is not configured. Please contact the studio.");
}

export function requirePrivateGallerySetup() {
  // Without face models no selfie can match, so guests would see nothing at all.
  if (!facesAvailable())
    throw new HttpError(503, "Selfie matching isn't set up on this server yet. Choose “All event photos” for now.");
  secret();
  if (!IS_LOCAL && process.env.EVENT_MEDIA_PRIVATE !== "true")
    throw new HttpError(503, "Selfie-only galleries aren't available yet: event files must be protected first. Choose “All event photos” for now.");
}

/** Whether this server can run selfie-only galleries right now (face models, signing secret, protected files). */
export function selfieOnlyReady(): boolean {
  try {
    requirePrivateGallerySetup();
    return true;
  } catch {
    return false;
  }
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
