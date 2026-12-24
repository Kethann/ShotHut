import { cn } from "@/shared/utils";

type Tone = "good" | "warn" | "bad";

/**
 * Event status as an album ribbon: ruby while live, brass while paused, ivory paper once ended.
 * No status dots: the colour of the ribbon is the signal.
 */
const TONE: Record<Tone, string> = {
  good: "bg-[var(--brand)] text-white",
  warn: "bg-[var(--gold)] text-[var(--color-ink-950)]",
  bad: "bg-[var(--color-white)] text-[var(--color-ink-950)]/75",
};

/** Hangs from the top edge of a photo card, like a bookmark ribbon. */
export function StatusRibbon({ label, tone, className }: { label: string; tone: Tone; className?: string }) {
  return (
    <span
      className={cn(
        "absolute left-4 top-0 z-10 block min-w-11 px-2.5 pb-3.5 pt-2 text-center text-[11px] font-semibold leading-none tracking-[0.01em]",
        "[clip-path:polygon(0_0,100%_0,100%_100%,50%_calc(100%-7px),0_100%)] drop-shadow-[0_3px_6px_rgb(0_0_0/0.35)]",
        TONE[tone],
        className,
      )}
    >
      {label}
    </span>
  );
}

/** The same colours as a flat tag, for headings. */
export function StatusTag({ label, tone, className }: { label: string; tone: Tone; className?: string }) {
  return <span className={cn("inline-flex h-6 items-center rounded-md px-2 text-xs font-semibold", TONE[tone], className)}>{label}</span>;
}
