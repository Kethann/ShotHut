"use client";
import { useEffect, useState } from "react";
import { CalendarDays, Download, Sparkles, Users } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { formatBytes } from "@/lib/billing";
import type { BackupMode } from "@/lib/backup-plan";
import { cn } from "@/lib/utils";

interface BackupInfo {
  asOf: string;
  photoCount: number;
  totalBytes: number;
  parts: { part: number; files: number; bytes: number }[];
}

const LAYOUTS: { mode: BackupMode; icon: typeof Sparkles; title: string; hint: string }[] = [
  { mode: "moments", icon: Sparkles, title: "By moment", hint: "A folder per part of the day, best shots first. Blurry, eyes-closed and extra burst frames go in a Review folder." },
  { mode: "people", icon: Users, title: "By person", hint: "A folder per recognised person, bride and groom first. Group photos appear in each person’s folder." },
  { mode: "date", icon: CalendarDays, title: "By date", hint: "One folder per day, nothing else." },
];

/** Download every original photo of the event, sorted into folders, as one or more ZIP files. */
export function BackupSheet({ eventId, open, onClose }: { eventId: string; open: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<BackupMode>("moments");
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [started, setStarted] = useState<number[]>([]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    setError("");
    setInfo(null);
    setStarted([]);
    fetch(`/api/events/${eventId}/backup?mode=${mode}&info=1`, { cache: "no-store" })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as BackupInfo & { error?: string };
        if (!live) return;
        if (!r.ok) setError(body.error ?? "Couldn’t prepare the backup. Try again.");
        else setInfo(body);
      })
      .catch(() => live && setError("No connection. Check your internet and try again."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [eventId, mode, open]);

  const href = (part: number) => `/api/events/${eventId}/backup?mode=${mode}&asof=${encodeURIComponent(info!.asOf)}&part=${part}`;

  return (
    <Sheet open={open} onClose={onClose} title="Back up all photos">
      <p className="mb-4 text-sm text-white/60">Original files in full resolution, without watermarks, sorted into folders. Includes a photo list you can open in Excel.</p>
      <div role="radiogroup" aria-label="Folder layout" className="space-y-2">
        {LAYOUTS.map((l) => (
          <button
            key={l.mode}
            type="button"
            role="radio"
            aria-checked={mode === l.mode}
            onClick={() => setMode(l.mode)}
            className={cn(
              "flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
              mode === l.mode ? "border-[var(--brand)]/60 bg-[var(--brand)]/10" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]",
            )}
          >
            <l.icon className={cn("mt-0.5 h-5 w-5 shrink-0", mode === l.mode ? "text-[var(--brand)]" : "text-white/50")} aria-hidden />
            <span>
              <span className="block font-semibold">{l.title}</span>
              <span className="mt-0.5 block text-sm text-white/55">{l.hint}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="mt-5" aria-live="polite">
        {loading ? <p className="text-sm text-white/55">Preparing the backup…</p> : null}
        {error ? <p className="text-sm text-rose-300">{error}</p> : null}
        {info ? (
          <>
            <p className="mb-3 text-sm text-white/70">
              {info.photoCount} photos, {formatBytes(info.totalBytes)}
              {info.parts.length > 1 ? `, in ${info.parts.length} parts. Download each, then extract them into the same folder.` : ""}
            </p>
            <ul className="space-y-2">
              {info.parts.map((p) => (
                <li key={p.part}>
                  <a
                    href={href(p.part)}
                    download
                    onClick={() => setStarted((s) => (s.includes(p.part) ? s : [...s, p.part]))}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.06] px-4 py-3 text-sm font-semibold transition hover:bg-white/[0.1]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Download className="h-4 w-4" aria-hidden />
                      {info.parts.length > 1 ? `Part ${p.part} of ${info.parts.length}` : "Download backup"}
                    </span>
                    <span className="shrink-0 font-normal text-white/55">
                      {started.includes(p.part) ? "Downloading…" : `${p.files} files, ${formatBytes(p.bytes)}`}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-white/45">Photos added after you opened this aren’t included. Open it again to back them up.</p>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
