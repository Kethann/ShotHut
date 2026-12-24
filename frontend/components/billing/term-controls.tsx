"use client";
import { Minus, Plus } from "lucide-react";
import { cheaperPlanFor, CUSTOM_LIMITS, CUSTOM_MIN_YEARLY_INR, customFeatures, customPriceLines, customQuote, formatInr, formatPlanStorage, termChoices, type CustomSpec, type PlanSlab, type TermSettings } from "@/shared/billing";
import { cn } from "@/shared/utils";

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


function Stepper({ label, value, display, onDown, onUp, canDown, canUp }: { label: string; value: number; display?: string; onDown: () => void; onUp: () => void; canDown: boolean; canUp: boolean }) {
  const btn = "grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/8 text-white/80 ring-1 ring-inset ring-white/10 transition hover:bg-white/12 disabled:opacity-35";
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="text-sm text-white/80">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} disabled={!canDown} onClick={onDown} aria-label={`Less ${label.toLowerCase()}`}>
          <Minus className="h-4 w-4" />
        </button>
        <span className="min-w-[4.5rem] text-center text-sm font-semibold tabular-nums" aria-live="polite">{display ?? value}</span>
        <button type="button" className={btn} disabled={!canUp} onClick={onUp} aria-label={`More ${label.toLowerCase()}`}>
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function Toggle({ label, hint, on, onChange, disabled }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left ring-1 ring-inset transition disabled:cursor-not-allowed disabled:opacity-60",
        on ? "bg-white/10 ring-[var(--gold)]/50" : "bg-white/4 ring-white/10 hover:bg-white/8",
      )}
    >
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-white/55">{hint}</span>
      </span>
      <span aria-hidden className={cn("relative h-6 w-10 shrink-0 rounded-full transition", on ? "bg-[var(--gold)]" : "bg-white/15")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[18px]" : "left-0.5")} />
      </span>
    </button>
  );
}

const chip = (active: boolean) =>
  cn("min-h-9 rounded-lg px-3 text-xs font-semibold transition", active ? "bg-white text-ink-950" : "bg-white/8 text-white/75 ring-1 ring-inset ring-white/10 hover:bg-white/12");

const AR_OPTIONS: { label: string; value: number | null }[] = [
  { label: "10", value: 10 },
  { label: "30", value: 30 },
  { label: "60", value: 60 },
  { label: "100", value: 100 },
  { label: "200", value: 200 },
  { label: "Unlimited", value: null },
];

export const DEFAULT_CUSTOM: CustomSpec = { gb: 300, cameras: 2, arAlbumsPerYear: 30, teamLogins: 3, live: true, selfie: true, aiSort: true };

/** Storage steps: 100 GB up to 1 TB, then 500 GB. */
const gbUp = (gb: number) => Math.min(CUSTOM_LIMITS.maxGb, gb < 1000 ? gb + 100 : gb + 500);
const gbDown = (gb: number) => Math.max(CUSTOM_LIMITS.minGb, gb <= 1000 ? gb - 100 : gb - 500);

/** A plan's contents as a custom spec, so a studio can start from a plan and change only what it needs. */
export function specFromPlan(p: PlanSlab): CustomSpec {
  const L = CUSTOM_LIMITS;
  const gb = Math.min(L.maxGb, Math.max(L.minGb, Math.round(p.baseGb / L.gbStep) * L.gbStep));
  const ar = p.mode === "live_only" ? 0 : p.arAlbumsPerYear === null ? null : Math.min(L.maxAr, Math.round(p.arAlbumsPerYear / L.arStep) * L.arStep);
  return {
    gb,
    live: p.mode !== "ar_only",
    cameras: p.mode === "ar_only" ? 0 : Math.min(L.maxCameras, Math.max(L.minCameras, p.cameras)),
    arAlbumsPerYear: ar,
    teamLogins: Math.min(L.maxLogins, Math.max(L.minLogins, p.teamLogins)),
    selfie: p.mode !== "ar_only" && p.selfieSearch !== false,
    aiSort: p.mode !== "ar_only" && p.aiSort !== false,
  };
}

/**
 * Build a plan feature by feature: start from a ready plan (optional), switch on only what's needed (live galleries,
 * camera sync, selfie search, AI Sort, AR albums), then set storage and logins. Shows what each part costs, never goes
 * below the yearly minimum, and points to a ready plan when one covers it for less.
 */
export function CustomPlanBuilder({
  spec,
  onSpec,
  years,
  onYears,
  terms,
  plans = [],
  onChoosePlan,
}: {
  spec: CustomSpec;
  onSpec: (s: CustomSpec) => void;
  years: number;
  onYears: (y: number) => void;
  terms: TermSettings;
  /** Ready plans to start from and to compare with. */
  plans?: PlanSlab[];
  /** Called with a plan id when the studio takes the cheaper ready plan instead. */
  onChoosePlan?: (id: string) => void;
}) {
  const L = CUSTOM_LIMITS;
  const f = customFeatures(spec);
  const live = f.live;
  const ar = spec.arAlbumsPerYear !== 0;
  const q = customQuote(spec, years, terms);
  const cheaper = cheaperPlanFor(spec, years, terms, plans.length ? plans : undefined);
  const startedFrom = plans.find((p) => {
    const s = specFromPlan(p);
    const sf = customFeatures(s);
    return s.gb === spec.gb && s.cameras === spec.cameras && s.arAlbumsPerYear === spec.arAlbumsPerYear && s.teamLogins === spec.teamLogins && s.live === live
      && sf.selfie === f.selfie && sf.aiSort === f.aiSort;
  });

  const lines = customPriceLines(spec, terms);
  const listYearly = lines.reduce((sum, l) => sum + l.inr, 0);
  const atMinimum = listYearly < CUSTOM_MIN_YEARLY_INR;

  function setLive(on: boolean) {
    if (on) onSpec({ ...spec, live: true, cameras: spec.cameras || 1, selfie: true, aiSort: true });
    else onSpec({ ...spec, live: false, cameras: 0, selfie: false, aiSort: false, arAlbumsPerYear: spec.arAlbumsPerYear === 0 ? 30 : spec.arAlbumsPerYear });
  }
  function setAr(on: boolean) {
    onSpec({ ...spec, arAlbumsPerYear: on ? 30 : 0 });
  }

  return (
    <div className="space-y-4">
      {plans.length ? (
        <div className="space-y-2">
          <span className="text-sm text-white/80">Start from a plan</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Start from a plan">
            {plans.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={startedFrom?.id === p.id} onClick={() => onSpec(specFromPlan(p))} className={chip(startedFrom?.id === p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-white/50">Then change only what you need.</p>
        </div>
      ) : null}

      <div className="space-y-2">
        <span className="text-sm text-white/80">Features</span>
        <div className="grid gap-2 sm:grid-cols-2">
          <Toggle label="Live galleries" hint={`Guests see photos as you shoot · QR, watermark · in base price`} on={live} onChange={setLive} disabled={live && !ar} />
          <Toggle label="AR albums" hint={`Printed photos that play video · from ${formatInr(terms.customPer10ArInr)} per 10`} on={ar} onChange={setAr} disabled={ar && !live} />
          {live ? (
            <>
              <Toggle label="Camera sync" hint={`Camera sends photos over Wi-Fi · ${formatInr(terms.customPerCameraInr)} per camera`} on={spec.cameras > 0} onChange={(on) => onSpec({ ...spec, cameras: on ? 1 : 0 })} />
              <Toggle label="Selfie search" hint={`Guests find their photos with a selfie · ${formatInr(terms.customSelfieInr)}`} on={f.selfie} onChange={(on) => onSpec({ ...spec, selfie: on })} />
              <Toggle label="AI Sort" hint={`Finds blurry, duplicate and closed-eye shots · ${formatInr(terms.customAiSortInr)}`} on={f.aiSort} onChange={(on) => onSpec({ ...spec, aiSort: on })} />
            </>
          ) : null}
        </div>
      </div>

      <div className="divide-y divide-white/8">
        <Stepper label="Storage" value={spec.gb} display={formatPlanStorage(spec.gb)} canDown={spec.gb > L.minGb} canUp={spec.gb < L.maxGb} onDown={() => onSpec({ ...spec, gb: gbDown(spec.gb) })} onUp={() => onSpec({ ...spec, gb: gbUp(spec.gb) })} />
        {live && spec.cameras > 0 ? (
          <Stepper label="Cameras per event" value={spec.cameras} canDown={spec.cameras > 1} canUp={spec.cameras < L.maxCameras} onDown={() => onSpec({ ...spec, cameras: spec.cameras - 1 })} onUp={() => onSpec({ ...spec, cameras: spec.cameras + 1 })} />
        ) : null}
        {ar ? (
          <div className="space-y-2 py-2">
            <span className="text-sm text-white/80">AR albums a year</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="AR albums a year">
              {AR_OPTIONS.map((o) => (
                <button key={o.label} type="button" role="radio" aria-checked={spec.arAlbumsPerYear === o.value} onClick={() => onSpec({ ...spec, arAlbumsPerYear: o.value })} className={chip(spec.arAlbumsPerYear === o.value)}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <Stepper label="Team logins" value={spec.teamLogins} canDown={spec.teamLogins > L.minLogins} canUp={spec.teamLogins < L.maxLogins} onDown={() => onSpec({ ...spec, teamLogins: spec.teamLogins - 1 })} onUp={() => onSpec({ ...spec, teamLogins: spec.teamLogins + 1 })} />
      </div>

      <YearPicker value={years} onChange={onYears} terms={terms} min={terms.customMinYears} />

      <div className="rounded-2xl bg-white/6 p-4 text-sm ring-1 ring-inset ring-white/10">
        <ul className="space-y-1 text-white/60">
          {lines.map((l) => (
            <li key={l.key} className="flex justify-between gap-3">
              <span>{l.label}</span>
              <span className="tabular-nums">{formatInr(l.inr)}</span>
            </li>
          ))}
        </ul>
        {atMinimum ? <p className="mt-2 text-xs text-white/50">Custom plans start at {formatInr(CUSTOM_MIN_YEARLY_INR)} a year.</p> : null}
        <div className="mt-2 border-t border-white/8 pt-2">
          {q.offInr > 0 ? (
            <p className="flex justify-between text-white/60">
              <span>{years} years at {formatInr(Math.round(q.listInr / years))}</span>
              <span className="tabular-nums line-through">{formatInr(q.listInr)}</span>
            </p>
          ) : null}
          <p className="mt-1 flex items-baseline justify-between font-bold">
            <span>Total for {years} year{years === 1 ? "" : "s"}</span>
            <span className="text-xl tabular-nums">{formatInr(q.totalInr)}</span>
          </p>
          {years > 1 ? <p className="mt-0.5 text-right text-xs text-white/50">About {formatInr(q.yearlyInr)} a year</p> : null}
        </div>
      </div>

      {cheaper ? (
        <div role="status" className="flex flex-col gap-2 rounded-2xl bg-[var(--gold)]/10 p-4 text-sm ring-1 ring-inset ring-[var(--gold)]/35 sm:flex-row sm:items-center sm:justify-between">
          <p>
            <span className="font-semibold">{cheaper.plan.label}</span> gives you all of this and more for {formatInr(cheaper.totalInr)}, saving {formatInr(cheaper.savesInr)}.
          </p>
          {onChoosePlan ? (
            <button type="button" onClick={() => onChoosePlan(cheaper.plan.id)} className="h-9 shrink-0 rounded-full bg-white px-4 text-xs font-semibold text-ink-950 hover:bg-white/90">
              Choose {cheaper.plan.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
