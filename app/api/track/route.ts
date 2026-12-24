import { z } from "zod";
import { q } from "@/backend/database/query";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";
import { DeviceFields, recordViewDevice } from "@/backend/events/view-devices";

export const runtime = "nodejs";

// Device fields are optional so older cached viewers keep counting scans.
const Body = z.object({ projectId: z.string().uuid(), kind: z.enum(["scan", "cta"]) }).merge(DeviceFields.partial());

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  if (!(await rateLimit(`track:${clientIp(req)}`, 60, 60_000))) return new Response(null, { status: 429 });
  const { projectId, kind, device, os } = parsed.data;
  await q("select public.increment_project_counter($1::uuid, $2)", [projectId, kind]).catch((e: unknown) => console.error("track", e));
  if (kind === "scan" && device && os) await recordViewDevice("project", projectId, device, os);
  return new Response(null, { status: 204 });
}
