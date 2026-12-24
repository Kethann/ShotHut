"use client";
import { useId } from "react";
import { cn } from "@/shared/utils";

/** The same explicit privacy choice in event creation and event settings. */
export function GuestAccessChoice({ restricted, onChange, disabled = false, selfieReady = true }: {
  restricted: boolean; onChange: (restricted: boolean) => void; disabled?: boolean;
  /** False when this server can't match selfies yet: "Only their photos" can't be chosen. */
  selfieReady?: boolean;
}) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="mb-2 text-sm font-semibold">What can guests see?</legend>
      {[
        { value: true, title: "Only their photos", description: selfieReady ? "Guests use a selfie to find photos of themselves." : "Not available yet: selfie matching isn't set up on this server." },
        { value: false, title: "All event photos", description: "Guests can browse everything. Selfie search is optional." },
      ].map((option) => {
        const off = option.value && !selfieReady && !restricted;
        return (
        <label key={String(option.value)} className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition", restricted === option.value ? "border-[var(--brand)] bg-white/8" : "border-white/10 bg-white/[0.03]", disabled && "cursor-wait opacity-60", off && "cursor-not-allowed opacity-55")}>
          <input type="radio" name={name} checked={restricted === option.value} disabled={off} onChange={() => onChange(option.value)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand)]" />
          <span><span className="block text-sm font-semibold">{option.title}</span><span className="mt-1 block text-xs leading-relaxed text-white/60">{option.description}</span></span>
        </label>
        );
      })}
    </fieldset>
  );
}
