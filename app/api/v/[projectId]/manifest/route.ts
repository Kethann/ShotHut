import { loadManifest } from "@/backend/events/manifest";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  const manifest = await loadManifest(projectId);
  if (!manifest) return Response.json({ error: "Album not found" }, { status: 404 });
  // Short edge cache: live video swaps show up within a minute without reprinting the QR.
  return Response.json(manifest, {
    headers: { "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=600" },
  });
}
