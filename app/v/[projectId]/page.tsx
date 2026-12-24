import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArViewer } from "@/frontend/components/viewer/ar-viewer";
import { ExpiredScreen } from "@/frontend/components/viewer/expired-screen";
import { Pano360 } from "@/frontend/components/viewer/pano-360";
import { isExpired, loadManifest } from "@/backend/events/manifest";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ projectId: string }> }): Promise<Metadata> {
  const m = await loadManifest((await params).projectId);
  if (!m) return { title: "Album not found" };
  return {
    title: `${m.project.title} · ${m.brand.name}`,
    description: `Scan the photos in your album to watch them come alive — by ${m.brand.name}.`,
    openGraph: { title: m.project.title, description: `An AR album by ${m.brand.name}`, images: m.project.scene.targets[0]?.crop_url ? [m.project.scene.targets[0].crop_url] : undefined },
  };
}

export default async function ViewerPage({ params }: { params: Promise<{ projectId: string }> }) {
  const manifest = await loadManifest((await params).projectId);
  if (!manifest) notFound();
  if (isExpired(manifest)) return <ExpiredScreen manifest={manifest} />;
  if (manifest.project.type === "vr_360_tour") return <Pano360 manifest={manifest} />;
  return <ArViewer manifest={manifest} />;
}
