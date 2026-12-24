"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Copy, Link2, MessageCircle, Webhook, ChevronDown } from "lucide-react";
import { updateStudioSettings } from "@/app/studio/actions";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Field, Input, Textarea } from "@/frontend/components/ui/input";
import { useToast } from "@/frontend/components/ui/toast";
import { fillTemplate } from "@/shared/branding";
import { copyText } from "@/frontend/browser/clipboard";

export function SettingsForm({
  canEdit,
  loginUrl,
  studioName,
  initial,
}: {
  canEdit: boolean;
  loginUrl: string;
  studioName: string;
  initial: { whatsapp_number: string; instagram_handle: string; whatsapp_reminder_template: string; whatsapp_webhook_url: string; hasToken: boolean; website_url: string };
}) {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState({ ...initial, whatsapp_api_token: "" });
  const [busy, setBusy] = useState(false);
  const fullLogin = loginUrl.startsWith("http") ? loginUrl : typeof window !== "undefined" ? `${window.location.origin}${loginUrl}` : loginUrl;
  const preview = fillTemplate(v.whatsapp_reminder_template, { client_name: "Priya", album_title: "Rahul & Priya Wedding", studio_name: studioName, expiry_date: "12 Jan 2027" });

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await updateStudioSettings({
          whatsapp_number: v.whatsapp_number,
          instagram_handle: v.instagram_handle,
          whatsapp_reminder_template: v.whatsapp_reminder_template,
          whatsapp_webhook_url: v.whatsapp_webhook_url,
          whatsapp_api_token: v.whatsapp_api_token ? v.whatsapp_api_token : null,
          website_url: v.website_url,
        });
        setBusy(false);
        if (!r.ok) return toast(r.error, "error");
        toast("Settings saved");
        setV((x) => ({ ...x, whatsapp_api_token: "" }));
        router.refresh();
      }}
    >
      <Card className="space-y-3">
        <SectionTitle title="Your team login link"  />
        <div className="flex gap-2">
          <Input readOnly value={fullLogin} className="font-mono text-base pointer-fine:text-xs" aria-label="Login link" onFocus={(e) => e.currentTarget.select()} />
          <Button
            type="button"
            variant="glass"
            aria-label="Copy login link"
            onClick={async (e) => {
              const input = e.currentTarget.parentElement?.querySelector("input");
              if (await copyText(fullLogin)) return toast("Link copied");
              // No clipboard access: select the link so it can be copied by hand.
              input?.focus();
              input?.select();
              toast("Select and copy the link above", "error");
            }}
          >
            <Copy className="h-4 w-4" />
          </Button>
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="Contact"  />
        <Field label="Studio website" >
          <Input disabled={!canEdit} type="url" inputMode="url" value={v.website_url} onChange={(e) => setV({ ...v, website_url: e.target.value })} placeholder="www.yourstudio.com" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Studio WhatsApp"><Input disabled={!canEdit} type="tel" value={v.whatsapp_number} onChange={(e) => setV({ ...v, whatsapp_number: e.target.value })} placeholder="+91 98765 43210" /></Field>
          <Field label="Instagram"><Input disabled={!canEdit} value={v.instagram_handle} onChange={(e) => setV({ ...v, instagram_handle: e.target.value })} placeholder="@yourstudio" /></Field>
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="Renewal reminder message"  />
        <Field label="Message" hint="Placeholders: {{client_name}} {{album_title}} {{studio_name}} {{expiry_date}}">
          <Textarea disabled={!canEdit} rows={4} value={v.whatsapp_reminder_template} onChange={(e) => setV({ ...v, whatsapp_reminder_template: e.target.value })} />
        </Field>
        <div className="rounded-2xl bg-ok/10 p-4 text-sm">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-ok"><MessageCircle className="h-3.5 w-3.5" /> Preview</p>
          <p className="whitespace-pre-wrap text-white/85">{preview}</p>
        </div>
      </Card>

      <Card className="space-y-4">
        <details className="group" open={Boolean(v.whatsapp_webhook_url) || undefined}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
            <span>
              <span className="block text-[17px] font-semibold tracking-tight">Automatic reminders</span>
              <span className="block text-[13px] text-white/50">Optional. For studios with a WhatsApp sending service.</span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-white/50 transition group-open:rotate-180" />
          </summary>
          <div className="mt-4 space-y-4">
            <Field label="Sending service address (https)" hint="Reminders go out 15 and 3 days before an album expires.">
              <Input disabled={!canEdit} type="url" value={v.whatsapp_webhook_url} onChange={(e) => setV({ ...v, whatsapp_webhook_url: e.target.value })} placeholder="https://api.your-provider.com/send" />
            </Field>
            <Field label="Access key" hint={initial.hasToken ? "A key is saved. Type a new one to replace it." : "From your sending service."}>
              <Input disabled={!canEdit} type="password" autoComplete="off" value={v.whatsapp_api_token} onChange={(e) => setV({ ...v, whatsapp_api_token: e.target.value })} placeholder={initial.hasToken ? "••••••••" : "Paste key"} />
            </Field>
            <p className="flex items-start gap-2 text-xs text-white/40"><Webhook className="mt-0.5 h-3.5 w-3.5 shrink-0" /> For your developer: POST JSON {"{ to, message, album_title, client_name, expires_at, type }"} with Authorization: Bearer key.</p>
          </div>
        </details>
      </Card>

      {canEdit ? <Button type="submit" size="lg" loading={busy}><Link2 className="h-4 w-4" /> Save settings</Button> : <p className="text-sm text-white/55">Only the studio owner can change settings.</p>}
    </form>
  );
}
