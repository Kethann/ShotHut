"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import { Badge } from "@/frontend/components/ui/badge";
import { CustomPlanBuilder, DEFAULT_CUSTOM, YearPicker } from "@/frontend/components/billing/term-controls";
import { arAlbumsText, customLabel, customQuote, formatInr, formatPlanStorage, isEventPass, termQuote, type CustomSpec, type PlanSlab, type TermSettings } from "@/shared/billing";
import { cn } from "@/shared/utils";

/**
 * Public pricing: pick how many years, see each plan's total; or build a custom plan. What shows follows the super
 * admin's choices: the year choice only when multi-year is public, the calculator only when custom rates are public
 * (otherwise a way to ask for a custom plan). Without a WhatsApp number the buttons go to the contact page.
 */
export function PricingPlans({ plans: all, terms, best, whatsapp, multiYear = true, customBuilder = true }: { plans: PlanSlab[]; terms: TermSettings; best: string; whatsapp: string; multiYear?: boolean; customBuilder?: boolean }) {
  const plans = all.filter((s) => !isEventPass(s));
  const passes = all.filter(isEventPass);
  const [years, setYears] = useState(1);
  const [spec, setSpec] = useState<CustomSpec>(DEFAULT_CUSTOM);
  const [customYears, setCustomYears] = useState(terms.customMinYears);
  const [picked, setPicked] = useState<string | null>(null);
  // The builder found a ready plan that covers the custom one for less: show that plan, priced for the same years.
  function choosePlan(id: string) {
    if (multiYear) setYears(customYears);
    setPicked(id);
    document.getElementById(`plan-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  const wa = (text: string) => (whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(text)}` : "/contact");
  const external = whatsapp ? { target: "_blank", rel: "noopener" } : {};
  const tick = <Check className="mt-0.5 h-4 w-4 shrink-0 text-ok" />;

  return (
    <div className="space-y-8">
      {multiYear ? <YearPicker value={years} onChange={setYears} terms={terms} /> : null}
      <div className={cn("grid gap-4 pt-1 sm:gap-3", plans.length === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3")}>
        {plans.map((s) => {
          const q = termQuote(s.priceInr * years, years, terms);
          const popular = s.id === best;
          return (
            <div key={s.id} id={`plan-${s.id}`} className={cn("surface relative flex scroll-mt-24 flex-col rounded-[22px] p-5 sm:p-4", popular && "ring-1 ring-[var(--gold)]", picked === s.id && "ring-2 ring-[var(--gold)]")}>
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
                {...external}
                className={cn(
                  "flex h-11 items-center justify-center rounded-2xl text-sm font-semibold",
                  popular ? "rounded-full bg-[linear-gradient(112deg,#f8e6c3,#dfb97c)] text-[#301733] shadow-[inset_0_1px_#fff8e8,0_7px_24px_#d1a15b26] transition-transform hover:-translate-y-0.5" : "rounded-full bg-white/8 ring-1 ring-inset ring-edge hover:bg-white/12",
                )}
              >
                Start with {s.label}
              </a>
            </div>
          );
        })}
      </div>

      {passes.length ? (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-bold">One event, no subscription</h2>
            <p className="mt-1 text-sm text-white/60">Shoot a few events a year? Pay per event. The gallery stays open for the months shown; download everything or extend before it closes.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3 sm:gap-3">
            {passes.map((s) => (
              <div key={s.id} id={`plan-${s.id}`} className={cn("surface flex scroll-mt-24 flex-col rounded-[22px] p-5 sm:p-4", picked === s.id && "ring-2 ring-[var(--gold)]")}>
                <h3 className="text-base font-bold">{s.label}</h3>
                <p className="mt-1 text-sm leading-snug text-white/60 sm:min-h-[2.5rem]">{s.bestFor}</p>
                <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5">
                  <span className="text-[24px] font-extrabold leading-none tabular-nums">{formatInr(s.priceInr)}</span>
                  <span className="text-sm text-white/50">/ event</span>
                </p>
                <ul className="mb-5 mt-4 flex-1 space-y-1.5 text-sm text-white/80">
                  <li className="flex gap-2">{tick}1 event · gallery open {s.months} months</li>
                  <li className="flex gap-2">{tick}{formatPlanStorage(s.baseGb)} storage</li>
                  <li className="flex gap-2">{tick}{s.cameras} camera{s.cameras === 1 ? "" : "s"} · selfie search</li>
                  {s.mode !== "live_only" ? <li className="flex gap-2">{tick}{arAlbumsText(s.arAlbumsPerYear).replace(" a year", "")}</li> : null}
                </ul>
                <a
                  href={wa(`Hi, I'd like the ${s.label} pass for one event (${formatInr(s.priceInr)}).`)}
                  {...external}
                  className="flex h-11 items-center justify-center rounded-full bg-white/8 text-sm font-semibold ring-1 ring-inset ring-edge hover:bg-white/12"
                >
                  Book {s.label}
                </a>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {customBuilder ? (
        <section className="surface rounded-[22px] p-5">
          <h2 className="text-lg font-bold">Build your own plan</h2>
          <p className="mt-1 text-sm text-white/60">
            Start from a plan or from scratch, and pay only for what you need{terms.customMinYears > 1 ? `, for ${terms.customMinYears} years or more` : ""}.
          </p>
          <div className="mt-4">
            <CustomPlanBuilder spec={spec} onSpec={setSpec} years={customYears} onYears={setCustomYears} terms={terms} plans={plans} onChoosePlan={choosePlan} />
          </div>
          <a
            href={wa(`Hi, I'd like a custom plan: ${customLabel(spec).replace(/^Custom · /, "")}, for ${customYears} year${customYears === 1 ? "" : "s"} (${formatInr(customQuote(spec, customYears, terms).totalInr)}).`)}
            {...external}
            className="mt-4 flex h-11 items-center justify-center rounded-full bg-white/8 text-sm font-semibold ring-1 ring-inset ring-edge hover:bg-white/12"
          >
            Ask for this plan
          </a>
        </section>
      ) : (
        <section className="surface flex flex-col gap-4 rounded-[22px] p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold">Need something different?</h2>
            <p className="mt-1 text-sm text-white/60">Tell us your storage, cameras and team, and we&apos;ll put together a plan for your studio.</p>
          </div>
          <a
            href={wa("Hi, I'd like a custom plan for my studio.")}
            {...external}
            className="flex h-11 shrink-0 items-center justify-center rounded-full bg-white/8 px-5 text-sm font-semibold ring-1 ring-inset ring-edge hover:bg-white/12"
          >
            Ask for a custom plan
          </a>
        </section>
      )}
    </div>
  );
}
