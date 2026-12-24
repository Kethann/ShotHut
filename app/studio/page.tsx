import { StudioDashboard } from "@/frontend/components/studio/dashboard";
import { requireCreatorPage, writeBlockReason } from "@/backend/auth/session";
import { q } from "@/backend/database/query";
import { insightSummary } from "@/backend/events/insights";
import type { CreatorNotification, Project } from "@/shared/types";

export default async function StudioHome() {
  const { tenant, profile } = await requireCreatorPage();
  const [projects, notifications, insights] = await Promise.all([
    q<Project>(
      `select * from public.projects where tenant_id = $1 order by
         case when expires_at is not null and expires_at <= now() + interval '15 days' then 0 else 1 end, updated_at desc`,
      [tenant.id],
    ),
    q<CreatorNotification>(
      "select * from public.creator_notifications where tenant_id = $1 and not is_read order by created_at desc limit 20",
      [tenant.id],
    ),
    insightSummary(tenant.id),
  ]);
  return (
    <StudioDashboard
      tenant={{
        name: tenant.name,
        used: tenant.storage_used_bytes,
        limit: tenant.storage_limit_bytes,
        subscriptionEnd: tenant.subscription_end,
        blockReason: writeBlockReason(tenant) ?? (tenant.uploads_locked ? "New uploads are locked for your workspace. Contact support." : null),
      }}
      isOwner={profile.role === "creator_admin"}
      projects={projects}
      notifications={notifications}
      insights={insights}
    />
  );
}
