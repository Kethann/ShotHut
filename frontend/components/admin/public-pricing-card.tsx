"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { savePublicPricing } from "@/app/super-admin/plans/actions";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Toggle } from "@/frontend/components/ui/input";
import { useToast } from "@/frontend/components/ui/toast";
import type { PublicPricing } from "@/backend/billing/plans";

const SWITCHES: { key: keyof PublicPricing; label: string; hint: string }[] = [
  { key: "compare", label: "Plan comparison table", hint: "The plans side by side: storage, cameras, AR albums, logins and monthly price." },
  { key: "multiYear", label: "Buying for several years", hint: "The year choice and the multi-year discount. Off: plans are shown for one year." },
  { key: "customBuilder", label: "Custom plan calculator", hint: "Shows the rates custom plans are priced from. Off: visitors ask you for a custom plan instead." },
  { key: "storagePrices", label: "Extra storage prices", hint: "The price list for extra storage. Off: visitors ask you for a price." },
];

/** Which pricing details the public pricing page shows. The plans themselves are always shown. */
export function PublicPricingCard({ initial }: { initial: PublicPricing }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState(initial);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await savePublicPricing(v);
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast("Saved. The pricing page shows your choices now.");
    router.refresh();
  }

  return (
    <Card>
      <form onSubmit={save} className="space-y-4">
        <SectionTitle title="What the pricing page shows" hint="The plans and their prices are always shown. Choose what else visitors see." />
        <div className="space-y-3">
          {SWITCHES.map((s) => (
            <Toggle key={s.key} checked={v[s.key]} onChange={(on) => setV({ ...v, [s.key]: on })} label={s.label} hint={s.hint} />
          ))}
        </div>
        <Button type="submit" loading={busy}>Save</Button>
      </form>
    </Card>
  );
}
