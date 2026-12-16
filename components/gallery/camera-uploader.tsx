"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, ImageUp, Loader2, LogOut, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const STORE = "arl_camera_session";

interface Session {
  token: string;
  event_id: string;
  event_title: string;
  upload_url: string;
}

type Phase =
  | { k: "idle" }
  | { k: "sync"; code: string; password: string }
  | { k: "code"; user_code: string; device_code: string; interval: number; expires: number }
  | { k: "paired"; s: Session }
  | { k: "error"; msg: string };

/**
 * A phone (or laptop) as a camera: implements the same device-pairing flow a camera app uses.
 * 1) shows a 6-digit code, 2) the studio enters it on the event page, 3) photos taken here go live.
 */
export function CameraUploader() {
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState({ sent: 0, dup: 0, failed: 0, queue: 0 });
  const [lastMsg, setLastMsg] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(true);
  const pick = useRef<HTMLInputElement>(null);
  const shoot = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // The studio's Sync QR opens /camera#sync=123456&k=password: sign in with it, then clear it from the address bar.
    const h = new URLSearchParams(window.location.hash.slice(1));
    const code = (h.get("sync") ?? "").replace(/\D/g, "");
    const key = h.get("k") ?? "";
    if (code.length === 6 && key) {
      history.replaceState(null, "", window.location.pathname);
      setPhase({ k: "sync", code, password: key });
      return;
    }
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) setPhase({ k: "paired", s: JSON.parse(raw) as Session });
    } catch {
      localStorage.removeItem(STORE);
    }
  }, []);

  const disconnect = useCallback(() => {
    localStorage.removeItem(STORE);
    setPhase({ k: "idle" });
    setStats({ sent: 0, dup: 0, failed: 0, queue: 0 });
  }, []);

  const signInWithSync = useCallback(async (code: string, password: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/device/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sync_code: code, password }) });
      const b = (await res.json()) as Partial<Session> & { access_token?: string; error?: string };
      if (!res.ok || !b.access_token || !b.event_id) return setPhase({ k: "error", msg: b.error ?? "Couldn't connect with that code." });
      const s: Session = { token: b.access_token, event_id: b.event_id, event_title: b.event_title ?? "Event", upload_url: `/api/events/${b.event_id}/photos` };
      localStorage.setItem(STORE, JSON.stringify(s));
      setPhase({ k: "paired", s });
    } catch {
      setPhase({ k: "error", msg: "Couldn't reach the server. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (phase.k === "sync" && phase.password && phase.code.length === 6) void signInWithSync(phase.code, phase.password);
    // sign in once when arriving from the QR
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.k]);

  // Poll for approval (RFC 8628 §3.4/3.5).
  useEffect(() => {
    if (phase.k !== "code") return;
    let stop = false;
    let wait = phase.interval * 1000;
    const poll = async () => {
      if (stop) return;
      if (Date.now() > phase.expires) return setPhase({ k: "error", msg: "The code expired. Get a new one." });
      try {
        const res = await fetch("/api/device/token", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: phase.device_code }),
        });
        const body = (await res.json()) as Partial<Session> & { access_token?: string; error?: string };
        if (res.ok && body.access_token && body.event_id) {
          const s: Session = { token: body.access_token, event_id: body.event_id, event_title: body.event_title ?? "Event", upload_url: `/api/events/${body.event_id}/photos` };
          localStorage.setItem(STORE, JSON.stringify(s));
          return setPhase({ k: "paired", s });
        }
        if (body.error === "slow_down") wait += 5000;
        else if (body.error !== "authorization_pending") return setPhase({ k: "error", msg: body.error === "access_denied" ? "The studio declined this camera." : "Pairing failed. Get a new code." });
      } catch {
        /* offline: keep polling */
      }
      if (!stop) setTimeout(() => void poll(), wait);
    };
    const t = setTimeout(() => void poll(), wait);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [phase]);

  // Heartbeat while paired.
  useEffect(() => {
    if (phase.k !== "paired") return;
    const ping = async () => {
      const res = await fetch("/api/device/ping", { method: "POST", headers: { authorization: `Bearer ${phase.s.token}` } }).catch(() => null);
      if (res?.status === 401) return disconnect();
      if (res?.ok) setAccepting(((await res.json()) as { accepting_photos: boolean }).accepting_photos);
    };
    void ping();
    const t = setInterval(() => void ping(), 30_000);
    return () => clearInterval(t);
  }, [phase, disconnect]);

  async function getCode() {
    setBusy(true);
    try {
      const res = await fetch("/api/device/code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ camera_label: label || undefined }) });
      const b = (await res.json()) as { user_code: string; device_code: string; interval: number; expires_in: number };
      if (!res.ok) throw new Error();
      setPhase({ k: "code", user_code: b.user_code, device_code: b.device_code, interval: b.interval, expires: Date.now() + b.expires_in * 1000 });
    } catch {
      setPhase({ k: "error", msg: "Couldn't reach the server. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function send(files: FileList | null) {
    if (phase.k !== "paired" || !files?.length) return;
    const list = Array.from(files);
    setStats((s) => ({ ...s, queue: s.queue + list.length }));
    for (const f of list) {
      const fd = new FormData();
      fd.set("file", f);
      try {
        const res = await fetch(phase.s.upload_url, { method: "POST", headers: { authorization: `Bearer ${phase.s.token}` }, body: fd });
        const b = (await res.json().catch(() => ({}))) as { duplicate?: boolean; error?: string };
        if (res.status === 401) {
          disconnect();
          setLastMsg("This camera was disconnected by the studio.");
          return;
        }
        if (res.ok) setStats((s) => ({ ...s, sent: s.sent + (b.duplicate ? 0 : 1), dup: s.dup + (b.duplicate ? 1 : 0), queue: s.queue - 1 }));
        else {
          setStats((s) => ({ ...s, failed: s.failed + 1, queue: s.queue - 1 }));
          setLastMsg(b.error ?? "Upload failed.");
        }
      } catch {
        setStats((s) => ({ ...s, failed: s.failed + 1, queue: s.queue - 1 }));
        setLastMsg("Network error. Try again when you have signal.");
      }
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-10 safe-top text-white">
      <div className="mt-8 flex items-center gap-3">
        <div className="bg-brand-gradient text-on-brand grid h-12 w-12 place-items-center rounded-2xl">
          <Camera className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-extrabold">Live camera</h1>
        </div>
      </div>

      <div className="mt-8 flex-1 space-y-4">
        {phase.k === "sync" ? (
          <Card className="space-y-4">
            <p className="text-sm text-white/65">Enter the sync code and password from the studio&apos;s Connect Camera screen (or scan its QR code).</p>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={phase.code}
              onChange={(e) => setPhase({ ...phase, code: e.target.value.replace(/\D/g, "").slice(0, 6) })}
              placeholder="Sync code"
              aria-label="6-digit sync code"
              className="h-14 text-center font-mono text-2xl tracking-[0.3em]"
            />
            <Input
              value={phase.password}
              onChange={(e) => setPhase({ ...phase, password: e.target.value.trim().toLowerCase() })}
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="Password"
              aria-label="Sync password"
              className="text-center font-mono"
            />
            <Button size="lg" className="w-full" loading={busy} disabled={phase.code.length !== 6 || phase.password.length < 6} onClick={() => void signInWithSync(phase.code, phase.password)}>
              Connect
            </Button>
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setPhase({ k: "idle" })}>
              Use a pairing code instead
            </Button>
          </Card>
        ) : null}

        {phase.k === "idle" || phase.k === "error" ? (
          <Card className="space-y-4">
            {phase.k === "error" ? <p className="rounded-2xl bg-rose-500/15 px-4 py-3 text-sm text-rose-100">{phase.msg}</p> : null}
            <p className="text-sm text-white/65">Get a code, then ask the studio to enter it on their event page (Live → event → Pair a camera).</p>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="Name this camera (optional)" aria-label="Camera name" />
            <Button size="lg" className="w-full" loading={busy} onClick={getCode}>
              Get pairing code
            </Button>
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setPhase({ k: "sync", code: "", password: "" })}>
              I have a sync code from the studio
            </Button>
          </Card>
        ) : null}

        {phase.k === "code" ? (
          <Card className="space-y-4 text-center">
            <p className="text-sm text-white/65">Enter this code on the studio&apos;s event page</p>
            <p className="font-mono text-5xl font-bold tracking-[0.25em] tabular-nums">
              {phase.user_code.slice(0, 3)} {phase.user_code.slice(3)}
            </p>
            <p className="flex items-center justify-center gap-2 text-sm text-white/55">
              <Loader2 className="h-4 w-4 animate-spin" /> Waiting for the studio…
            </p>
            <Button variant="ghost" size="sm" onClick={getCode}>
              <RefreshCw className="h-4 w-4" /> New code
            </Button>
          </Card>
        ) : null}

        {phase.k === "paired" ? (
          <>
            <Card className="space-y-1">
              <p className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> Connected
              </p>
              <p className="text-lg font-bold">{phase.s.event_title}</p>
              {!accepting ? <p className="text-sm text-amber-200">The event is paused or has ended — photos won&apos;t be accepted.</p> : null}
            </Card>
            <div className="grid gap-3">
              <Button size="lg" className="h-20 text-lg" onClick={() => shoot.current?.click()}>
                <Camera className="h-6 w-6" /> Take photo
              </Button>
              <Button variant="glass" size="lg" onClick={() => pick.current?.click()}>
                <ImageUp className="h-5 w-5" /> Send from gallery
              </Button>
              <input ref={shoot} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void send(e.target.files); e.target.value = ""; }} />
              <input ref={pick} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => { void send(e.target.files); e.target.value = ""; }} />
            </div>
            <Card className="grid grid-cols-3 text-center">
              <div>
                <p className="text-2xl font-bold tabular-nums">{stats.sent}</p>
                <p className="text-xs text-white/55">sent</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums">{stats.queue}</p>
                <p className="text-xs text-white/55">sending</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums">{stats.failed}</p>
                <p className="text-xs text-white/55">failed</p>
              </div>
            </Card>
            {lastMsg ? <p className="text-center text-sm text-white/60">{lastMsg}</p> : null}
            <Button variant="ghost" className="w-full" onClick={disconnect}>
              <LogOut className="h-4 w-4" /> Disconnect this device
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
