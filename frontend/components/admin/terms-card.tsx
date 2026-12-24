"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveTermSettings } from "@/app/super-admin/plans/actions";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Field, Input } from "@/frontend/components/ui/input";
import { useToast } from "@/frontend/components/ui/toast";
import { customQuote, formatInr, type TermSettings } from "@/shared/billing";
import { DEFAULT_CUSTOM } from "@/frontend/components/billing/term-controls";

type Key = keyof TermSettings;
const FIELDS: { key: Key; label: string; hint?: string }[] = [
  { key: "multiYearPercent", label: "Multi-year discount (%)", hint: "For 2 years or more. Up to 50%." },
  { key: "maxYears", label: "Longest term (years)", hint: "2 to 10" },
  { key: "customMinYears", label: "Custom plan minimum (years)", hint: "1 or more" },
  { key: "customBaseInr", label: "Base price a year (₹)" },
  { key: "customPer100GbInr", label: "Per 100 GB a year, first 500 GB (₹)" },
  { key: "customPer100GbBulkInr", label: "Per 100 GB a year, above 500 GB (₹)" },
  { key: "customPerCameraInr", label: "Per camera a year (₹)" },
  { key: "customPer10ArInr", label: "Per 10 AR albums a year (₹)" },
  { key: "customUnlimitedArInr", label: "Unlimited AR albums a year (₹)" },
  { key: "customPerLoginInr", label: "Per extra team login a year (₹)", hint: "The first login is in the base price" },
  { key: "customSelfieInr", label: "Selfie search a year (₹)" },
  { key: "customAiSortInr", label: "AI Sort a year (₹)" },
];

/** Multi-year discount, longest term and custom plan rates. Changes apply to new purchases only. */
export function TermsCard({ initial }: { initial: TermSettings }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState<Record<Key, string>>(() => Object.fromEntries(FIELDS.map((x) => [x.key, String(initial[x.key])])) as Record<Key, string>);
  const values = Object.fromEntries(FIELDS.map((x) => [x.key, Number(f[x.key]) || 0])) as unknown as TermSettings;
  const sample = customQuote(DEFAULT_CUSTOM, Math.max(values.customMinYears, 2), values);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await saveTermSettings(values);
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast("Saved. New purchases use these prices.");
    router.refresh();
  }

  return (
    <Card>
      <form onSubmit={save} className="space-y-4">
        <SectionTitle title="Multi-year and custom plans" hint="Applies to new purchases only." />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {FIELDS.slice(0, 3).map((x) => (
            <Field key={x.key} label={x.label} hint={x.hint}>
              <Input inputMode="decimal" value={f[x.key]} required onChange={(e) => setF({ ...f, [x.key]: e.target.value.replace(/[^\d.]/g, "") })} />
            </Field>
          ))}
        </div>
        <p className="pt-1 text-sm font-semibold text-white/85">Custom plan prices</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {FIELDS.slice(3).map((x) => (
            <Field key={x.key} label={x.label}>
              <Input inputMode="numeric" value={f[x.key]} required onChange={(e) => setF({ ...f, [x.key]: e.target.value.replace(/\D/g, "") })} />
            </Field>
          ))}
        </div>
        <p className="rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/65 ring-1 ring-inset ring-white/10">
          Example: 500 GB, 3 cameras, 30 AR albums and 5 logins for {sample.years} years costs{" "}
          <b className="text-white tabular-nums">{formatInr(sample.totalInr)}</b> (about {formatInr(sample.yearlyInr)} a year).
        </p>
        <Button type="submit" loading={busy}>Save</Button>
      </form>
    </Card>
  );
}
