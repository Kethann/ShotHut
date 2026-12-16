"use client";
import { useState } from "react";
import { Images, Sparkles } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** The studio's answer is remembered per event on this device when they tick the box. */
const key = (eventId: string) => `shothut:ai-sort:${eventId}`;

export function rememberedAiSort(eventId: string): boolean | null {
  try {
    const v = localStorage.getItem(key(eventId));
    return v === "1" ? true : v === "0" ? false : null;
  } catch {
    return null;
  }
}

export function forgetAiSort(eventId: string) {
  try {
    localStorage.removeItem(key(eventId));
  } catch {}
}

/**
 * Asked before a manual upload: scan the photos with AI (people, best shots, set aside blurry / eyes closed /
 * extra burst frames), or keep them exactly as they are. Photos kept as they are can be sorted later.
 */
export function UploadChoiceSheet({
  eventId,
  count,
  faceSearch,
  onChoose,
  onClose,
}: {
  eventId: string;
  /** photos waiting; 0 = closed */
  count: number;
  faceSearch: boolean;
  onChoose: (aiSort: boolean) => void;
  onClose: () => void;
}) {
  const [remember, setRemember] = useState(false);
  const choose = (ai: boolean) => {
    if (remember) {
      try {
        localStorage.setItem(key(eventId), ai ? "1" : "0");
      } catch {}
    }
    onChoose(ai);
  };
  const options = [
    {
      ai: true,
      icon: Sparkles,
      title: "Sort with AI",
      hint: faceSearch
        ? "Groups photos by person and moment, picks the best shot of each burst, and sets aside blurry frames and closed eyes. Guests can find themselves with a selfie."
        : "Groups photos by moment, picks the best shot of each burst, and sets aside blurry frames and closed eyes. Face search is off for this event, so no faces are scanned.",
    },
    {
      ai: false,
      icon: Images,
      title: "Upload as they are",
      hint: "No scanning. Photos stay in the order they were taken and don't appear in People or selfie search. You can sort them with AI later.",
    },
  ];
  return (
    <Sheet open={count > 0} onClose={onClose} title={`Upload ${count} photo${count === 1 ? "" : "s"}`}>
      <div className="space-y-2.5">
        {options.map((o) => (
          <button
            key={o.title}
            type="button"
            onClick={() => choose(o.ai)}
            className={cn(
              "flex w-full items-start gap-3.5 rounded-2xl border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
              o.ai ? "border-[var(--brand)]/50 bg-[var(--brand)]/10 hover:bg-[var(--brand)]/15" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]",
            )}
          >
            <o.icon className={cn("mt-0.5 h-5 w-5 shrink-0", o.ai ? "text-[var(--brand)]" : "text-white/55")} aria-hidden />
            <span>
              <span className="block font-semibold">{o.title}</span>
              <span className="mt-1 block text-sm leading-relaxed text-white/60">{o.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-sm text-white/65">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
        Don’t ask again for this event on this device
      </label>
    </Sheet>
  );
}
