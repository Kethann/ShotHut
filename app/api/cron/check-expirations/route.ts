import { assertPublicHttpsUrl } from "@/backend/events/public-endpoint";
import { fillTemplate } from "@/shared/branding";
import { cronGuard } from "@/backend/auth/cron-auth";
import { q } from "@/backend/database/query";
import { open } from "@/backend/auth/secret-box";
import type { NotificationType } from "@/shared/types";
import { formatDate, normaliseWhatsapp } from "@/shared/utils";

export const runtime = "nodejs";
export const maxDuration = 60;

interface Due {
  project_id: string;
  tenant_id: string;
  title: string;
  client_name: string | null;
  client_whatsapp: string | null;
  expires_at: string;
  auto_whatsapp_remind: boolean;
  kind: NotificationType;
  tenant_name: string;
  template: string;
  webhook_url: string | null;
  api_token: string | null;
}

const MESSAGE: Record<NotificationType, (title: string, date: string) => string> = {
  expiring_15d: (t, d) => `“${t}” expires in 15 days (${d}). Renew to keep it scanning.`,
  expiring_3d: (t, d) => `“${t}” expires in 3 days (${d}). Renew now so the client's album keeps playing.`,
  expired_today: (t) => `“${t}” expired today. Renew any time — the QR code keeps working once renewed.`,
};

/**
 * Daily. Raises at most one alert per album per window per expiry cycle (unique constraint + ON CONFLICT),
 * so re-runs and renewals never double-notify. Auto-reminders go through the studio's own WhatsApp
 * Business webhook when configured.
 */
export async function GET(req: Request) {
  const denied = cronGuard(req);
  if (denied) return denied;

  // Windows: 15d → (3d, 15d]; 3d → (0, 3d]; expired_today → expired within the last 24h.
  const due = await q<Due>(
    `select p.id as project_id, p.tenant_id, p.title, p.client_name, p.client_whatsapp, p.expires_at, p.auto_whatsapp_remind,
            case when p.expires_at <= now() then 'expired_today'
                 when p.expires_at <= now() + interval '3 days' then 'expiring_3d'
                 else 'expiring_15d' end as kind,
            t.name as tenant_name, t.whatsapp_reminder_template as template, t.whatsapp_webhook_url as webhook_url, t.whatsapp_api_token as api_token
       from public.projects p
       join public.tenants t on t.id = p.tenant_id
      where p.expires_at is not null
        and p.status <> 'archived'
        and t.status <> 'suspended'
        and p.expires_at > now() - interval '1 day'
        and p.expires_at <= now() + interval '15 days'`,
  );

  let created = 0;
  let sent = 0;
  let failed = 0;
  for (const d of due) {
    const inserted = await q<{ id: string }>(
      `insert into public.creator_notifications (tenant_id, project_id, notification_type, message, cycle_expires_at)
       values ($1, $2, $3::public.notification_type, $4, $5)
       on conflict (project_id, notification_type, cycle_expires_at) do nothing
       returning id`,
      [d.tenant_id, d.project_id, d.kind, MESSAGE[d.kind](d.title, formatDate(d.expires_at)), d.expires_at],
    );
    if (!inserted.length) continue; // already handled for this cycle
    created++;

    if (!d.auto_whatsapp_remind || !d.client_whatsapp || !d.webhook_url) continue;
    const text = fillTemplate(d.template, {
      client_name: d.client_name ?? "there",
      album_title: d.title,
      studio_name: d.tenant_name,
      expiry_date: formatDate(d.expires_at),
    });
    const token = d.api_token ? (open(d.api_token) ?? d.api_token) : null;
    try {
      // Re-checked at send time: the host's address may have changed since the studio saved it.
      const target = await assertPublicHttpsUrl(d.webhook_url);
      const res = await fetch(target, {
        method: "POST",
        redirect: "manual", // a redirect could lead into the server's own network
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          to: normaliseWhatsapp(d.client_whatsapp),
          message: text,
          album_id: d.project_id,
          album_title: d.title,
          expires_at: d.expires_at,
          type: d.kind,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`webhook ${res.status}`);
      await q("update public.projects set last_reminded_at = now() where id = $1", [d.project_id]);
      sent++;
    } catch (e) {
      failed++;
      console.warn("[check-expirations] WhatsApp webhook failed", d.tenant_id, e instanceof Error ? e.message : e);
    }
  }

  return Response.json({ checked: due.length, notifications: created, whatsapp_sent: sent, whatsapp_failed: failed });
}
