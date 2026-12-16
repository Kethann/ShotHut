import { cn } from "@/lib/utils";

type Tone = "neutral" | "good" | "warn" | "bad" | "brand" | "gold";
/* Album-house tags: ruby for live, brass for heads-up, outlined ruby for trouble, ivory-on-velvet for plain facts.
   No status dots; the colour of the tag carries the meaning. */
const tones: Record<Tone, string> = {
  neutral: "bg-white/[0.06] text-white/80 ring-edge",
  good: "bg-[var(--brand)] text-white ring-transparent",
  warn: "bg-[color-mix(in_srgb,var(--gold)_16%,transparent)] text-[var(--gold)] ring-[color-mix(in_srgb,var(--gold)_45%,transparent)]",
  bad: "bg-[color-mix(in_srgb,var(--brand)_14%,transparent)] text-[color-mix(in_oklab,var(--brand)_55%,#fff)] ring-[color-mix(in_srgb,var(--brand)_55%,transparent)]",
  brand: "bg-brand-gradient text-on-brand ring-transparent",
  /* Recommendation (Popular, Best value): solid gilt with dark ink, so it reads as a highlight, not a warning. */
  gold: "bg-[linear-gradient(135deg,#f3d99b,var(--gold)_55%,#b8893f)] text-[#2a0a0c] ring-[color-mix(in_srgb,#fff_35%,transparent)] shadow-[0_2px_10px_-2px_color-mix(in_srgb,var(--gold)_55%,transparent)]",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[11px] font-semibold ring-1 ring-inset", tones[tone], className)}>
      {children}
    </span>
  );
}
