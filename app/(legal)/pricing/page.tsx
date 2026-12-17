import type { Metadata } from "next";
import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { Doc, List, Section } from "@/components/legal/doc";
import { COMPANY } from "@/lib/company";
import { syncPlanCatalog, termSettings } from "@/lib/plans";
import { PricingPlans } from "@/components/billing/pricing-plans";
import { CURRENT_PLANS, formatInr, formatPlanStorage, RECHARGE_PACKS, type PlanSlab } from "@/lib/billing";
import { cn } from "@/lib/utils";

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
  const digits = c.phone.replace(/\D/g, "");
  const best = "professional_12m";
  const plans = CURRENT_PLANS;
  const terms = await termSettings();
  return (
    <Doc
      title="Pricing"
      updated={false}
      intro={
        <p>
          Every plan has live galleries, AR albums and AI Sort. Bigger plans add storage, cameras, AR albums and team
          logins. Pay for 1 year or more at once, with no automatic charges.{c.gstin ? " Prices include GST." : " No hidden fees."}
        </p>
      }
    >
      <PricingPlans plans={plans.map((p) => ({ ...p }))} terms={terms} best={best} whatsapp={digits} />

      <Section title="Compare plans">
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
      </Section>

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
        <p>Add space any time. You pay only for the months left.</p>
        <div className="surface overflow-hidden rounded-2xl">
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
        </div>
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
