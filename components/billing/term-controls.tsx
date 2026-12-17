"use client";
import { Minus, Plus } from "lucide-react";
import { CUSTOM_LIMITS, customQuote, formatInr, formatPlanStorage, termChoices, type CustomSpec, type TermSettings } from "@/lib/billing";
import { cn } from "@/lib/utils";

/** How long to buy for: 1 year up to the longest term. From 2 years the multi-year discount shows on each choice. */
export function YearPicker({ value, onChange, terms, min = 1, className }: { value: number; onChange: (years: number) => void; terms: TermSettings; min?: number; className?: string }) {
  const choices = termChoices(terms, min);
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="How many years">
        {choices.map((y) => (
          <button
            key={y}
            type="button"
            role="radio"
            aria-checked={value === y}
            onClick={() => onChange(y)}
            className={cn(
              "min-h-10 rounded-xl px-3.5 text-sm font-semibold tabular-nums transition",
              value === y ? "bg-white text-ink-950" : "bg-white/8 text-white/75 ring-1 ring-inset ring-white/10 hover:bg-white/12",
            )}
          >
            {y} year{y === 1 ? "" : "s"}
          </button>
        ))}
      </div>
      {terms.multiYearPercent > 0 ? (
        <p className="text-xs text-white/50">
          {value >= 2 ? <span className="font-semibold text-ok">{+terms.multiYearPercent}% off for {value} years.</span> : `Save ${+terms.multiYearPercent}% when you pay for 2 years or more.`}
        </p>
      ) : null}
    </div>
  );
}

function Stepper({ label, value, display, onChange, min, max, step = 1 }: { label: string; value: number; display?: string; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  const btn = "grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/8 text-white/80 ring-1 ring-inset ring-white/10 transition hover:bg-white/12 disabled:opacity-35";
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="text-sm text-white/80">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))} aria-label={`Less ${label.toLowerCase()}`}>
          <Minus className="h-4 w-4" />
        </button>
        <span className="min-w-[4.5rem] text-center text-sm font-semibold tabular-nums" aria-live="polite">{display ?? value}</span>
        <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} aria-label={`More ${label.toLowerCase()}`}>
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

const AR_OPTIONS: { label: string; value: number | null }[] = [
  { label: "None", value: 0 },
  { label: "10", value: 10 },
  { label: "30", value: 30 },
  { label: "60", value: 60 },
  { label: "100", value: 100 },
  { label: "200", value: 200 },
  { label: "Unlimited", value: null },
];

export const DEFAULT_CUSTOM: CustomSpec = { gb: 500, cameras: 3, arAlbumsPerYear: 30, teamLogins: 5 };

/** Build a plan: storage, cameras, AR albums (or none) and logins, for at least `terms.customMinYears` years. */
export function CustomPlanBuilder({
  spec,
  onSpec,
  years,
  onYears,
  terms,
}: {
  spec: CustomSpec;
  onSpec: (s: CustomSpec) => void;
  years: number;
  onYears: (y: number) => void;
  terms: TermSettings;
}) {
  const L = CUSTOM_LIMITS;
  const q = customQuote(spec, years, terms);
  return (
    <div className="space-y-4">
      <div className="divide-y divide-white/8">
        <Stepper label="Storage" value={spec.gb} display={formatPlanStorage(spec.gb)} min={L.minGb} max={L.maxGb} step={L.gbStep} onChange={(gb) => onSpec({ ...spec, gb })} />
        <Stepper label="Cameras per event" value={spec.cameras} min={L.minCameras} max={L.maxCameras} onChange={(cameras) => onSpec({ ...spec, cameras })} />
        <div className="space-y-2 py-2">
          <span className="text-sm text-white/80">AR albums a year</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="AR albums a year">
            {AR_OPTIONS.map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={spec.arAlbumsPerYear === o.value}
                onClick={() => onSpec({ ...spec, arAlbumsPerYear: o.value })}
                className={cn(
                  "min-h-9 rounded-lg px-3 text-xs font-semibold transition",
                  spec.arAlbumsPerYear === o.value ? "bg-white text-ink-950" : "bg-white/8 text-white/75 ring-1 ring-inset ring-white/10 hover:bg-white/12",
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <Stepper label="Team logins" value={spec.teamLogins} min={L.minLogins} max={L.maxLogins} onChange={(teamLogins) => onSpec({ ...spec, teamLogins })} />
      </div>
      <YearPicker value={years} onChange={onYears} terms={terms} min={terms.customMinYears} />
      <div className="rounded-2xl bg-white/6 p-4 text-sm ring-1 ring-inset ring-white/10">
        {q.offInr > 0 ? (
          <p className="flex justify-between text-white/60">
            <span>{years} years at {formatInr(Math.round(q.listInr / years))}</span>
            <span className="tabular-nums line-through">{formatInr(q.listInr)}</span>
          </p>
        ) : null}
        <p className="mt-1 flex items-baseline justify-between font-bold">
          <span>Total for {years} years</span>
          <span className="text-xl tabular-nums">{formatInr(q.totalInr)}</span>
        </p>
        <p className="mt-0.5 text-right text-xs text-white/50">About {formatInr(q.yearlyInr)} a year</p>
      </div>
    </div>
  );
}
