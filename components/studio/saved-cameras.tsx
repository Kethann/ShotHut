"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Camera, Plus, Search, Trash2 } from "lucide-react";
import { removeStudioCamera, saveStudioCamera } from "@/app/studio/camera-actions";
import type { SavedCamera } from "@/components/studio/camera-sync-wizard";
import { Button } from "@/components/ui/button";
import { Card, SectionTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { cameraById, modeOf, searchCameras } from "@/lib/camera/catalog";
import { applyPlanCatalog, cameraLimit, type PlanOverride } from "@/lib/billing";
import { cn } from "@/lib/utils";

/** The studio's own camera bodies, saved ahead of the wedding so a team member connects one in a single tap. */
export function SavedCameras({
  saved,
  canEdit,
  planSlabId,
  catalog,
}: {
  saved: SavedCamera[];
  canEdit: boolean;
  planSlabId: string | null;
  catalog: PlanOverride[];
}) {
  applyPlanCatalog(catalog);
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [query, setQuery] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const results = useMemo(() => (query.trim() ? searchCameras(query).slice(0, 6) : []), [query]);
  const limit = cameraLimit(planSlabId);

  return (
    <Card>
      <SectionTitle title="Saved studio cameras" hint={`Pair up to ${limit} per event`} />
      <p className="mb-3 text-xs text-white/50">Saving a camera model here does not pair it or use a camera slot.</p>
      {saved.length ? (
        <ul className="mb-4 space-y-2">
          {saved.map((s) => {
            const cam = cameraById(s.model_id);
            return (
              <li key={s.id} className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
                <Camera className="h-5 w-5 shrink-0 text-white/60" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{s.label}</p>
                  <p className="truncate text-xs text-white/50">
                    {cam ? `${cam.model} · ${modeOf(cam) === "direct_ftp" ? "Wi-Fi FTP" : "Phone bridge"}` : "Camera no longer in the list"}
                  </p>
                </div>
                {canEdit ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    aria-label={`Remove ${s.label}`}
                    onClick={() =>
                      start(async () => {
                        const r = await removeStudioCamera(s.id);
                        if (!r.ok) return toast(r.error, "error");
                        router.refresh();
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mb-4 text-sm text-white/55">No cameras saved yet.</p>
      )}

      {canEdit ? (
        <div className="space-y-2">
          <label className="flex h-12 items-center gap-2 rounded-2xl bg-white/[0.06] px-4 ring-1 ring-inset ring-white/10 focus-within:ring-[var(--brand)]">
            <Search className="h-4 w-4 shrink-0 text-white/50" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPick(null);
              }}
              placeholder="Find a camera to save, e.g. a7 IV or Canon R6"
              className="h-full w-full bg-transparent text-[15px] outline-none placeholder:text-white/35"
              aria-label="Search cameras"
            />
          </label>
          {results.length ? (
            <ul className="space-y-1">
              {results.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => {
                      setPick(c.id);
                      setLabel((l) => l || c.model);
                    }}
                    className={cn("flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm ring-1 ring-inset", pick === c.id ? "bg-white/10 ring-[var(--brand)]" : "bg-white/[0.04] ring-white/5 hover:bg-white/[0.07]")}
                  >
                    <span className="truncate font-semibold">{c.model}</span>
                    <span className="shrink-0 text-xs text-white/50">{modeOf(c) === "direct_ftp" ? "Wi-Fi FTP" : "USB-C / SD bridge"}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {pick ? (
            <div className="flex gap-2">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="Name (e.g. Main camera · Rahul)" aria-label="Camera name" />
              <Button
                loading={pending}
                disabled={!label.trim()}
                onClick={() =>
                  start(async () => {
                    const r = await saveStudioCamera({ model_id: pick, label });
                    if (!r.ok) return toast(r.error, "error");
                    toast("Camera saved.");
                    setQuery("");
                    setPick(null);
                    setLabel("");
                    router.refresh();
                  })
                }
              >
                <Plus className="h-4 w-4" /> Save
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-white/45">Only the studio owner can change this list.</p>
      )}
    </Card>
  );
}
