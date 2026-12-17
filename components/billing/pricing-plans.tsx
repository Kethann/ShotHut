"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CustomPlanBuilder, DEFAULT_CUSTOM, YearPicker } from "@/components/billing/term-controls";
import { arAlbumsText, customLabel, customQuote, formatInr, formatPlanStorage, termQuote, type CustomSpec, type PlanSlab, type TermSettings } from "@/lib/billing";
import { cn } from "@/lib/utils";

/** Public pricing: pick how many years, see each plan's total; or build a custom plan. */
export function PricingPlans({ plans, terms, best, whatsapp }: { plans: PlanSlab[]; terms: TermSettings; best: string; whatsapp: string }) {
  const [years, setYears] = useState(1);
  const [spec, setSpec] = useState<CustomSpec>(DEFAULT_CUSTOM);
  const [customYears, setCustomYears] = useState(terms.customMinYears);
  const wa = (text: string) => `https://wa.me/${whatsapp}?text=${encodeURIComponent(text)}`;
  const tick = <Check className="mt-0.5 h-4 w-4 shrink-0 text-ok" />;

  return (
    <div className="space-y-8">
      <YearPicker value={years} onChange={setYears} terms={terms} />
      <div className="grid gap-4 pt-1 sm:grid-cols-3 sm:gap-3">
        {plans.map((s) => {
          const q = termQuote(s.priceInr * years, years, terms);
          const popular = s.id === best;
          return (
            <div key={s.id} className={cn("surface relative flex flex-col rounded-[22px] p-5 sm:p-4", popular && "ring-1 ring-[var(--gold)]")}>
              {popular ? <Badge tone="gold" className="absolute -top-3 left-4">Most popular</Badge> : null}
              <h2 className="text-lg font-bold">{s.label}</h2>
              <p className="mt-1 text-sm leading-snug text-white/60 sm:min-h-[3.75rem]">{s.bestFor}</p>
              <p className="mt-4 flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-[26px] font-extrabold leading-none tabular-nums">{formatInr(q.totalInr)}</span>
                <span className="text-sm text-white/50">{years === 1 ? "/ year" : `/ ${years} years`}</span>
              </p>
              <p className="mt-1 min-h-4 text-xs text-white/50">
                {q.offInr > 0 ? (
                  <>
                    <span className="line-through">{formatInr(q.listInr)}</span> <span className="font-semibold text-ok">save {formatInr(q.offInr)}</span>
                  </>
                ) : (
                  `About ${formatInr(Math.round(s.priceInr / 12))} a month`
                )}
              </p>
              <ul className="mb-5 mt-4 flex-1 space-y-1.5 text-sm text-white/80">
                <li className="flex gap-2">{tick}{formatPlanStorage(s.baseGb)} storage</li>
                {s.mode !== "ar_only" ? <li className="flex gap-2">{tick}{s.cameras} camera{s.cameras === 1 ? "" : "s"} per event</li> : null}
                {s.mode !== "live_only" ? <li className="flex gap-2">{tick}{arAlbumsText(s.arAlbumsPerYear)}</li> : null}
                <li className="flex gap-2">{tick}{s.teamLogins} team logins</li>
              </ul>
              <a
                href={wa(`Hi, I'd like the ${s.label} plan for ${years} year${years === 1 ? "" : "s"} (${formatInr(q.totalInr)}).`)}
                target="_blank"
                rel="noopener"
                className={cn(
                  "flex h-11 items-center justify-center rounded-2xl text-sm font-semibold",
                  popular ? "bg-brand-gradient text-on-brand" : "bg-white/8 ring-1 ring-inset ring-edge hover:bg-white/12",
                )}
              >
                Start with {s.label}
              </a>
            </div>
          );
        })}
      </div>

      <section className="surface rounded-[22px] p-5">
        <h2 className="text-lg font-bold">Build your own plan</h2>
        <p className="mt-1 text-sm text-white/60">
          Choose exactly what you need, for {terms.customMinYears} years or more.
        </p>
        <div className="mt-4">
          <CustomPlanBuilder spec={spec} onSpec={setSpec} years={customYears} onYears={setCustomYears} terms={terms} />
        </div>
        <a
          href={wa(`Hi, I'd like a custom plan: ${customLabel(spec).replace(/^Custom · /, "")}, for ${customYears} years (${formatInr(customQuote(spec, customYears, terms).totalInr)}).`)}
          target="_blank"
          rel="noopener"
          className="mt-4 flex h-11 items-center justify-center rounded-2xl bg-white/8 text-sm font-semibold ring-1 ring-inset ring-edge hover:bg-white/12"
        >
          Ask for this plan
        </a>
      </section>
    </div>
  );
}
