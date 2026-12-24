import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AlbumBuilder } from "@/frontend/components/studio/album-builder";
import { PageSkeleton } from "@/frontend/components/ui/skeleton";
import { requireCreatorPage, writeBlockReason } from "@/backend/auth/session";
import { one, q } from "@/backend/database/query";
import type { Project } from "@/shared/types";
import { deviceStats } from "@/backend/events/view-devices";

export const metadata: Metadata = { title: "Album builder" };

export default async function AlbumBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { tenant } = await requireCreatorPage();
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const project = await one<Project>("select * from public.projects where id = $1 and tenant_id = $2", [id, tenant.id]);
  if (!project) notFound();
  // array_to_json keeps float4[] parsing identical across Postgres drivers.
  const [rows, viewDevices] = await Promise.all([
    q<{ id: string; emb: number[] | null }>(
      "select id, array_to_json(vit_embedding) as emb from public.media_assets where project_id = $1 and asset_type = 'target_crop'",
      [project.id],
    ),
    deviceStats("project", project.id, tenant.id),
  ]);
  const embeddings: Record<string, number[]> = {};
  for (const r of rows) if (r.emb?.length) embeddings[r.id] = r.emb;

  const publicBase = tenant.custom_domain ? `https://${tenant.custom_domain}` : (process.env.NEXT_PUBLIC_SITE_URL ?? null);
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AlbumBuilder
        project={project}
        embeddings={embeddings}
        flags={tenant.feature_flags}
        blockReason={writeBlockReason(tenant) ?? (tenant.uploads_locked ? "New uploads are locked for your workspace. Contact support." : null)}
        publicBase={publicBase}
        viewDevices={viewDevices}
      />
    </Suspense>
  );
}
