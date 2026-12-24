import { cn } from "@/shared/utils";

type Tone = "neutral" | "good" | "warn" | "bad" | "brand" | "gold";
/* Tags: jade for running/active, marigold for needs-attention, coral for ended/blocked, ivory-on-velvet for plain
   facts, ruby for the brand itself. Status never borrows the brand red, so "Active" can't be mistaken for an error. */
const tones: Record<Tone, string> = {
  neutral: "bg-white/[0.06] text-white/80 ring-edge",
  good: "bg-ok/14 text-ok-soft ring-ok/40",
  warn: "bg-warn/14 text-warn-soft ring-warn/45",
  bad: "bg-bad/14 text-bad-soft ring-bad/45",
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
