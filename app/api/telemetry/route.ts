import { z } from "zod";
import { q } from "@/backend/database/query";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";

export const runtime = "nodejs";

const Body = z.object({
  projectId: z.string().uuid().nullable().optional(),
  kind: z.string().min(1).max(64),
  message: z.string().max(2000).optional(),
  meta: z
    .record(z.union([z.string().max(300), z.number(), z.boolean(), z.null()]))
    .refine((m) => Object.keys(m).length <= 20, "Too many fields")
    .optional(),
});

export async function POST(req: Request) {
  // Anyone can call this, so cap it per address: otherwise a script could fill the database with junk rows.
  if (!(await rateLimit(`telemetry:${clientIp(req)}`, 30, 10 * 60_000))) return new Response(null, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > 16_384) return new Response(null, { status: 413 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const b = parsed.data;
  await q(
    "insert into public.client_telemetry (project_id, kind, message, device, meta) values ($1, $2, $3, $4, $5::jsonb)",
    [b.projectId ?? null, b.kind, b.message ?? null, (req.headers.get("user-agent") ?? "").slice(0, 300), JSON.stringify(b.meta ?? {})],
  ).catch((e: unknown) => console.error("telemetry", e));
  return new Response(null, { status: 204 });
}
