import { ImageResponse } from "next/og";
import { COMPANY } from "@/lib/company";
import { brandBySlug } from "@/lib/tenant-host";

export const runtime = "nodejs";

/** App icon in the studio's colour with its initial (a safe square for any launcher, incl. maskable). */
export async function GET(req: Request, ctx: { params: Promise<{ studioSlug: string }> }) {
  const { studioSlug } = await ctx.params;
  const brand = studioSlug === "app" ? null : await brandBySlug(studioSlug).catch(() => null);
  if (studioSlug !== "app" && !brand) return new Response("Not found", { status: 404 });
  const size = new URL(req.url).searchParams.get("size") === "512" ? 512 : 192;
  const color = /^#[0-9a-f]{6}$/i.test(brand?.branding.primary_color ?? "") ? brand!.branding.primary_color : "#D97706";
  const letter = (brand?.name ?? COMPANY.brand).trim().slice(0, studioSlug === "app" ? 2 : 1).toUpperCase();

  const img = new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: `linear-gradient(135deg, ${color}, #0e0c0a)`,
          color: "white",
          fontSize: size * 0.42,
          fontWeight: 800,
        }}
      >
        {letter}
      </div>
    ),
    { width: size, height: size },
  );
  img.headers.set("Cache-Control", "public, max-age=86400");
  return img;
}
