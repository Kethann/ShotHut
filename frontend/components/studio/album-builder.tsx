"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Eye, FileCheck2, Images, Layers, Link2, Loader2, Plus, QrCode, Rocket, Star, Trash2, Upload, X,
} from "lucide-react";
import { publishProject, saveScene, updateProjectDetails, type SceneInputT } from "@/app/studio/actions";
import { QrShareSheet } from "@/frontend/components/qr/qr-share";
import { DeviceBreakdown, type DeviceStatRow } from "@/frontend/components/studio/device-breakdown";
import { ProjectDetailsForm, toActionInput, type DetailsValue } from "@/frontend/components/studio/project-details-form";
import { SpreadCropper, type Box } from "@/frontend/components/studio/spread-cropper";
import { VideoPairCard, type VideoJob } from "@/frontend/components/studio/video-pair-card";
import { Badge } from "@/frontend/components/ui/badge";
import { Button, ButtonLink } from "@/frontend/components/ui/button";
import { Card } from "@/frontend/components/ui/card";
import { Field, Input, Select } from "@/frontend/components/ui/input";
import { useToast } from "@/frontend/components/ui/toast";
import { countdownLabel, toLocalInput } from "@/shared/expiry";
import { baseName, cropFile, decodeFile, matchKey, processPhoto } from "@/frontend/browser/photo-pipeline";
import { deleteAsset, uploadAsset } from "@/frontend/browser/upload";
import { loadImage } from "@/frontend/browser/vision/image";
import { loadMindAR } from "@/frontend/browser/vision/mindar";
import { ambiguousPairs, embedReference, loadVit, VIT_MODEL } from "@/frontend/browser/vision/vit";
import { prepareVideo } from "@/frontend/browser/video-compress";
import { DEFAULT_AR_VIDEO_QUALITY, type ArVideoQuality } from "@/shared/ar-video-rules";
import { cn, errorMessage } from "@/shared/utils";
import type { CtaKind, FeatureFlags, Project, SceneCta, SceneTarget, VitIndexFile } from "@/shared/types";

const MAX_PHOTOS = 50;

export function AlbumBuilder({
  project,
  embeddings: initialEmbeddings,
  flags,
  blockReason,
  publicBase,
  viewDevices,
}: {
  project: Project;
  embeddings: Record<string, number[]>;
  flags: FeatureFlags;
  blockReason: string | null;
  publicBase: string | null;
  viewDevices: DeviceStatRow[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const is360 = project.project_type === "vr_360_tour";
  const steps = is360 ? ["Album & expiry", "360° panorama", "Publish"] : ["Album & expiry", "Photos", "Videos", "Publish"];
  const lastStep = steps.length;

  const [step, setStep] = useState(() => Math.min(lastStep, Math.max(1, Number(params.get("step")) || 1)));
  const [targets, setTargets] = useState<SceneTarget[]>(project.scene_config.targets);
  const [ctas, setCtas] = useState<SceneCta[]>(project.scene_config.ctas ?? []);
  const [pano, setPano] = useState<{ id: string | null; url: string | null }>({ id: project.scene_config.panorama_asset_id ?? null, url: project.scene_config.panorama_url ?? null });
  const [embeddings, setEmbeddings] = useState<Record<string, number[]>>(initialEmbeddings);
  const [needsCompile, setNeedsCompile] = useState(!!project.scene_config.needs_compile || (!project.mind_file_url && !is360));
  const [status, setStatus] = useState(project.status);
  const [photoJob, setPhotoJob] = useState<{ done: number; total: number; label: string } | null>(null);
  const [videoJobs, setVideoJobs] = useState<Record<string, VideoJob>>({});
  // HD 720p by default (lightest, smoothest on phones); the uploader can choose Full HD 1080p. Remembered on this device.
  const [videoQuality, setVideoQuality] = useState<ArVideoQuality>(DEFAULT_AR_VIDEO_QUALITY);
  useEffect(() => {
    const saved = window.localStorage.getItem("shothut.arVideoQuality");
    if (saved === "hd" || saved === "full_hd") setVideoQuality(saved);
  }, []);
  const chooseVideoQuality = (q: ArVideoQuality) => {
    setVideoQuality(q);
    window.localStorage.setItem("shothut.arVideoQuality", q);
  };
  const [photoMode, setPhotoMode] = useState<"single" | "spread">("single");
  const [publishing, setPublishing] = useState<{ fraction: number; label: string } | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [vitState, setVitState] = useState<"idle" | "loading" | "ready" | "failed">("idle");

  const viewerUrl = `${publicBase ?? (typeof window !== "undefined" ? window.location.origin : "")}/v/${project.id}`;
  const locked = !!blockReason;

  // ---------- Serialized saves (never lose an edit, never race) ----------
  const latest = useRef({ targets, ctas, pano });
  latest.current = { targets, ctas, pano };
  const chain = useRef<Promise<void>>(Promise.resolve());
  const persist = useCallback(
    (next: { targets?: SceneTarget[]; ctas?: SceneCta[]; pano?: { id: string | null; url: string | null } }, targetsChanged: boolean) => {
      const merged = { ...latest.current, ...next };
      latest.current = merged;
      if (next.targets) setTargets(next.targets);
      if (next.ctas) setCtas(next.ctas);
      if (next.pano) setPano(next.pano);
      if (targetsChanged) setNeedsCompile(true);
      chain.current = chain.current.then(async () => {
        const input: SceneInputT = {
          targets: merged.targets.map((t) => ({
            id: t.id, label: t.label, crop_asset_id: t.crop_asset_id, width: t.width, height: t.height,
            trackability: t.trackability, video_asset_id: t.video_asset_id, effect: t.effect, feather: t.feather,
          })),
          ctas: merged.ctas,
          panorama_asset_id: merged.pano.id,
        };
        const r = await saveScene(project.id, input, { targetsChanged });
        if (!r.ok) toast(r.error, "error");
      });
      return chain.current;
    },
    [project.id, toast],
  );

  // ---------- ViT model (look-alike check + index) ----------
  const ensureVit = useCallback(async (): Promise<boolean> => {
    if (vitState === "ready") return true;
    if (vitState === "failed") return false;
    setVitState("loading");
    try {
      await loadVit();
      setVitState("ready");
      return true;
    } catch {
      setVitState("failed");
      toast("Look-alike check isn't available on this device. Albums still work.", "info");
      return false;
    }
  }, [vitState, toast]);

  // ---------- Photos ----------
  const addPhotoSources = useCallback(
    async (items: { name: string; get: () => Promise<ImageBitmap> }[]) => {
      if (locked) return toast(blockReason!, "error");
      const room = MAX_PHOTOS - latest.current.targets.length;
      if (room <= 0) return toast(`An album can have up to ${MAX_PHOTOS} photos.`, "error");
      const list = items.slice(0, room);
      if (items.length > room) toast(`Only the first ${room} photos were added (limit ${MAX_PHOTOS}).`, "info");
      setPhotoJob({ done: 0, total: list.length, label: "Preparing…" });
      const withVit = await ensureVit();
      let added = 0;
      for (const [i, item] of list.entries()) {
        try {
          setPhotoJob({ done: i, total: list.length, label: `Analysing ${item.name}` });
          const bmp = await item.get();
          const ph = await processPhoto(bmp, { withEmbedding: withVit });
          bmp.close();
          setPhotoJob({ done: i, total: list.length, label: `Uploading ${item.name}` });
          const asset = await uploadAsset({
            projectId: project.id,
            assetType: "target_crop",
            blob: ph.blob,
            contentType: "image/jpeg",
            targetIndex: latest.current.targets.length,
            vitEmbedding: ph.embedding,
            trackability: ph.stars,
          });
          const t: SceneTarget = {
            id: asset.id, label: baseName(item.name).slice(0, 120), crop_asset_id: asset.id, crop_url: asset.public_url,
            width: ph.width, height: ph.height, trackability: ph.stars, video_asset_id: null, video_url: null,
            poster_url: asset.public_url, effect: "none", feather: 0.06,
          };
          if (ph.embedding) setEmbeddings((e) => ({ ...e, [asset.id]: ph.embedding! }));
          await persist({ targets: [...latest.current.targets, t] }, true);
          added++;
        } catch (e) {
          toast(errorMessage(e), "error");
          if (/storage|quota|locked|recharge|renew/i.test(errorMessage(e))) break;
        }
      }
      setPhotoJob(null);
      if (added) toast(`${added} photo${added > 1 ? "s" : ""} added`);
    },
    [blockReason, ensureVit, locked, persist, project.id, toast],
  );

  const onFiles = (files: FileList | File[]) =>
    addPhotoSources(Array.from(files).filter((f) => f.type.startsWith("image/")).map((f) => ({ name: f.name, get: () => decodeFile(f) })));

  const onSpread = (file: File, boxes: Box[]) =>
    addPhotoSources(boxes.map((b, i) => ({ name: `${baseName(file.name)}-${String(i + 1).padStart(2, "0")}`, get: () => cropFile(file, b) })));

  const removePhoto = async (t: SceneTarget) => {
    try {
      await persist({ targets: latest.current.targets.filter((x) => x.id !== t.id) }, true);
      await deleteAsset(t.crop_asset_id);
      if (t.video_asset_id) await deleteAsset(t.video_asset_id);
      router.refresh();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  // Import photos picked in a live event ("Create AR album from selected photos").
  const imported = useRef(false);
  useEffect(() => {
    const ev = params.get("fromEvent");
    const ids = params.get("photos");
    if (imported.current || !ev || !ids || is360) return;
    imported.current = true;
    router.replace(`/studio/projects/${project.id}?step=2`);
    void (async () => {
      const res = await fetch(`/api/events/${ev}/photos?ids=${encodeURIComponent(ids)}`);
      if (!res.ok) return toast("Couldn't load the selected event photos.", "error");
      const { photos } = (await res.json()) as { photos: { id: string; thumb_url: string; original_filename: string | null }[] };
      await addPhotoSources(
        photos.map((p, i) => ({
          name: p.original_filename ?? `event-photo-${i + 1}`,
          get: async () => createImageBitmap(await (await fetch(p.thumb_url)).blob()),
        })),
      );
    })();
  }, [addPhotoSources, is360, params, project.id, router, toast]);

  const lookalikes = useMemo(() => {
    const withEmb = targets.map((t, i) => ({ i, e: embeddings[t.crop_asset_id] })).filter((x): x is { i: number; e: number[] } => !!x.e);
    return ambiguousPairs(withEmb.map((x) => x.e), 0.9).map((p) => ({ a: withEmb[p.a]!.i, b: withEmb[p.b]!.i, score: p.score }));
  }, [targets, embeddings]);
  const lookalikeSet = new Set(lookalikes.flatMap((p) => [p.a, p.b]));

  // ---------- Videos ----------
  const attachVideo = useCallback(
    async (t: SceneTarget, file: File) => {
      if (locked) return toast(blockReason!, "error");
      const setJob = (j: VideoJob | null) =>
        setVideoJobs((m) => {
          const n = { ...m };
          if (j) n[t.id] = j;
          else delete n[t.id];
          return n;
        });
      try {
        setJob({ label: "Reading video…", fraction: 0 });
        const prepared = await prepareVideo(file, { quality: videoQuality, onProgress: (f, label) => setJob({ label, fraction: f }) });
        setJob({ label: "Uploading…", fraction: 0 });
        const asset = await uploadAsset({
          projectId: project.id,
          assetType: "video_mp4",
          blob: prepared.blob,
          contentType: "video/mp4",
          onProgress: (f) => setJob({ label: `Uploading ${Math.round(f * 100)}%`, fraction: f }),
        });
        const old = latest.current.targets.find((x) => x.id === t.id)?.video_asset_id;
        await persist(
          { targets: latest.current.targets.map((x) => (x.id === t.id ? { ...x, video_asset_id: asset.id, video_url: asset.public_url } : x)) },
          false,
        );
        if (old) await deleteAsset(old).catch(() => undefined);
        toast(`Video attached to ${t.label || "photo"}`);
        router.refresh();
      } catch (e) {
        toast(errorMessage(e), "error");
      } finally {
        setJob(null);
      }
    },
    [blockReason, locked, persist, project.id, router, toast, videoQuality],
  );

  const removeVideo = async (t: SceneTarget) => {
    const old = t.video_asset_id;
    await persist({ targets: latest.current.targets.map((x) => (x.id === t.id ? { ...x, video_asset_id: null, video_url: null } : x)) }, false);
    if (old) await deleteAsset(old).catch((e: unknown) => toast(errorMessage(e), "error"));
    router.refresh();
  };

  const bulkMatch = async (files: FileList) => {
    const vids = Array.from(files).filter((f) => f.type.startsWith("video/") || /\.(mp4|mov)$/i.test(f.name));
    const pending = new Map(latest.current.targets.map((t) => [t.id, t]));
    const pairs: { t: SceneTarget; f: File }[] = [];
    for (const f of vids) {
      const k = matchKey(f.name);
      let hit = [...pending.values()].find((t) => matchKey(t.label).exact === k.exact);
      if (!hit && k.num !== null) hit = [...pending.values()].find((t) => matchKey(t.label).num === k.num);
      if (hit) {
        pairs.push({ t: hit, f });
        pending.delete(hit.id);
      }
    }
    if (!pairs.length) return toast("No filenames matched. Name videos like the photos (01.jpg ↔ 01.mp4).", "error");
    toast(`Matched ${pairs.length} of ${vids.length} videos. Processing…`, "info");
    for (const { t, f } of pairs) await attachVideo(t, f); // sequential: keeps phones cool and memory flat
  };

  // ---------- 360 panorama ----------
  const uploadPano = async (file: File) => {
    if (locked) return toast(blockReason!, "error");
    if (!/^image\/(jpeg|webp)$/.test(file.type)) return toast("Use an equirectangular JPG or WebP.", "error");
    setPhotoJob({ done: 0, total: 1, label: "Uploading panorama…" });
    try {
      const asset = await uploadAsset({ projectId: project.id, assetType: "vr_360_panorama", blob: file, contentType: file.type, onProgress: (f) => setPhotoJob({ done: f, total: 1, label: `Uploading ${Math.round(f * 100)}%` }) });
      const old = latest.current.pano.id;
      await persist({ pano: { id: asset.id, url: asset.public_url } }, false);
      if (old) await deleteAsset(old).catch(() => undefined);
      router.refresh();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setPhotoJob(null);
    }
  };

  // ---------- Compile & publish ----------
  const compileAndPublish = async () => {
    if (locked) return toast(blockReason!, "error");
    await chain.current;
    try {
      let mindId: string | null = null;
      let vitId: string | null = null;
      if (!is360) {
        if (!targets.length) return toast("Add at least one photo first.", "error");
        setPublishing({ fraction: 0.02, label: "Loading AR compiler…" });
        const lib = await loadMindAR();
        const images = await Promise.all(targets.map((t) => loadImage(t.crop_url)));
        const compiler = new lib.Compiler();
        await compiler.compileImageTargets(images, (p) => setPublishing({ fraction: 0.05 + (p / 100) * 0.6, label: `Compiling AR targets ${Math.round(p)}%` }));
        const data = compiler.exportData();
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        setPublishing({ fraction: 0.68, label: "Uploading AR bundle…" });
        const mind = await uploadAsset({ projectId: project.id, assetType: "mind_bundle", blob: new Blob([bytes.slice().buffer], { type: "application/octet-stream" }), contentType: "application/octet-stream" });
        mindId = mind.id;

        setPublishing({ fraction: 0.75, label: "Building recognition index…" });
        if (await ensureVit()) {
          const vectors: number[][] = [];
          for (const [i, t] of targets.entries()) {
            let v = embeddings[t.crop_asset_id];
            if (!v) {
              const c = document.createElement("canvas");
              const img = images[i]!;
              const s = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
              c.width = Math.round(img.naturalWidth * s);
              c.height = Math.round(img.naturalHeight * s);
              c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
              v = Array.from(await embedReference(c));
            }
            vectors.push(v);
            setPublishing({ fraction: 0.75 + 0.15 * ((i + 1) / targets.length), label: `Indexing photo ${i + 1} of ${targets.length}` });
          }
          const look: number[][] = targets.map(() => []);
          for (const p of ambiguousPairs(vectors, 0.85)) {
            look[p.a]!.push(p.b);
            look[p.b]!.push(p.a);
          }
          const index: VitIndexFile = { model: VIT_MODEL, dim: vectors[0]?.length ?? 0, vectors, lookalikes: look };
          const vit = await uploadAsset({ projectId: project.id, assetType: "vit_index", blob: new Blob([JSON.stringify(index)], { type: "application/json" }), contentType: "application/json" });
          vitId = vit.id;
        }
      }
      setPublishing({ fraction: 0.95, label: "Going live…" });
      const r = await publishProject(project.id, mindId, vitId);
      if (!r.ok) throw new Error(r.error);
      setNeedsCompile(false);
      setStatus("published");
      setQrOpen(true);
      toast("Album published");
      router.refresh();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setPublishing(null);
    }
  };

  const videosDone = targets.filter((t) => t.video_url).length;
  const go = (n: number) => {
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="max-w-5xl">
      <div className="mb-5 flex items-center gap-3">
        <Link href="/studio" className="glass grid h-11 w-11 shrink-0 place-items-center rounded-full" aria-label="Back to albums"><ArrowLeft className="h-5 w-5" /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-extrabold tracking-tight md:text-2xl">{project.title}</h1>
          <p className="flex flex-wrap items-center gap-2 text-xs text-white/55">
            {status === "published" ? <Badge tone="good">Live</Badge> : <Badge>Draft</Badge>}
            <span suppressHydrationWarning>{countdownLabel(project.expires_at)}</span>
            {project.client_name ? <span>· {project.client_name}</span> : null}
          </p>
        </div>
        {status === "published" ? (
          <div className="flex gap-2">
            <Button variant="glass" size="icon" onClick={() => setQrOpen(true)} aria-label="QR code"><QrCode className="h-5 w-5" /></Button>
            <ButtonLink href={`/v/${project.id}`} target="_blank" variant="glass" size="icon" aria-label="Preview"><Eye className="h-5 w-5" /></ButtonLink>
          </div>
        ) : null}
      </div>

      {/* Stepper */}
      <ol className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4">
        {steps.map((label, i) => {
          const n = i + 1;
          return (
            <li key={label} className="shrink-0">
              <button
                onClick={() => go(n)}
                className={cn("flex h-11 items-center gap-2 rounded-full pl-1.5 pr-4 text-sm font-semibold transition", step === n ? "bg-white text-ink-950" : "bg-white/8 text-white/70 hover:bg-white/12")}
              >
                <span className={cn("grid h-8 w-8 place-items-center rounded-full text-xs", step === n ? "bg-brand-gradient text-on-brand" : "bg-white/10")}>{n}</span>
                {label}
              </button>
            </li>
          );
        })}
      </ol>

      {blockReason ? (
        <Card className="mb-5 flex items-center gap-3 border-warn/30 bg-warn/10">
          <AlertTriangle className="h-5 w-5 shrink-0 text-warn" />
          <p className="flex-1 text-sm">{blockReason}</p>
        </Card>
      ) : null}

      {/* Step 1: details */}
      {step === 1 ? (
        <Card>
          <ProjectDetailsForm
            showSubClient={flags.enable_sub_clients}
            lockType
            submitLabel="Save and continue"
            initial={{
              title: project.title,
              client_name: project.client_name ?? "",
              client_whatsapp: project.client_whatsapp ?? "",
              event_date: project.event_date ?? "",
              sub_client_name: project.sub_client_name ?? "",
              project_type: project.project_type,
              expires_local: project.expires_at ? toLocalInput(new Date(project.expires_at)) : "",
              auto_whatsapp_remind: project.auto_whatsapp_remind,
            } satisfies DetailsValue}
            onSubmit={async (v) => {
              const r = await updateProjectDetails(project.id, toActionInput(v));
              if (!r.ok) return toast(r.error, "error");
              toast("Saved");
              router.refresh();
              go(2);
            }}
          />
        </Card>
      ) : null}

      {/* Step 2: photos */}
      {step === 2 && !is360 ? (
        <div className="space-y-4">
          <Card>
            <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-white/6 p-1">
              {(["single", "spread"] as const).map((m) => (
                <button key={m} onClick={() => setPhotoMode(m)} className={cn("flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold", photoMode === m ? "bg-white text-ink-950" : "text-white/70")}>
                  {m === "single" ? <Images className="h-4 w-4" /> : <Layers className="h-4 w-4" />}
                  {m === "single" ? "Single photos" : "12×36 spread"}
                </button>
              ))}
            </div>
            {photoMode === "single" ? (
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void onFiles(e.dataTransfer.files);
                }}
                className={cn("flex cursor-pointer flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-white/15 px-6 py-12 text-center transition hover:border-[var(--brand)]", (photoJob || locked) && "pointer-events-none opacity-60")}
              >
                <Upload className="h-8 w-8 text-white/60" />
                <span className="font-semibold">Drop photos here or tap to choose</span>
                <span className="text-sm text-white/55">1–{MAX_PHOTOS} photos · JPG, PNG or WebP · the exact prints guests will scan</span>
                <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { if (e.target.files) void onFiles(e.target.files); e.target.value = ""; }} />
              </label>
            ) : (
              <SpreadCropper disabled={!!photoJob || locked} onCrop={onSpread} />
            )}
            {photoJob ? (
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> {photoJob.label}</span><span className="text-white/55">{photoJob.done}/{photoJob.total}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="bg-brand-gradient h-full transition-[width]" style={{ width: `${(photoJob.done / photoJob.total) * 100}%` }} /></div>
                {vitState === "loading" ? <p className="text-xs text-white/50">Loading the recognition model (one-time download)…</p> : null}
              </div>
            ) : null}
          </Card>

          {lookalikes.length ? (
            <Card className="flex gap-3 border-warn/25 bg-warn/8">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
              <div className="text-sm">
                <p className="font-semibold">Some photos look alike</p>
                <p className="text-white/65">
                  {lookalikes.slice(0, 3).map((p) => `#${p.a + 1} & #${p.b + 1}`).join(", ")}
                  {lookalikes.length > 3 ? ` and ${lookalikes.length - 3} more` : ""} look very similar. They still work, but guests may need to hold the phone closer.
                </p>
              </div>
            </Card>
          ) : null}

          {targets.length ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {targets.map((t, i) => (
                <Card key={t.id} className="overflow-hidden p-0">
                  <div className="relative">
                    <img src={t.crop_url} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover" />
                    <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-bold">#{i + 1}</span>
                    {lookalikeSet.has(i) ? <Badge tone="warn" className="absolute right-2 top-2">Look-alike</Badge> : null}
                    <button onClick={() => void removePhoto(t)} className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full bg-black/60 hover:bg-bad/80" aria-label={`Remove photo ${i + 1}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 px-3 py-2">
                    <p className="truncate text-xs text-white/65">{t.label}</p>
                    <Stars n={t.trackability} />
                  </div>
                </Card>
              ))}
            </div>
          ) : null}
          <StepNav onBack={() => go(1)} onNext={() => go(3)} nextLabel="Attach videos" nextDisabled={!targets.length} />
        </div>
      ) : null}

      {/* Step 2 (360): panorama */}
      {step === 2 && is360 ? (
        <div className="space-y-4">
          <Card className="space-y-4">
            {pano.url ? <img src={pano.url} alt="Panorama" className="aspect-[2/1] w-full rounded-2xl object-cover" /> : null}
            <label className={cn("flex cursor-pointer flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-white/15 px-6 py-10 text-center hover:border-[var(--brand)]", (photoJob || locked) && "pointer-events-none opacity-60")}>
              <Upload className="h-8 w-8 text-white/60" />
              <span className="font-semibold">{pano.url ? "Replace" : "Upload"} 360° panorama</span>
              <span className="text-sm text-white/55">Equirectangular JPG/WebP (2:1), up to 80 MB</span>
              <input type="file" accept="image/jpeg,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadPano(f); }} />
            </label>
            {photoJob ? <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> {photoJob.label}</p> : null}
          </Card>
          <StepNav onBack={() => go(1)} onNext={() => go(3)} nextLabel="Publish" nextDisabled={!pano.url} />
        </div>
      ) : null}

      {/* Step 3: photo ↔ video pairs */}
      {step === 3 && !is360 ? (
        <div className="space-y-4">
          <Card className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1 space-y-2">
              <p className="font-bold">{videosDone} of {targets.length} photos have a video</p>
              <div role="radiogroup" aria-label="Video quality" className="inline-flex rounded-2xl border border-white/10 bg-white/[0.04] p-1 text-sm">
                {([
                  ["hd", "HD 720p", "Smoothest on phones"],
                  ["full_hd", "Full HD 1080p", "Sharper, more data"],
                ] as const).map(([q, label, hint]) => (
                  <button
                    key={q}
                    type="button"
                    role="radio"
                    aria-checked={videoQuality === q}
                    disabled={locked || Object.keys(videoJobs).length > 0}
                    onClick={() => chooseVideoQuality(q)}
                    className={cn(
                      "flex flex-col items-start rounded-xl px-3 py-1.5 text-left transition-colors disabled:opacity-50",
                      videoQuality === q ? "bg-white/12 text-white" : "text-white/60 hover:text-white",
                    )}
                  >
                    <span className="font-semibold">{label}</span>
                    <span className="text-xs text-white/50">{hint}</span>
                  </button>
                ))}
              </div>
            </div>
            <label className={cn("bg-brand-gradient text-on-brand flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl px-5 text-[15px] font-semibold", locked && "pointer-events-none opacity-50")}>
              <FileCheck2 className="h-4 w-4" /> Bulk match by filename
              <input type="file" multiple accept="video/*" className="sr-only" onChange={(e) => { if (e.target.files) void bulkMatch(e.target.files); e.target.value = ""; }} />
            </label>
          </Card>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {targets.map((t, i) => (
              <VideoPairCard
                key={t.id}
                n={i + 1}
                target={t}
                job={videoJobs[t.id]}
                shaders={flags.enable_3d_shaders}
                disabled={locked}
                onAttach={(f) => void attachVideo(t, f)}
                onRemove={() => void removeVideo(t)}
                onChange={(patch) => void persist({ targets: latest.current.targets.map((x) => (x.id === t.id ? { ...x, ...patch } : x)) }, false)}
              />
            ))}
          </div>
          <StepNav onBack={() => go(2)} onNext={() => go(4)} nextLabel="Review & publish" />
        </div>
      ) : null}

      {/* Final step: publish */}
      {step === lastStep ? (
        <div className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-lg font-bold">Ready to go live?</h2>
            {is360 ? (
              <Check ok={!!pano.url} text="360° panorama uploaded" />
            ) : (
              <>
                <Check ok={targets.length > 0} text={`${targets.length} photo${targets.length === 1 ? "" : "s"} added`} />
                <Check ok={videosDone === targets.length && targets.length > 0} warn={videosDone < targets.length} text={`${videosDone}/${targets.length} photos have a video`} />
                <Check ok={!needsCompile} warn={needsCompile} text={needsCompile ? (status === "published" ? "Photos changed — publish again to update the AR (guests keep the current version until then)" : "AR targets will be compiled now") : "AR targets compiled and up to date"} />
              </>
            )}
            <Check ok text={`Expiry: ${countdownLabel(project.expires_at)} (change in step 1)`} />
          </Card>

          {status === "published" ? (
            <DeviceBreakdown rows={viewDevices} hint={`${project.total_scans} scans so far. Each visit counts once.`} />
          ) : null}

          <CtaEditor ctas={ctas} onChange={(c) => void persist({ ctas: c }, false)} />

          {publishing ? (
            <Card className="space-y-2">
              <p className="flex items-center gap-2 text-sm font-semibold"><Loader2 className="h-4 w-4 animate-spin" /> {publishing.label}</p>
              <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="bg-brand-gradient h-full transition-[width]" style={{ width: `${Math.round(publishing.fraction * 100)}%` }} /></div>
              <p className="text-xs text-white/50">Keep this tab open.</p>
            </Card>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button size="lg" className="flex-1" disabled={locked || (is360 ? !pano.url : !targets.length)} onClick={() => void compileAndPublish()}>
                <Rocket className="h-5 w-5" /> {status === "published" ? (needsCompile ? "Recompile & publish" : "Publish again") : "Compile & publish"}
              </Button>
              {status === "published" ? (
                <Button size="lg" variant="glass" onClick={() => setQrOpen(true)}><QrCode className="h-5 w-5" /> QR code</Button>
              ) : null}
            </div>
          )}
          <StepNav onBack={() => go(lastStep - 1)} />
        </div>
      ) : null}

      <QrShareSheet
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        url={viewerUrl}
        title={project.title}
        filename={project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "album"}
        whatsappTo={project.client_whatsapp}
        whatsappText={`Your AR album "${project.title}" is ready! Open this link, then point your camera at the photos:`}
      />
    </div>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="flex shrink-0 items-center gap-0.5" title={`Trackability ${n}/5`} aria-label={`Trackability ${n} of 5`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} className={cn("h-3 w-3", i < n ? "fill-warn text-warn" : "text-white/20")} />
      ))}
    </span>
  );
}

function Check({ ok, warn, text }: { ok: boolean; warn?: boolean; text: string }) {
  return (
    <p className="flex items-start gap-2 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" /> : warn ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-bad" />}
      <span className="text-white/80">{text}</span>
    </p>
  );
}

function StepNav({ onBack, onNext, nextLabel, nextDisabled }: { onBack?: () => void; onNext?: () => void; nextLabel?: string; nextDisabled?: boolean }) {
  return (
    <div className="flex justify-between gap-2 pt-2">
      {onBack ? <Button variant="ghost" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Back</Button> : <span />}
      {onNext ? <Button onClick={onNext} disabled={nextDisabled}>{nextLabel} <ArrowRight className="h-4 w-4" /></Button> : null}
    </div>
  );
}

const CTA_KINDS: { id: CtaKind; label: string; placeholder: string }[] = [
  { id: "whatsapp", label: "WhatsApp", placeholder: "+91 98765 43210" },
  { id: "order", label: "Order now", placeholder: "https://shop.example.com" },
  { id: "call", label: "Call", placeholder: "+91 98765 43210" },
  { id: "website", label: "Website", placeholder: "example.com" },
  { id: "instagram", label: "Instagram", placeholder: "@studio" },
];

function CtaEditor({ ctas, onChange }: { ctas: SceneCta[]; onChange: (c: SceneCta[]) => void }) {
  const [draft, setDraft] = useState<{ kind: CtaKind; label: string; value: string }>({ kind: "whatsapp", label: "Book this studio", value: "" });
  return (
    <Card className="space-y-3">
      <div>
        <h3 className="flex items-center gap-2 font-bold"><Link2 className="h-4 w-4" /> Buttons for guests</h3>
        <p className="text-sm text-white/55">Up to 2 buttons.</p>
      </div>
      {ctas.map((c) => (
        <div key={c.id} className="flex items-center gap-2 rounded-2xl bg-white/6 px-3 py-2">
          <Badge tone="brand">{CTA_KINDS.find((k) => k.id === c.kind)?.label}</Badge>
          <p className="min-w-0 flex-1 truncate text-sm"><b>{c.label}</b> <span className="text-white/50">· {c.value}</span></p>
          <button onClick={() => onChange(ctas.filter((x) => x.id !== c.id))} className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10" aria-label="Remove button"><Trash2 className="h-4 w-4" /></button>
        </div>
      ))}
      {ctas.length < 2 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[140px_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Select value={draft.kind} onChange={(e) => setDraft((d) => ({ ...d, kind: e.target.value as CtaKind }))} aria-label="Button type">
            {CTA_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </Select>
          <Field label="" className="[&>span:first-child]:hidden"><Input value={draft.label} maxLength={40} onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))} placeholder="Button text" aria-label="Button text" /></Field>
          <Field label="" className="[&>span:first-child]:hidden"><Input value={draft.value} maxLength={300} onChange={(e) => setDraft((d) => ({ ...d, value: e.target.value }))} placeholder={CTA_KINDS.find((k) => k.id === draft.kind)?.placeholder} aria-label="Button link" /></Field>
          <Button
            variant="glass"
            disabled={!draft.label.trim() || !draft.value.trim()}
            onClick={() => {
              onChange([...ctas, { id: crypto.randomUUID().slice(0, 8), kind: draft.kind, label: draft.label.trim(), value: draft.value.trim() }]);
              setDraft({ kind: "website", label: "", value: "" });
            }}
          >
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
