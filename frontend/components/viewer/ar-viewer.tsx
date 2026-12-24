"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CameraOff, Film, Flashlight, FlashlightOff, Home, Instagram, Loader2, MessageCircle, Pin, PinOff, Play, Volume2, VolumeX, X,
} from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { Sheet } from "@/frontend/components/ui/sheet";
import { ArEngine, CameraError, type PlaybackState, type TargetView } from "@/frontend/components/viewer/engine";
import { InAppBrowserNotice } from "@/frontend/components/viewer/in-app-browser";
import { brandStyle, themeClass } from "@/shared/branding";
import { addRecentAlbum } from "@/frontend/browser/native/recent";
import { reportTelemetry, track } from "@/frontend/browser/telemetry";
import { cn, ctaHref } from "@/shared/utils";
import type { SceneCta, ViewerManifest } from "@/shared/types";

type Phase = "intro" | "loading" | "scanning" | "camera-error" | "error";

export function ArViewer({ manifest }: { manifest: ViewerManifest }) {
  const { project, brand, features } = manifest;
  const containerRef = useRef<HTMLDivElement>(null);
  const camRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<HTMLVideoElement>(null);
  const engineRef = useRef<ArEngine | null>(null);

  const [phase, setPhase] = useState<Phase>("intro");
  const [progress, setProgress] = useState({ f: 0, label: "" });
  const [error, setError] = useState<string>("");
  const [cameraIssue, setCameraIssue] = useState<CameraError["kind"]>("denied");
  const [targets, setTargets] = useState<TargetView[]>([]);
  const [playback, setPlayback] = useState<PlaybackState>({ index: null, mode: "none", playing: false, muted: false, pinned: false });
  const [torch, setTorch] = useState<{ available: boolean; on: boolean }>({ available: false, on: false });
  const [drawer, setDrawer] = useState(false);
  const [inApp, setInApp] = useState(false);

  const moments = useMemo(() => project.scene.targets.map((t, i) => ({ t, i })).filter(({ t }) => !!t.video_url), [project.scene.targets]);
  const ctas = useMemo<SceneCta[]>(() => {
    const list = [...(project.scene.ctas ?? [])];
    if (!list.length && brand.whatsapp_number) list.push({ id: "book", kind: "whatsapp", label: `Book ${brand.name}`, value: brand.whatsapp_number });
    if (!list.length && brand.instagram_handle) list.push({ id: "ig", kind: "instagram", label: "Follow us", value: brand.instagram_handle });
    return list.slice(0, 2);
  }, [project.scene.ctas, brand]);

  useEffect(() => {
    setInApp(ArEngine.resolveEntryAndDeepLink().inAppBlocked);
    void addRecentAlbum({ id: project.id, title: project.title, studio: brand.name, color: brand.primary_color, logo: brand.logo_url });
    const key = `arl.scan.${project.id}`;
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      track(project.id, "scan");
    }
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [project.id, project.title, brand]);

  // Gesture-driven start: camera permission + iOS audio unlock in one tap.
  const start = useCallback(async () => {
    if (!containerRef.current || !camRef.current || !playerRef.current) return;
    setPhase("loading");
    const engine = new ArEngine(manifest, containerRef.current, camRef.current, playerRef.current, {
      onProgress: (f, label) => setProgress({ f, label }),
      onTargets: setTargets,
      onPlayback: setPlayback,
      onTorch: (available, on) => setTorch({ available, on }),
    });
    engineRef.current = engine;
    engine.unlockAudio();
    try {
      await Promise.all([engine.loadProjectManifestAndCache(), engine.initLowCpuCameraStream()]);
      await engine.start();
      setPhase("scanning");
    } catch (e) {
      engine.dispose();
      engineRef.current = null;
      if (e instanceof CameraError) {
        setCameraIssue(e.kind);
        setPhase("camera-error");
        reportTelemetry("camera_error", e.kind, project.id);
      } else {
        setError(e instanceof Error ? e.message : "Something went wrong.");
        setPhase("error");
        reportTelemetry("viewer_start_failed", String(e), project.id);
      }
    }
  }, [manifest, project.id]);

  const openCta = (c: SceneCta) => {
    if (features.enable_cta_analytics) track(project.id, "cta");
    window.open(ctaHref(c.kind, c.value), "_blank", "noopener");
  };

  const playMoment = (i: number) => {
    setDrawer(false);
    if (!engineRef.current) {
      // No camera session: play directly in the floating player.
      const t = project.scene.targets[i];
      const v = playerRef.current;
      if (!t?.video_url || !v) return;
      v.src = t.video_url;
      v.muted = false;
      void v.play().catch(() => undefined);
      setPlayback({ index: i, mode: "pip", playing: true, muted: false, pinned: false });
      return;
    }
    engineRef.current.playFromDrawer(i);
  };

  const closePlayer = () => {
    if (engineRef.current) engineRef.current.stopPlayback();
    else {
      playerRef.current?.pause();
      setPlayback({ index: null, mode: "none", playing: false, muted: false, pinned: false });
    }
  };

  const verifiedVisible = targets.filter((t) => t.state === "ok" && t.hasVideo);
  const showBadges = verifiedVisible.length > 1 || (verifiedVisible.length === 1 && playback.mode !== "ar");
  const pipTarget = playback.index !== null ? project.scene.targets[playback.index] : undefined;

  return (
    <div className={cn(themeClass(brand.theme_preset), "fixed inset-0 overflow-hidden bg-black text-white")} style={brandStyle(brand)}>
      <div ref={containerRef} className="absolute inset-0 overflow-hidden">
        <video ref={camRef} playsInline muted autoPlay className="absolute" />
      </div>

      {/* Scanning overlay */}
      {phase === "scanning" ? (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/60 to-transparent" />
          <header className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 px-4 safe-top">
            <div className="glass flex min-w-0 items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-4">
              <BrandMark logo={brand.logo_url} name={brand.name} size="h-8 w-8" />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold leading-tight">{project.title}</p>
                <p className="truncate text-[11px] text-white/60">{brand.name}</p>
              </div>
            </div>
            {torch.available ? (
              <button
                onClick={() => void engineRef.current?.setTorch(!torch.on)}
                aria-label={torch.on ? "Turn off flashlight" : "Turn on flashlight"}
                className={cn("glass grid h-11 w-11 shrink-0 place-items-center rounded-full", torch.on && "bg-white text-black")}
              >
                {torch.on ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
              </button>
            ) : null}
          </header>

          {targets.length === 0 && playback.mode !== "pip" ? (
            <div className="pointer-events-none absolute inset-x-0 top-[42%] flex flex-col items-center gap-3 text-center">
              <div className="relative h-40 w-56 rounded-3xl border-2 border-dashed border-white/50">
                <div className="animate-scan-line bg-brand-gradient absolute inset-x-4 h-0.5 rounded-full" />
              </div>
              <p className="glass rounded-full px-4 py-2 text-sm font-semibold">Point your camera at any photo</p>
            </div>
          ) : null}

          {targets.map((t) => {
            if (t.state !== "ok") {
              return (
                <div key={t.index} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2" style={{ left: t.x, top: t.y }}>
                  <span className="glass flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t.state === "retry" ? "Hold steady…" : "Recognising…"}
                  </span>
                </div>
              );
            }
            if (!showBadges || !t.hasVideo || (playback.mode === "ar" && playback.index === t.index)) return null;
            return (
              <button
                key={t.index}
                onClick={() => engineRef.current?.poolAndStreamVideoTexture(t.index)}
                className="bg-brand-gradient text-on-brand animate-pulse-ring absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold shadow-xl"
                style={{ left: t.x, top: t.y }}
              >
                <Play className="h-4 w-4 fill-current" /> Play memory
              </button>
            );
          })}

          {playback.mode === "ar" ? (
            <div className="absolute right-4 top-1/2 flex -translate-y-1/2 flex-col items-center gap-3">
              <button onClick={() => engineRef.current?.toggleMute()} className="glass grid h-11 w-11 place-items-center rounded-full" aria-label={playback.muted ? "Unmute" : "Mute"}>
                {playback.muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
              <button
                onClick={() => engineRef.current?.setPinned(true)}
                className="glass flex h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold"
                aria-label="Pin video to the screen to watch hands-free"
              >
                <Pin className="h-4 w-4" /> Pin
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {/* Shared player: hidden while rendered on the photo, visible as a floating PiP card */}
      <div
        className={cn(
          "absolute z-50 overflow-hidden rounded-3xl shadow-2xl transition-all duration-300",
          playback.mode === "pip" ? "glass-strong bottom-28 left-4 right-4 mx-auto max-w-sm p-2 opacity-100" : "pointer-events-none -left-[9999px] top-0 h-px w-px opacity-0",
        )}
      >
        <video ref={playerRef} playsInline crossOrigin="anonymous" preload="metadata" controls={playback.mode === "pip"} className="aspect-video w-full rounded-2xl bg-black object-contain" />
        {playback.mode === "pip" ? (
          <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-2">
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{pipTarget?.label || "Memory"}</p>
            {engineRef.current && playback.pinned ? (
              <button
                onClick={() => engineRef.current?.setPinned(false)}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-semibold"
                aria-label="Unpin: show the video on the photo again"
              >
                <PinOff className="h-3.5 w-3.5" /> Unpin
              </button>
            ) : null}
            <button onClick={closePlayer} className="grid h-9 w-9 place-items-center rounded-full bg-white/10" aria-label="Close video">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Bottom dock: moments + studio CTA */}
      {phase === "scanning" || phase === "camera-error" || phase === "error" ? (
        <div className="absolute inset-x-0 bottom-0 z-20 px-4 safe-bottom">
          <div className="glass-strong mx-auto flex max-w-md items-center gap-2 rounded-[26px] p-2">
            {moments.length ? (
              <Button variant="glass" size="md" className="flex-1" onClick={() => setDrawer(true)}>
                <Film className="h-4 w-4" /> All moments
              </Button>
            ) : null}
            {ctas.map((c) => (
              <Button key={c.id} size="md" className="flex-1" onClick={() => openCta(c)}>
                {c.kind === "instagram" ? <Instagram className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
                <span className="truncate">{c.label}</span>
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Intro: one tap starts camera + sound */}
      {phase === "intro" || phase === "loading" ? (
        <div className="app-bg absolute inset-0 z-40 flex flex-col items-center justify-between px-6 pb-10 pt-16 text-center safe-top">
          <Link href="/" className="glass absolute left-4 top-4 grid h-11 w-11 place-items-center rounded-full" aria-label="Home">
            <Home className="h-5 w-5" />
          </Link>
          <div className="mt-10 flex flex-col items-center">
            <BrandMark logo={brand.logo_url} name={brand.name} size="h-20 w-20" rounded="rounded-3xl" />
            <p className="mt-4 text-sm font-semibold text-white/60">{brand.name} presents</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{project.title}</h1>
            <p className="mt-4 max-w-xs text-[15px] text-white/60">Point your camera at a photo in your album and watch the moment play.</p>
          </div>
          <div className="w-full max-w-sm space-y-3">
            {phase === "loading" ? (
              <div className="space-y-2">
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div className="bg-brand-gradient h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.round(progress.f * 100)}%` }} />
                </div>
                <p className="text-sm text-white/60">{progress.label}</p>
              </div>
            ) : (
              <Button size="lg" className="w-full text-[17px]" onClick={() => void start()}>
                <Play className="h-5 w-5" /> Start AR &amp; sound
              </Button>
            )}
            {moments.length && phase === "intro" ? (
              <Button variant="glass" className="w-full" onClick={() => setDrawer(true)}>
                <Film className="h-4 w-4" /> Watch all moments
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {phase === "camera-error" || phase === "error" ? (
        <div className="absolute inset-0 z-10 grid place-items-center px-6 pb-28">
          <div className="glass-strong max-w-sm space-y-3 rounded-[28px] p-6 text-center">
            <CameraOff className="mx-auto h-9 w-9 text-white/70" />
            <h2 className="text-lg font-bold">
              {phase === "error" ? "Couldn't start AR" : cameraIssue === "denied" ? "Camera access is off" : "Camera not available"}
            </h2>
            <p className="text-sm text-white/60">
              {phase === "error"
                ? error
                : cameraIssue === "denied"
                  ? "Allow camera access for this site in your browser settings, then tap Try again."
                  : "Open this link in Chrome or Safari on your phone."}
            </p>
            <Button className="w-full" onClick={() => void start()}>Try again</Button>
          </div>
        </div>
      ) : null}

      <Sheet open={drawer} onClose={() => setDrawer(false)} title="All moments">
        <div className="grid grid-cols-2 gap-3">
          {moments.map(({ t, i }, n) => (
            <button key={t.id} onClick={() => playMoment(i)} className="group relative overflow-hidden rounded-2xl bg-white/5 text-left">
              <img src={t.crop_url} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover transition group-active:scale-95" />
              <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
              <span className="bg-brand-gradient text-on-brand absolute bottom-2 left-2 grid h-9 w-9 place-items-center rounded-full">
                <Play className="h-4 w-4 fill-current" />
              </span>
              <span className="absolute bottom-3 left-12 right-2 truncate text-xs font-semibold">{t.label || `Moment ${n + 1}`}</span>
            </button>
          ))}
        </div>
      </Sheet>

      {inApp && phase === "intro" ? <InAppBrowserNotice onClose={() => setInApp(false)} /> : null}
    </div>
  );
}

function BrandMark({ logo, name, size, rounded = "rounded-full" }: { logo: string | null; name: string; size: string; rounded?: string }) {
  return logo ? (
    <img src={logo} alt="" className={cn(size, rounded, "shrink-0 object-cover")} />
  ) : (
    <span className={cn(size, rounded, "bg-brand-gradient text-on-brand grid shrink-0 place-items-center font-extrabold")}>{name.slice(0, 1)}</span>
  );
}
