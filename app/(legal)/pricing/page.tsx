import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { Doc, List, Section } from "@/components/legal/doc";
import { Badge } from "@/components/ui/badge";
import { COMPANY } from "@/lib/company";
import { syncPlanCatalog } from "@/lib/plans";
import { addonRatePerGbYear, formatInr, CURRENT_PLANS, FEATURE_MODE_LABEL, type PlanSlab } from "@/lib/billing";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pricing" };
// Prices come from the super admin's plan settings, so render on request.
export const dynamic = "force-dynamic";

const INCLUDED = [
  "Live event galleries with camera cloud sync: photos go from the camera to guests as you shoot",
  "AR albums: printed photos play their video when scanned",
  "AI Sort: blurry, duplicate and closed-eye shots found for you; couples, groups and portraits sorted",
  "People, highlights and chapters; guests find their photos with a selfie",
  "QR downloads: guests scan to download their photos, albums and selections",
  "Watermarked downloads and download history",
  "Your logo and colours",
  "Logins for your team (up to 25)",
];

const ADDON_TIERS = [
  { from: 10, label: "Under 100 GB" },
  { from: 100, label: "100–249 GB" },
  { from: 250, label: "250–499 GB" },
  { from: 500, label: "500 GB or more" },
];

function planFeatures(s: PlanSlab): string[] {
  const f = [FEATURE_MODE_LABEL[s.mode]];
  if (s.mode !== "ar_only") f.push(`${s.cameras} paired camera${s.cameras === 1 ? "" : "s"} per event`);
  if (s.mode !== "live_only") f.push(s.arAlbumsPerYear === null ? "Unlimited AR albums" : `${s.arAlbumsPerYear} AR albums a year`);
  if (s.customDomain) f.push("Your own domain");
  if (s.whiteLabelPwa) f.push("White-label app");
  return f;
}

export default async function PricingPage() {
  await syncPlanCatalog();
  const c = COMPANY;
  const digits = c.phone.replace(/\D/g, "");
  const best = "professional_12m";
  return (
    <Doc
      title="Pricing"
      updated={false}
      intro={<p>Three plans, every feature in each; pick the size that fits your studio. Pay once for the period — no automatic charges.{c.gstin ? " Prices include GST." : " Prices are final, with no hidden fees."}</p>}
    >
      <div className="grid gap-3">
        {CURRENT_PLANS.map((s) => {
          const msg = encodeURIComponent(`Hi, I'd like to start the ${s.label} plan (${formatInr(s.priceInr)}).`);
          return (
            <div key={s.id} className={cn("surface rounded-[22px] p-5", s.id === best && "ring-1 ring-[var(--gold)]")}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-bold">
                    {s.label}
                    {s.id === best ? <Badge tone="gold" className="ml-2 align-middle">Most popular</Badge> : null}
                  </p>
                  <p className="text-sm text-white/55">{s.bestFor}</p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-extrabold tabular-nums">{formatInr(s.priceInr)}</p>
                  <p className="text-xs text-white/45">≈ {formatInr(Math.round(s.priceInr / s.months))}/month</p>
                </div>
              </div>
              <p className="mt-3 text-sm font-semibold text-white/80">
                {s.baseGb >= 1000 ? `${s.baseGb / 1000} TB` : `${s.baseGb} GB`} storage · {s.months} months
              </p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {planFeatures(s).map((f) => (
                  <li key={f} className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-white/70 ring-1 ring-inset ring-white/10">{f}</li>
                ))}
              </ul>
              <a
                href={`https://wa.me/${digits}?text=${msg}`}
                target="_blank"
                rel="noopener"
                className={cn(
                  "mt-4 flex h-11 items-center justify-center rounded-2xl text-sm font-semibold",
                  s.id === best ? "bg-brand-gradient text-on-brand" : "bg-white/8 hover:bg-white/12",
                )}
              >
                Get started
              </a>
            </div>
          );
        })}
      </div>

      <Section title="Every plan includes">
        <ul className="space-y-2">
          {INCLUDED.map((f) => (
            <li key={f} className="flex gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /> {f}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Extra storage">
        <p>Need more space mid-plan? Add it any time. You pay only for the months left, and the more you add, the less each GB costs.</p>
        <div className="surface overflow-hidden rounded-2xl">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-white/45">
                <th className="px-4 py-2.5 font-medium">Amount</th>
                <th className="px-4 py-2.5 text-right font-medium">Per GB per year</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {ADDON_TIERS.map((t) => (
                <tr key={t.label}>
                  <td className="px-4 py-2.5">{t.label}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatInr(addonRatePerGbYear(t.from))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Good to know">
        <List
          items={[
            "Storage is a firm limit: uploads pause when it’s full; nothing is ever deleted.",
            "Albums and galleries run for a set time (up to 2 years) and can be renewed. There are no lifetime albums.",
            "AI Sort finds blurry shots, duplicates and closed eyes, so you can free space before you need more.",
            "Upgrade any time — you pay only the difference for the months left.",
            "Extra storage you keep is added to your renewal; drop it to pay less.",
            "When a plan ends, your published albums stay live; uploads resume when you renew.",
            <>
              Payment by UPI, card, net banking or bank transfer. See our <Link href="/refunds">refund policy</Link>.
            </>,
          ]}
        />
      </Section>
    </Doc>
  );
}
