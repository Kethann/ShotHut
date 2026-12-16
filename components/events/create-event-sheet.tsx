"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createLiveEvent } from "@/app/studio/events/actions";
import { Button } from "@/components/ui/button";
import { Field, Input, Toggle } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { EVENT_PRESETS, NO_EXPIRY_LABEL, type ExpiryChoice } from "@/lib/expiry";
import { cn } from "@/lib/utils";

export function CreateEventSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    title: "",
    couple_names: "",
    event_date: "",
    venue_name: "",
    expiry: "30d" as ExpiryChoice,
    allow_full_res_download: true,
    watermark_enabled: false,
    watermark_downloads: true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await createLiveEvent(f);
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    onClose();
    router.push(`/studio/events/${r.data.id}`);
  }

  return (
    <Sheet open={open} onClose={onClose} title="New live event">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Event name">
          <Input required autoFocus value={f.title} maxLength={160} onChange={(e) => set("title", e.target.value)} placeholder="Ananya & Rohan · Sangeet" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Couple / host">
            <Input value={f.couple_names} maxLength={160} onChange={(e) => set("couple_names", e.target.value)} placeholder="Ananya & Rohan" />
          </Field>
          <Field label="Date">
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
        <Toggle label="Guests can download Full HD"  checked={f.allow_full_res_download} onChange={(v) => set("allow_full_res_download", v)} />
        <Toggle label="Watermark downloads"  checked={f.watermark_downloads} onChange={(v) => set("watermark_downloads", v)} />
        <Toggle label="Watermark previews too"  checked={f.watermark_enabled} onChange={(v) => set("watermark_enabled", v)} />
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Create event
        </Button>
      </form>
    </Sheet>
  );
}
