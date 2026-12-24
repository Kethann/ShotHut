"use client";
import { cn } from "@/shared/utils";

export type PhotoView = "all" | "highlights" | "people" | "chapters";

const LABELS: Record<PhotoView, string> = { all: "All", highlights: "Highlights", people: "People", chapters: "Chapters" };

/** Segmented control: All · Highlights · People · Chapters. */
export function ViewTabs({ value, onChange, allLabel, className }: { value: PhotoView; onChange: (v: PhotoView) => void; allLabel?: string; className?: string }) {
  const views: PhotoView[] = ["all", "highlights", "people", "chapters"];
  const i = views.indexOf(value);
  return (
    <div role="tablist" aria-label="Photo views" className={cn("relative grid grid-cols-4 rounded-full bg-white/[0.07] p-1 ring-1 ring-white/10", className)}>
      <span
        aria-hidden
        className="absolute bottom-1 top-1 rounded-full bg-white shadow-[0_6px_20px_-6px_rgba(0,0,0,0.6)] transition-transform duration-300 ease-out"
        style={{ width: "calc((100% - 0.5rem) / 4)", transform: `translateX(${i * 100}%)`, left: "0.25rem" }}
      />
      {views.map((v) => (
        <button
          key={v}
          role="tab"
          aria-selected={value === v}
          onClick={() => onChange(v)}
          className={cn("relative z-10 h-10 rounded-full px-2 text-[13px] font-semibold transition-colors active:opacity-70", value === v ? "text-ink-950" : "text-white/70 hover:text-white")}
        >
          {v === "all" && allLabel ? allLabel : LABELS[v]}
        </button>
      ))}
    </div>
  );
}
