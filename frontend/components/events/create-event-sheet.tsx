"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createLiveEvent } from "@/app/studio/events/actions";
import { GuestAccessChoice } from "@/frontend/components/events/guest-access-choice";
import { Button } from "@/frontend/components/ui/button";
import { Field, Input, Toggle } from "@/frontend/components/ui/input";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import { EVENT_PRESETS, NO_EXPIRY_LABEL, type ExpiryChoice } from "@/shared/expiry";
import { cn } from "@/shared/utils";

const initialEvent = {
    title: "",
    couple_names: "",
    event_date: "",
    venue_name: "",
    expiry: "30d" as ExpiryChoice,
    allow_full_res_download: true,
    watermark_enabled: false,
    watermark_downloads: true,
    guest_selfie_only: true,
};

export function CreateEventSheet({ open, onClose, selfieReady = true }: { open: boolean; onClose: () => void; selfieReady?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Selfie-only is the default only where selfies can actually be matched; otherwise guests would see nothing.
  const start = { ...initialEvent, guest_selfie_only: selfieReady };
  const [f, setF] = useState(start);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const r = await createLiveEvent(f);
      if (!r.ok) return toast(r.error, "error");
      setF(start);
      toast("Event created. Connect a camera, or add photos, to get started.");
      onClose();
      // A new event usually starts with pairing a camera: open it with "Connect camera" already up.
      router.push(`/studio/events/${r.data.id}?connect=1`);
    } catch {
      toast("Couldn't create the event. Check your connection and try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose(); }} title="Create an event">
      <form onSubmit={submit}><fieldset disabled={busy} className="space-y-5">
        <p className="text-sm text-white/60">You can change these later.</p>
        <Field label="Event name">
          <Input required autoFocus value={f.title} maxLength={160} onChange={(e) => set("title", e.target.value)} placeholder="Ananya & Rohan · Sangeet" />
        </Field>
        <GuestAccessChoice restricted={f.guest_selfie_only} selfieReady={selfieReady} onChange={(v) => set("guest_selfie_only", v)} />
        <details className="rounded-2xl border border-white/10 p-4">
          <summary className="cursor-pointer text-sm font-semibold">More options <span className="font-normal text-white/50">(optional)</span></summary>
          <div className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Couple / host (optional)">
            <Input value={f.couple_names} maxLength={160} onChange={(e) => set("couple_names", e.target.value)} placeholder="Ananya & Rohan" />
          </Field>
          <Field label="Date (optional)">
            <Input type="date" value={f.event_date} onChange={(e) => set("event_date", e.target.value)} />
          </Field>
        </div>
        <Field label="Venue (optional)">
          <Input value={f.venue_name} maxLength={160} onChange={(e) => set("venue_name", e.target.value)} placeholder="Taj Falaknuma, Hyderabad" />
        </Field>
        <div className="space-y-1.5">
          <span className="text-sm font-semibold text-white/85">Gallery stays online for</span>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Gallery expiry">
            {[...EVENT_PRESETS, { id: "never" as const, label: NO_EXPIRY_LABEL }].map((p) => (
              <button
                type="button"
                role="radio"
                aria-checked={f.expiry === p.id}
                key={p.id}
                onClick={() => set("expiry", p.id)}
                className={cn("h-12 rounded-2xl text-sm font-semibold transition", f.expiry === p.id ? "bg-white text-ink-950" : "bg-white/8 text-white/70 hover:bg-white/12")}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <Toggle label="Allow photo downloads" checked={f.allow_full_res_download} onChange={(v) => set("allow_full_res_download", v)} />
        <Toggle label="Watermark downloads"  checked={f.watermark_downloads} onChange={(v) => set("watermark_downloads", v)} />
        <Toggle label="Watermark previews too"  checked={f.watermark_enabled} onChange={(v) => set("watermark_enabled", v)} />
          </div>
        </details>
        <p className="text-xs leading-relaxed text-white/55">{f.expiry === "never" ? "No gallery expiry" : `Gallery available for ${EVENT_PRESETS.find((p) => p.id === f.expiry)?.label ?? f.expiry}`} · {f.allow_full_res_download ? (f.watermark_downloads ? "Downloads include a watermark" : "Downloads allowed") : "Downloads off"}.</p>
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {busy ? "Creating event…" : "Create event"}
        </Button>
      </fieldset></form>
    </Sheet>
  );
}
