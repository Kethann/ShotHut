import type { Metadata } from "next";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { Card } from "@/frontend/components/ui/card";
import { NewAlbumForm } from "@/frontend/components/studio/new-album-form";
import { requireCreatorPage, writeBlockReason } from "@/backend/auth/session";
import { ButtonLink } from "@/frontend/components/ui/button";

export const metadata: Metadata = { title: "New album" };

export default async function NewAlbumPage({ searchParams }: { searchParams: Promise<{ fromEvent?: string; photos?: string; title?: string }> }) {
  const { tenant, profile } = await requireCreatorPage();
  const sp = await searchParams;
  const block = writeBlockReason(tenant) ?? (tenant.uploads_locked ? "New albums are locked for your workspace. Contact support." : null);
  return (
    <div className="max-w-3xl">
      <PageHeader title="New AR album" subtitle="Step 1 of 4" />
      {block ? (
        <Card className="space-y-3 text-center">
          <p className="font-semibold">{block}</p>
          {profile.role === "creator_admin" ? <ButtonLink href="/studio/wallet">Go to wallet</ButtonLink> : null}
        </Card>
      ) : (
        <Card>
          <NewAlbumForm
            showSubClient={tenant.feature_flags.enable_sub_clients}
            importQuery={sp.fromEvent && sp.photos ? `fromEvent=${encodeURIComponent(sp.fromEvent)}&photos=${encodeURIComponent(sp.photos)}` : null}
            defaultTitle={sp.title ?? ""}
          />
        </Card>
      )}
    </div>
  );
}
