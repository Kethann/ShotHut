"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Camera, Link2, Unplug } from "lucide-react";
import { disconnectCamera, pairCamera } from "@/app/studio/events/actions";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { useToast } from "@/frontend/components/ui/toast";
import { cn } from "@/shared/utils";

export interface DeviceRow {
  id: string;
  camera_label: string | null;
  last_seen_at: string | null;
  last_upload_at: string | null;
  created_at: string;
  uploads: number;
}

const ONLINE_MS = 2 * 60 * 1000;

function ago(iso: string | null, now: number): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function PairBox({ eventId, disabled }: { eventId: string; disabled: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      try {
        const r = await pairCamera(eventId, code, label);
        if (!r.ok) return toast(r.error, "error");
        toast("Camera connected. Photos will appear here as they're shot.");
        setCode("");
        setLabel("");
        router.refresh();
      } catch {
        toast("Couldn't pair the camera. Check your connection and try again.", "error");
      }
    });
  }

  return (
    <Card>
      <SectionTitle title="Pair a camera" hint="Enter the code shown in the camera app" />
      <form onSubmit={submit} className="space-y-3">
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="••••••"
          aria-label="6-digit pairing code"
          className="h-16 text-center font-mono text-3xl tracking-[0.5em]"
          disabled={disabled}
        />
        <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="Camera name (e.g. Canon R6 · Main)" aria-label="Camera name" disabled={disabled} />
        <Button type="submit" className="w-full" loading={pending} disabled={disabled || code.length !== 6}>
          <Link2 className="h-4 w-4" /> Connect camera
        </Button>
      </form>
    </Card>
  );
}

export function CameraList({ eventId, devices }: { eventId: string; devices: DeviceRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  return (
    <Card>
      <SectionTitle title="Cameras" hint={devices.length ? undefined : "No camera paired yet."} />
      <ul className="space-y-2">
        {devices.map((d) => {
          const online = !!d.last_seen_at && now - new Date(d.last_seen_at).getTime() < ONLINE_MS;
          return (
            <li key={d.id} className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
              <div className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/8">
                <Camera className="h-5 w-5" />
                <span className={cn("absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full ring-2 ring-ink-950", online ? "bg-ok" : "bg-white/30")} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{d.camera_label || "Camera"}</p>
                <p className="truncate text-xs text-white/50" suppressHydrationWarning>
                  {online ? "Online" : `Last seen ${ago(d.last_seen_at, now)}`} · {d.uploads} photos
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                loading={pending && busyId === d.id}
                disabled={pending}
                onClick={() => {
                  if (!confirm(`Disconnect ${d.camera_label || "this camera"}? It will stop sending photos.`)) return;
                  setBusyId(d.id);
                  start(async () => {
                    try {
                      const r = await disconnectCamera(eventId, d.id);
                      if (!r.ok) toast(r.error, "error");
                      else toast("Camera disconnected.");
                      router.refresh();
                    } catch {
                      toast("Couldn't disconnect. Check your connection and try again.", "error");
                    }
                  });
                }}
              >
                <Unplug className="h-4 w-4" /> Disconnect
              </Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
