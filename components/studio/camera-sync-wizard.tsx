"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, Camera, Check, ChevronRight, Copy, ExternalLink, Loader2, Search, Smartphone, Star, Unplug, Wifi,
} from "lucide-react";
import { StatusTag } from "@/components/events/event-status";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  BRAND_APP, BRANDS, CAMERAS, cameraById, familyOf, fillStep, FAMILIES, modeOf, searchCameras, type CameraBrand, type CameraModel, type StepValues,
} from "@/lib/camera/catalog";
import { cn } from "@/lib/utils";

/** Mirrors CameraSync in lib/camera/sync.ts (that module is server-only). */
export interface CameraSyncView {
  id: string;
  label: string;
  brand: CameraBrand | null;
  model: string | null;
  connection: "direct_ftp" | "phone_bridge" | null;
  syncCode: string | null;
  ftpUsername: string | null;
  password: string | null;
  status: "waiting" | "connected" | "syncing" | "idle";
  photos: number;
  lastSeenAt: string | null;
  lastUploadAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface SavedCamera {
  id: string;
  model_id: string;
  label: string;
}

interface SyncInfo {
  cameras: CameraSyncView[];
  limit: number;
  ftp: { host: string; port: number; secure: boolean };
  syncBase: string;
}

type Filter = CameraBrand | "All" | "bridge";
type Step = "choose" | "code";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "All", label: "All" },
  ...BRANDS.filter((b) => b !== "Other").map((b) => ({ id: b as Filter, label: b })),
  { id: "Other", label: "Other" },
  { id: "bridge", label: "USB-C / SD card" },
];

const POLL_MS = 4000;
const CAMERAS_BY_MODEL = new Map(CAMERAS.map((c) => [c.model, c]));

/** Renders **bold** segments (menu names and values to set). */
function Rich({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i} className="font-semibold text-white">{p}</b> : <span key={i}>{p}</span>))}</>;
}

function ModePill({ mode, className }: { mode: "direct_ftp" | "phone_bridge"; className?: string }) {
  return mode === "direct_ftp" ? (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-md bg-white/[0.06] px-2 text-[11px] font-semibold text-white/85 ring-1 ring-inset ring-edge", className)}>
      <Wifi className="h-3 w-3 text-[var(--gold)]" /> Direct Wi-Fi
    </span>
  ) : (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-md bg-white/[0.06] px-2 text-[11px] font-semibold text-white/85 ring-1 ring-inset ring-edge", className)}>
      <Smartphone className="h-3 w-3 text-[var(--gold)]" /> Via phone / laptop
    </span>
  );
}

function ago(iso: string | null): string {
  if (!iso) return "";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

function StatusLine({ cam }: { cam: CameraSyncView }) {
  const name = cam.model || cam.label;
  if (cam.status === "syncing")
    return (
      <p className="flex items-center gap-2 text-sm font-semibold text-white">
        <StatusTag label="Syncing" tone="good" /> {cam.photos} photo{cam.photos === 1 ? "" : "s"} so far
      </p>
    );
  if (cam.status === "connected")
    return (
      <p className="flex items-center gap-2 text-sm font-semibold text-white">
        <StatusTag label="Connected" tone="warn" /> {cam.photos ? `${cam.photos} photos synced` : `${name} reached the server. Take a photo to test.`}
      </p>
    );
  if (cam.status === "idle")
    return (
      <p className="flex items-center gap-2 text-sm text-white/70">
        <StatusTag label="Idle" tone="bad" /> {cam.photos} photo{cam.photos === 1 ? "" : "s"} synced, last {ago(cam.lastUploadAt)}
      </p>
    );
  return (
    <p className="flex items-center gap-2 text-sm text-amber-100">
      <Loader2 className="h-4 w-4 animate-spin" /> Waiting for the first photo from {name}…
    </p>
  );
}

/**
 * Choose the camera, then connect and test on one setup screen.
 * Cameras with built-in FTP upload by themselves; any other camera goes through a phone or laptop.
 */
export function CameraSyncWizard({
  eventId,
  gallerySlug,
  open,
  onClose,
  saved,
  blockReason,
  onChange,
}: {
  eventId: string;
  gallerySlug: string;
  open: boolean;
  onClose: () => void;
  saved: SavedCamera[];
  blockReason: string | null;
  /** Live count changed (for the event header badge). */
  onChange?: (live: number, limit: number) => void;
}) {
  const toast = useToast();
  const [info, setInfo] = useState<SyncInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("choose");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [picked, setPicked] = useState<CameraModel | null>(null);
  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/events/${eventId}/camera-sync`, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const body = (await res.json()) as SyncInfo & { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't load cameras.");
      setInfo(body);
      setLoadError(null);
      onChange?.(body.cameras.length, body.limit);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load cameras.");
    }
  }, [eventId, onChange]);

  // Live status while the wizard is open.
  useEffect(() => {
    if (!open) return;
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), POLL_MS);
    return () => clearInterval(t);
  }, [open, load]);

  useEffect(() => {
    if (open) return;
    setStep("choose");
    setPicked(null);
    setActiveId(null);
    setQuery("");
    setLabel("");
  }, [open]);

  const active = info?.cameras.find((c) => c.id === activeId) ?? null;
  const activeModel = useMemo(() => {
    if (!active) return null;
    return CAMERAS_BY_MODEL.get(active.model ?? "") ?? null;
  }, [active]);
  const results = useMemo(() => searchCameras(query, filter), [query, filter]);
  const live = info?.cameras.length ?? 0;
  const limit = info?.limit ?? 0;
  const full = !!info && live >= limit;

  const values: StepValues | null =
    active && info
      ? {
          host: info.ftp.host,
          port: info.ftp.port,
          user: active.ftpUsername ?? "",
          password: active.password ?? "",
          code: active.syncCode ?? "000000",
          secure: info.ftp.secure,
          brand: active.brand ?? "Other",
        }
      : null;
  const bridgeLink = active?.connection === "phone_bridge" && info && active.syncCode && active.password ? `${info.syncBase}#sync=${active.syncCode}&k=${active.password}` : null;

  useEffect(() => {
    setQr(null);
    if (!bridgeLink) return;
    let alive = true;
    void import("@/lib/qr").then(({ qrPng }) => qrPng(bridgeLink, 480)).then((png) => alive && setQr(png));
    return () => {
      alive = false;
    };
  }, [bridgeLink]);

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`);
    } catch {
      toast("Couldn't copy. Select the text and copy it manually.", "error");
    }
  }

  async function connect(camera: CameraModel, phoneBridge = false, cameraLabel = label) {
    setCreating(true);
    try {
      const res = await fetch(`/api/events/${eventId}/camera-sync`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ camera_id: camera.id, label: cameraLabel.trim() || undefined, phone_bridge: phoneBridge || undefined }),
      });
      const body = (await res.json()) as { camera?: CameraSyncView; error?: string };
      if (!res.ok || !body.camera) return toast(body.error ?? "Couldn't connect the camera. Try again.", "error");
      setInfo((cur) => (cur ? { ...cur, cameras: [...cur.cameras.filter((c) => c.id !== body.camera!.id), body.camera!] } : cur));
      setActiveId(body.camera.id);
      setStep("code");
      void load();
    } catch {
      toast("No connection. Try again.", "error");
    } finally {
      setCreating(false);
    }
  }

  async function disconnect(cam: CameraSyncView) {
    if (!confirm(`Disconnect ${cam.label}? It stops sending photos and its code stops working.`)) return;
    setBusyId(cam.id);
    try {
      const res = await fetch(`/api/events/${eventId}/camera-sync?id=${cam.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        return toast(body.error ?? "Couldn't disconnect. Try again.", "error");
      }
      toast(`${cam.label} disconnected.`);
      if (activeId === cam.id) {
        setActiveId(null);
        setStep("choose");
      }
      await load();
    } catch {
      toast("Couldn't disconnect. Check your connection and try again.", "error");
    } finally {
      setBusyId(null);
    }
  }

  /** Switches an FTP camera that's giving trouble to the phone bridge (frees its FTP slot first). */
  async function switchToBridge(cam: CameraSyncView) {
    const model = CAMERAS_BY_MODEL.get(cam.model ?? "") ?? cameraById("other-any")!;
    setBusyId(cam.id);
    try {
      const res = await fetch(`/api/events/${eventId}/camera-sync?id=${cam.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        return toast(body.error ?? "Couldn't disconnect the FTP camera. Try again.", "error");
      }
      setLabel(cam.label);
      await connect(model, true, cam.label);
    } catch {
      toast("Couldn't switch camera connection. Please try again.", "error");
    } finally {
      setBusyId(null);
    }
  }

  const title = step === "choose" ? "Choose your camera" : "Connect and test";

  return (
    <Sheet open={open} onClose={() => { if (!creating && !busyId) onClose(); }} title={title} className="sm:max-w-2xl">
      {/* Progress */}
      <ol className="mb-4 grid grid-cols-2 gap-2 text-xs font-semibold">
        {(["choose", "code"] as Step[]).map((s, i) => (
          <li key={s} aria-current={step === s ? "step" : undefined} className={cn("rounded-full px-2 py-1 text-center", step === s ? "bg-brand-gradient text-on-brand" : "bg-white/[0.06] text-white/50")}>
            {i + 1}. {s === "choose" ? "Choose camera" : "Connect and test"}
          </li>
        ))}
      </ol>

      {loadError ? <div role="alert" className="mb-3 rounded-2xl bg-rose-500/15 px-4 py-3 text-sm text-rose-100"><p>{loadError}</p><Button variant="glass" size="sm" className="mt-2" onClick={() => void load()}>Try again</Button></div> : null}

      {step === "choose" ? (
        <div className="space-y-4">
          {/* Live cameras + limit */}
          <div className="rounded-2xl bg-white/[0.04] p-3 ring-1 ring-inset ring-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                {info ? (
                  <>
                    <span className="tabular-nums">{live} / {limit}</span> cameras paired to this event
                  </>
                ) : (
                  <span className="text-white/50">Loading…</span>
                )}
              </p>
              {info ? <span className="text-xs text-white/45">Plan allowance per event</span> : null}
            </div>
            {info?.cameras.length ? (
              <ul className="mt-3 space-y-2">
                {info.cameras.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 rounded-xl bg-white/[0.05] px-3 py-2">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 shrink-0 rounded-full",
                        c.status === "syncing" || c.status === "connected" ? "bg-emerald-400" : c.status === "idle" ? "bg-white/40" : "bg-amber-400",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{c.label}</p>
                      <p className="truncate text-xs text-white/50">
                        {c.connection === "direct_ftp" ? "Wi-Fi FTP" : c.connection === "phone_bridge" ? "Phone bridge" : "Camera app"} · {c.photos} photos
                        {c.syncCode ? ` · code ${c.syncCode.slice(0, 3)}-${c.syncCode.slice(3)}` : ""}
                      </p>
                    </div>
                    {c.syncCode ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setActiveId(c.id);
                          setStep("code");
                        }}
                      >
                        Setup
                      </Button>
                    ) : null}
                    <Button variant="ghost" size="sm" loading={busyId === c.id} disabled={!!busyId || creating} onClick={() => void disconnect(c)} aria-label={`Disconnect ${c.label}`}>
                      <Unplug className="h-4 w-4" /> <span className="hidden sm:inline">Disconnect</span>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
            {full ? (
              <p className="mt-3 rounded-xl bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
                All {limit} camera slots are in use for this event. Disconnect one camera above, then add its replacement.
              </p>
            ) : null}
          </div>

          {blockReason ? <p className="rounded-2xl bg-amber-400/10 px-4 py-3 text-sm text-amber-100">{blockReason}</p> : null}

          {/* Saved studio cameras */}
          {saved.length ? (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/50">
                <Star className="h-3.5 w-3.5" /> Your studio cameras
              </p>
              <div className="flex flex-wrap gap-2">
                {saved.map((s) => {
                  const cam = cameraById(s.model_id);
                  if (!cam) return null;
                  return (
                    <button
                      key={s.id}
                      onClick={() => {
                        setPicked(cam);
                        setLabel(s.label);
                      }}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-inset transition",
                        picked?.id === cam.id && label === s.label ? "bg-white text-ink-950 ring-white" : "bg-white/[0.06] ring-white/10 hover:bg-white/10",
                      )}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Search + brand filter */}
          <div className="space-y-2">
            <label className="flex h-12 items-center gap-2 rounded-2xl bg-white/[0.06] px-4 ring-1 ring-inset ring-white/10 focus-within:ring-[var(--brand)]">
              <Search className="h-4 w-4 shrink-0 text-white/50" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your camera, e.g. a7 IV, R6 Mark II, Z8"
                className="h-full w-full bg-transparent text-[15px] outline-none placeholder:text-white/35"
                aria-label="Search cameras"
              />
            </label>
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition",
                    filter === f.id ? "bg-white text-ink-950" : "bg-white/[0.06] text-white/70 hover:bg-white/10",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <ul className="max-h-[38vh] space-y-1.5 overflow-y-auto pr-1">
            {results.map((c) => {
              const on = picked?.id === c.id;
              return (
                <li key={c.id}>
                  <button
                    onClick={() => {
                      setPicked(c);
                      if (!saved.some((s) => s.label === label)) setLabel("");
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ring-1 ring-inset transition",
                      on ? "bg-white/[0.1] ring-[var(--brand)]" : "bg-white/[0.04] ring-white/5 hover:bg-white/[0.07]",
                    )}
                    aria-pressed={on}
                  >
                    <Camera className="h-5 w-5 shrink-0 text-white/60" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{c.model}</p>
                      {c.note ? <p className="truncate text-xs text-white/50">{c.note}</p> : null}
                    </div>
                    <ModePill mode={modeOf(c)} className="shrink-0" />
                    {on ? <Check className="h-4 w-4 shrink-0 text-[var(--brand)]" /> : null}
                  </button>
                </li>
              );
            })}
            {!results.length ? (
              <li className="rounded-2xl bg-white/[0.04] px-4 py-5 text-center text-sm text-white/60">
                Not in the list? Choose <b>Other camera with FTP</b> if its menu has FTP, or <b>Any other camera</b> to use the phone bridge.
              </li>
            ) : null}
          </ul>

          {picked ? (
            <div className="space-y-3 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-inset ring-white/10">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold">{picked.model}</p>
                <ModePill mode={modeOf(picked)} />
              </div>
              <p className="text-sm text-white/65">
                {modeOf(picked) === "direct_ftp"
                  ? "This camera uploads by itself over Wi-Fi. You'll get its own login to type into the camera once."
                  : `No built-in FTP, so photos go through a phone or laptop: the ${BRAND_APP[picked.brand]}, an SD card reader, or a USB import.`}
              </p>
              {picked.note ? <p className="text-xs text-amber-100/90">{picked.note}</p> : null}
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value.slice(0, 60))}
                placeholder="Name it (e.g. Main camera · Rahul)"
                className="h-11 w-full rounded-xl bg-white/[0.06] px-3 text-sm outline-none ring-1 ring-inset ring-white/10 placeholder:text-white/35 focus:ring-[var(--brand)]"
                aria-label="Camera name"
              />
              <Button className="w-full" loading={creating} disabled={!!blockReason || full || !info} onClick={() => void connect(picked)}>
                Continue <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {step !== "choose" && active && values ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{active.label}</p>
              {active.connection ? <ModePill mode={active.connection} className="mt-1" /> : null}
            </div>
            <Button variant="ghost" size="sm" onClick={() => setStep("choose")}>
              <ArrowLeft className="h-4 w-4" /> Cameras
            </Button>
          </div>

          {/* Live status */}
          <div className="rounded-2xl bg-white/[0.04] px-4 py-3 ring-1 ring-inset ring-white/10" aria-live="polite">
            <StatusLine cam={active} />
          </div>

          <p className="text-sm text-white/65">{active.connection === "direct_ftp" ? "Enter these settings in your camera, then take a test photo." : "Open the uploader on the device with your photos, then send one test photo."}</p>
              {active.connection === "direct_ftp" ? (
                <CredentialRows
                  rows={[
                    ["Server / host", values.host],
                    ["Port", String(values.port)],
                    ["Passive mode", "ON"],
                    ["Secure (FTPS)", values.secure ? "ON" : "OFF"],
                    ["Username", values.user],
                    ["Password", values.password],
                    ["Folder", "/ (root)"],
                  ]}
                  onCopy={copy}
                  copyAll={`Server: ${values.host}\nPort: ${values.port}\nPassive mode: ON\nSecure (FTPS): ${values.secure ? "ON" : "OFF"}\nUsername: ${values.user}\nPassword: ${values.password}\nFolder: /`}
                />
              ) : (
                <div className="grid gap-4 sm:grid-cols-[180px_1fr] sm:items-center">
                  <div className="mx-auto grid h-[180px] w-[180px] place-items-center overflow-hidden rounded-2xl bg-white p-2">
                    {qr ? <img src={qr} alt="Sync QR: scan with the phone that will send the photos" className="h-full w-full" /> : <Loader2 className="h-6 w-6 animate-spin text-ink-950" />}
                  </div>
                  <div className="space-y-2">
                    <p className="text-sm text-white/70">Scan with the phone that will send the photos.</p>
                    <details><summary className="cursor-pointer text-xs text-white/60">Enter a code manually instead</summary><div className="mt-2">
                    <CredentialRows
                      rows={[
                        ["Sync code", `${values.code.slice(0, 3)}-${values.code.slice(3)}`],
                        ["Password", values.password],
                      ]}
                      onCopy={copy}
                    />
                    </div></details>
                    {bridgeLink ? <>
                      <a href={bridgeLink} target="_blank" rel="noopener" className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-semibold">Open uploader on this device <ExternalLink className="h-4 w-4" /></a>
                      <Button variant="glass" size="sm" onClick={() => void copy(bridgeLink, "Sync link")}>
                        <Copy className="h-4 w-4" /> Copy link for another device
                      </Button>
                    </> : null}
                  </div>
                </div>
              )}

              <h3 className="text-sm font-semibold">Setup instructions</h3>
              {activeModel?.note ? <p className="rounded-2xl bg-amber-400/10 px-4 py-3 text-sm text-amber-100">{activeModel.note}</p> : null}
              <ol className="space-y-3">
                {(active.connection === "phone_bridge" ? FAMILIES.phone_bridge! : activeModel ? familyOf(activeModel) : FAMILIES.generic_ftp!).steps.map((s, i) => (
                  <li key={s.title} className="flex gap-3 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-inset ring-white/5">
                    <span className="bg-brand-gradient text-on-brand grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-bold">{i + 1}</span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold">{s.title}</p>
                      <p className="mt-0.5 break-words text-sm leading-relaxed text-white/70">
                        <Rich text={fillStep(s.body, values)} />
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <details className="rounded-2xl border border-white/10 p-3"><summary className="cursor-pointer text-sm font-semibold">Need help connecting?</summary><div className="mt-3 space-y-3">
              <ul className="space-y-1.5 text-xs text-white/55">
                {(active.connection === "phone_bridge" ? FAMILIES.phone_bridge! : activeModel ? familyOf(activeModel) : FAMILIES.generic_ftp!).tips.map((t) => (
                  <li key={t}>
                    • <Rich text={t} />
                  </li>
                ))}
                <li>• Menu names can differ slightly between models and firmware versions; look for the setting with the closest name.</li>
              </ul>

              {active.connection === "direct_ftp" ? (
                <div className="rounded-2xl bg-white/[0.04] p-3 ring-1 ring-inset ring-white/10">
                  <p className="text-sm font-semibold">FTP not working on the day?</p>
                  <p className="mt-0.5 text-sm text-white/60">
                    Switch this camera to the phone bridge: photos go through a phone with the {BRAND_APP[active.brand ?? "Other"]}, an SD card reader or a USB import.
                  </p>
                  <Button variant="glass" size="sm" className="mt-2" loading={busyId === active.id} onClick={() => void switchToBridge(active)}>
                    <Smartphone className="h-4 w-4" /> Use the phone bridge instead
                  </Button>
                </div>
              ) : null}

              </div></details>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button disabled={!!busyId || creating} onClick={onClose}>Done</Button>
                <a
                  href={`/gallery/${gallerySlug}`}
                  target="_blank"
                  rel="noopener"
                  className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-white/8 px-3 text-sm font-semibold"
                >
                  Preview guest gallery <ExternalLink className="h-4 w-4" />
                </a>
              </div>
              <p className="text-center text-xs text-white/45">The status above updates when a photo arrives. Closing this window keeps your camera paired.</p>
        </div>
      ) : null}
      {step !== "choose" && info && !active ? <div role="status" className="space-y-3"><p className="text-sm text-white/60">This camera is no longer paired. Choose a camera to connect again.</p><Button onClick={() => setStep("choose")}>Back to cameras</Button></div> : null}
    </Sheet>
  );
}

function CredentialRows({ rows, onCopy, copyAll }: { rows: [string, string][]; onCopy: (text: string, what: string) => Promise<void>; copyAll?: string }) {
  return (
    <div>
      <dl className="space-y-1.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-3 rounded-xl bg-white/5 px-3 py-2">
            <dt className="text-white/55">{k}</dt>
            <dd className="flex min-w-0 items-center gap-1 font-mono">
              <span className="truncate">{v}</span>
              <button onClick={() => void onCopy(v, k)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full transition hover:bg-white/10 active:scale-90" aria-label={`Copy ${k}`}>
                <Copy className="h-3.5 w-3.5" />
              </button>
            </dd>
          </div>
        ))}
      </dl>
      {copyAll ? (
        <Button variant="glass" size="sm" className="mt-2 w-full" onClick={() => void onCopy(copyAll, "Camera settings")}>
          <Copy className="h-4 w-4" /> Copy all settings
        </Button>
      ) : null}
    </div>
  );
}
