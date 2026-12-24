import { StudioShell } from "@/frontend/components/studio/studio-shell";
import { requireCreatorPage } from "@/backend/auth/session";
import { entitlements, planName, slabById } from "@/shared/billing";
import { SHOTHUT_STYLE, SHOTHUT_THEME } from "@/shared/branding";
import { COMPANY } from "@/shared/company";
import { one } from "@/backend/database/query";
import { formatDate } from "@/shared/utils";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const { tenant, profile, email } = await requireCreatorPage();
  const slab = slabById(tenant.plan_slab_id);
  // The plan year is the plan length ending at the subscription end (same window the album allowance uses).
  const counts = await one<{ albums: number; events: number }>(
    `select (select count(*)::int from public.projects
              where tenant_id = $1 and created_at > $2::timestamptz - make_interval(months => $3)) as albums,
            (select count(*)::int from public.live_events where tenant_id = $1) as events`,
    [tenant.id, tenant.subscription_end, slab?.months ?? 12],
  );
  return (
    // The workspace always wears ShotHut's plum, gold and ivory; the studio's own branding is for its guests.
    <div className={SHOTHUT_THEME} style={SHOTHUT_STYLE}>
      <div className="app-bg min-h-dvh text-white">
        <StudioShell
          brandName={COMPANY.brand}
          workspace={{
            name: tenant.name,
            person: profile.full_name ?? email ?? "Signed in",
            role: profile.role === "creator_admin" ? "Owner" : "Editor",
            plan: {
              label: planName(tenant.plan_slab_id),
              usedBytes: tenant.storage_used_bytes,
              limitBytes: tenant.storage_limit_bytes,
              albumsThisYear: counts?.albums ?? 0,
              albumLimit: entitlements(tenant.plan_slab_id).arAlbumsPerYear,
              events: counts?.events ?? 0,
              renewsOn: slab && tenant.subscription_end ? formatDate(tenant.subscription_end) : null,
              canBuy: profile.role === "creator_admin" && tenant.status !== "suspended",
            },
          }}
        >
          {children}
        </StudioShell>
      </div>
    </div>
  );
}
