"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImageUp } from "lucide-react";
import { setStudioBanner } from "@/app/studio/actions";
import { StudioBanner } from "@/frontend/components/events/studio-banner";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { useToast } from "@/frontend/components/ui/toast";

/** Settings card for the Live events banner: a live preview, and (owner only) change or go back to the default. */
export function BannerSettings({
  name,
  logoUrl,
  bannerUrl,
  planLabel,
  canEdit,
}: {
  name: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  planLabel: string;
  canEdit: boolean;
}) {
  const [url, setUrl] = useState(bannerUrl);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const router = useRouter();

  const save = (file: File | null) =>
    start(async () => {
      const fd = new FormData();
      if (file) fd.set("file", file);
      const r = await setStudioBanner(fd);
      if (!r.ok) return toast(r.error, "error");
      setUrl(r.data.url);
      toast(r.data.url ? "Banner updated." : "Back to the default banner.");
      router.refresh();
    });

  return (
    <Card className="space-y-4">
      <SectionTitle
        title="Live events banner"
        hint={canEdit ? "Wide pictures work best." : "Only the owner can change this."}
      />
      <StudioBanner name={name} logoUrl={logoUrl} bannerUrl={url} planLabel={planLabel} />
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) save(f);
            }}
          />
          <Button variant="glass" loading={pending} onClick={() => fileRef.current?.click()}>
            <ImageUp className="h-4 w-4" /> {url ? "Change picture" : "Upload a picture"}
          </Button>
          {url ? (
            <Button variant="ghost" disabled={pending} onClick={() => save(null)}>
              Use the default
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
