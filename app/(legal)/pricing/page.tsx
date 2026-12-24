import type { Metadata } from "next";
import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { Doc, List, Section } from "@/frontend/components/legal/doc";
import { COMPANY, shown } from "@/shared/company";
import { publicPricing, syncPlanCatalog, termSettings } from "@/backend/billing/plans";
import { PricingPlans } from "@/frontend/components/billing/pricing-plans";
import { CURRENT_PLANS, formatInr, formatPlanStorage, isEventPass, RECHARGE_PACKS, type PlanSlab, type TermSettings } from "@/shared/billing";
import { cn } from "@/shared/utils";

export const metadata: Metadata = { title: "Pricing" };
// Prices come from the super admin's plan settings, so render on request.
export const dynamic = "force-dynamic";

const INCLUDED = [
  "Live galleries: photos reach guests as you shoot",
  "AR albums: printed photos play their video",
  "AI Sort: finds blurry, duplicate and closed-eye shots",
  "Guests find their photos with a selfie",
  "QR downloads and watermarks",
  "Your logo and colours",
];


type Row = { label: string; value: (s: PlanSlab) => React.ReactNode };
const no = <Minus className="mx-auto h-4 w-4 text-white/25" aria-label="Not included" />;

/** The facts that differ between plans, one row each, so studios compare like for like. */
const COMPARE: Row[] = [
  { label: "Storage", value: (s) => formatPlanStorage(s.baseGb) },
  { label: "Cameras on one event", value: (s) => (s.mode === "ar_only" ? no : s.cameras) },
  { label: "AR albums a year", value: (s) => (s.mode === "live_only" ? no : s.arAlbumsPerYear === null ? "Unlimited" : s.arAlbumsPerYear) },
  { label: "Team logins", value: (s) => s.teamLogins },
  { label: "Per month, paid yearly", value: (s) => formatInr(Math.round(s.priceInr / s.months)) },
];

export default async function PricingPage() {
  await syncPlanCatalog();
  const c = COMPANY;
  // a placeholder phone number would send visitors nowhere: while it is unset, the plan buttons go to the contact page
  const digits = shown(c.phone).replace(/\D/g, "");
  const best = "professional_12m";
  // Yearly plans in the comparison table; the cards also show the event passes.
  const plans = CURRENT_PLANS.filter((s) => !isEventPass(s));
  const show = await publicPricing();
  const all = await termSettings();
  // Only what the super admin chose to publish reaches the page (and the browser): the per-unit rates custom plans are
  // priced from are left out unless the calculator is public, and the multi-year discount unless multi-year is.
  const terms: TermSettings = {
    ...all,
    multiYearPercent: show.multiYear ? all.multiYearPercent : 0,
    maxYears: show.multiYear ? all.maxYears : 1,
    ...(show.customBuilder ? {} : { customBaseInr: 0, customPer100GbInr: 0, customPer100GbBulkInr: 0, customPerCameraInr: 0, customPer10ArInr: 0, customUnlimitedArInr: 0, customPerLoginInr: 0 }),
  };
  return (
    <Doc
      title="Pricing"
      updated={false}
      intro={
        <p>
          Every plan has live galleries, AR albums and AI Sort. Bigger plans add storage, cameras, AR albums and team
          logins. Or pay for a single event with an event pass. {show.multiYear ? "Pay for 1 year or more at once" : "Pay for the year at once"}, with no automatic charges.{c.gstin ? " Prices include GST." : " No hidden fees."}
        </p>
      }
    >
      <PricingPlans plans={CURRENT_PLANS.map((p) => ({ ...p }))} terms={terms} best={best} whatsapp={digits} multiYear={show.multiYear} customBuilder={show.customBuilder} />

      {show.compare ? <Section title="Compare plans">
        <div className="surface overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-white/8">
                <th scope="col" className="sticky left-0 bg-[var(--color-ink-900)] px-4 py-3 text-left text-xs font-medium text-white/50">
                  <span className="sr-only">Feature</span>
                </th>
                {plans.map((s) => (
                  <th key={s.id} scope="col" className={cn("px-3 py-3 text-center font-semibold", s.id === best && "text-[var(--gold)]")}>
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {COMPARE.map((r) => (
                <tr key={r.label}>
                  <th scope="row" className="sticky left-0 bg-[var(--color-ink-900)] px-4 py-2.5 text-left font-normal text-white/70">{r.label}</th>
                  {plans.map((s) => (
                    <td key={s.id} className="px-3 py-2.5 text-center font-semibold tabular-nums">{r.value(s)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section> : null}

      <Section title="Every plan includes">
        <ul className="space-y-2">
          {INCLUDED.map((f) => (
            <li key={f} className="flex gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-ok" /> {f}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Extra storage">
        <p>Add space any time. You pay only for the months left.{show.storagePrices ? "" : " Ask us for a price for the space you need."}</p>
        {show.storagePrices ? <div className="surface overflow-hidden rounded-2xl">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-white/8">
              {RECHARGE_PACKS.map((p) => (
                <tr key={p.gb}>
                  <td className="px-4 py-2.5">+{formatPlanStorage(p.gb)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                    {formatInr(p.priceInr)} <span className="font-normal text-white/50">/ year</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div> : null}
      </Section>

      <Section title="Good to know">
        <List
          items={[
            "When storage is full, uploads pause. Nothing is deleted.",
            "Upgrade any time and pay only the difference for the months left.",
            "When a plan ends, published albums stay live. Uploads resume when you renew.",
            <>
              Payment by UPI, card, net banking or bank transfer. See our <Link href="/refunds">refund policy</Link>.
            </>,
          ]}
        />
      </Section>
    </Doc>
  );
}
