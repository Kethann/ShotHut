"use client";
import { Check, ScanFace, Settings2 } from "lucide-react";
import type { Person, PersonRole } from "@/backend/events/people";
import { cn } from "@/shared/utils";

export const ROLE_LABEL: Record<PersonRole, string> = { bride: "Bride", groom: "Groom", family: "Family", guest: "Guest" };
const ROLE_RING: Record<PersonRole, string> = {
  bride: "ring-[var(--brand)]",
  groom: "ring-info",
  family: "ring-[var(--gold)]",
  guest: "ring-white/30",
};

export function personName(p: Pick<Person, "label" | "role_tag">, fallback = ""): string {
  return p.label || (p.role_tag ? ROLE_LABEL[p.role_tag] : fallback);
}

/**
 * Horizontal row of faces, most-photographed first. Tap one or two people to see the photos
 * they're in together. Studios get a manage button per face; guests get "Find me" (selfie).
 */
export function PeopleRail({
  people,
  selected,
  onToggle,
  onFindMe,
  onManage,
  progress,
  className,
}: {
  people: Person[];
  selected: string[];
  onToggle: (id: string) => void;
  onFindMe?: () => void;
  onManage?: (p: Person) => void;
  progress?: { total: number; done: number } | null;
  className?: string;
}) {
  const indexing = progress && progress.total > 0 && progress.done < progress.total;
  if (!people.length && !onFindMe && !indexing) return null;
  return (
    <div className={cn("relative", className)}>
      <div className="flex items-baseline justify-between gap-3 px-1 pb-2">
        <p className="text-[13px] font-semibold text-white/45">People</p>
        {indexing ? (
          <p className="text-xs tabular-nums text-white/45">
            Finding faces · {progress.done}/{progress.total}
          </p>
        ) : selected.length ? (
          <p className="text-xs text-white/55">{selected.length === 2 ? "Photos with both" : "Tap another face to see them together"}</p>
        ) : null}
      </div>
      <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {onFindMe ? (
          <button onClick={onFindMe} className="group flex w-[68px] shrink-0 snap-start flex-col items-center gap-1.5">
            <span className="grid h-[60px] w-[60px] place-items-center rounded-full border border-dashed border-white/30 bg-white/[0.04] transition group-hover:border-white/60 group-hover:bg-white/10">
              <ScanFace className="h-6 w-6 text-white/80" />
            </span>
            <span className="w-full truncate text-center text-[11px] font-semibold text-white/80">Find me</span>
          </button>
        ) : null}
        {people.map((p) => {
          const on = selected.includes(p.id);
          const name = personName(p);
          return (
            <div key={p.id} className="relative w-[68px] shrink-0 snap-start">
              <button onClick={() => onToggle(p.id)} aria-pressed={on} className="flex w-full flex-col items-center gap-1.5" aria-label={name || "Person"}>
                <span
                  className={cn(
                    "relative h-[60px] w-[60px] rounded-full ring-2 ring-offset-2 ring-offset-[var(--color-ink-950)] transition duration-200",
                    on ? "scale-105 ring-[var(--brand)]" : p.role_tag ? ROLE_RING[p.role_tag] : "ring-transparent",
                    p.is_hidden && "opacity-40",
                  )}
                >
                  {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-full w-full rounded-full object-cover" loading="lazy" /> : null}
                  {on ? (
                    <span className="bg-brand-gradient text-on-brand absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full ring-2 ring-[var(--color-ink-950)]">
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                  ) : null}
                </span>
                <span className={cn("w-full truncate text-center text-[11px] font-semibold", name ? "text-white/85" : "text-white/40")}>
                  {name || `${p.photo_count} photo${p.photo_count === 1 ? "" : "s"}`}
                </span>
              </button>
              {onManage ? (
                <button
                  onClick={() => onManage(p)}
                  className="hit absolute -right-0.5 top-0 grid h-7 w-7 place-items-center rounded-full bg-[var(--color-ink-800)] text-white/70 ring-1 ring-white/15 transition active:scale-90 hover:text-white"
                  aria-label={`Edit ${name || "person"}`}
                >
                  <Settings2 className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          );
        })}
        {!people.length && (indexing || progress === null) ? (
          <div className="flex items-center gap-3">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="h-[60px] w-[60px] shrink-0 animate-pulse rounded-full bg-white/[0.06]" />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
