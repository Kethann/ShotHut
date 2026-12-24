"use client";
import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { Field, Input, Select, Toggle } from "@/frontend/components/ui/input";
import { ALBUM_PRESETS, applyPreset, endOfDayInput, fromLocalInput, NO_EXPIRY_LABEL, startOfTodayInput } from "@/shared/expiry";
import { cn } from "@/shared/utils";
import type { ProjectDetailsInput } from "@/app/studio/actions";
import type { ProjectType } from "@/shared/types";

export interface DetailsValue {
  title: string;
  client_name: string;
  client_whatsapp: string;
  event_date: string;
  sub_client_name: string;
  project_type: ProjectType;
  /** datetime-local string; "" means No expiry */
  expires_local: string;
  auto_whatsapp_remind: boolean;
}

export function toActionInput(v: DetailsValue): ProjectDetailsInput {
  return {
    title: v.title,
    client_name: v.client_name,
    client_whatsapp: v.client_whatsapp,
    event_date: v.event_date,
    sub_client_name: v.sub_client_name,
    project_type: v.project_type,
    expires_at: v.expires_local ? (fromLocalInput(v.expires_local)?.toISOString() ?? null) : null,
    auto_whatsapp_remind: v.auto_whatsapp_remind,
  };
}

export function ProjectDetailsForm({
  initial,
  showSubClient,
  lockType,
  submitLabel,
  onSubmit,
}: {
  initial: DetailsValue;
  showSubClient: boolean;
  lockType?: boolean;
  submitLabel: string;
  onSubmit: (v: DetailsValue) => Promise<void>;
}) {
  const [v, setV] = useState<DetailsValue>(initial);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof DetailsValue>(k: K, val: DetailsValue[K]) => setV((x) => ({ ...x, [k]: val }));

  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSubmit(v);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Album title">
        <Input required maxLength={160} value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="Rahul & Priya — Wedding" />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Client / couple name">
          <Input maxLength={120} value={v.client_name} onChange={(e) => set("client_name", e.target.value)} placeholder="Rahul & Priya" />
        </Field>
        <Field label="Client WhatsApp" >
          <Input type="tel" inputMode="tel" maxLength={30} value={v.client_whatsapp} onChange={(e) => set("client_whatsapp", e.target.value)} placeholder="+91 98765 43210" />
        </Field>
        <Field label="Event date">
          <Input type="date" value={v.event_date} onChange={(e) => set("event_date", e.target.value)} />
        </Field>
        <Field label="Album type">
          <Select value={v.project_type} disabled={lockType} onChange={(e) => set("project_type", e.target.value as ProjectType)}>
            <option value="wedding_album">Wedding album</option>
            <option value="commercial_print">Commercial print</option>
            <option value="vr_360_tour">360° venue tour</option>
          </Select>
        </Field>
        {showSubClient ? (
          <Field label="Photographer / sub-client">
            <Input maxLength={120} value={v.sub_client_name} onChange={(e) => set("sub_client_name", e.target.value)} placeholder="Optional" />
          </Field>
        ) : null}
      </div>

      <div className="space-y-3 rounded-3xl border border-edge bg-white/4 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="h-4 w-4 text-[var(--brand)]" /> Album expiry</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Album expiry">
          {ALBUM_PRESETS.map((p) => {
            const value = endOfDayInput(applyPreset(p.id, null));
            const active = v.expires_local === value;
            return (
              <button
                type="button"
                role="radio"
                aria-checked={active}
                key={p.id}
                onClick={() => set("expires_local", value)}
                className={cn("h-12 rounded-2xl text-sm font-semibold transition active:scale-[0.97]", active ? "bg-brand-gradient text-on-brand" : "bg-white/8 hover:bg-white/14")}
              >
                {p.label}
              </button>
            );
          })}
          <button
            type="button"
            role="radio"
            aria-checked={!v.expires_local}
            onClick={() => set("expires_local", "")}
            className={cn("h-12 rounded-2xl text-sm font-semibold transition active:scale-[0.97]", !v.expires_local ? "bg-brand-gradient text-on-brand" : "bg-white/8 hover:bg-white/14")}
          >
            {NO_EXPIRY_LABEL}
          </button>
        </div>
        <Field label="Expires on">
          <Input type="datetime-local" value={v.expires_local} min={startOfTodayInput()} onChange={(e) => set("expires_local", e.target.value)} />
        </Field>
        <Toggle checked={v.auto_whatsapp_remind} onChange={(x) => set("auto_whatsapp_remind", x)} label="Automatic WhatsApp reminders"  />
      </div>

      <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy}>{submitLabel}</Button>
    </form>
  );
}
