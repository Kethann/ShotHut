import type { Metadata } from "next";
import { PageHeader } from "@/components/app-shell";
import { BannerSettings } from "@/components/studio/banner-settings";
import { SavedCameras } from "@/components/studio/saved-cameras";
import { SettingsForm } from "@/components/studio/settings-form";
import { TeamCard, type TeamMember } from "@/components/studio/team-card";
import { q } from "@/lib/db";
import { planCatalog } from "@/lib/plans";
import { requireCreatorPage } from "@/lib/auth";
import { planName } from "@/lib/billing";
import { normaliseBranding } from "@/lib/branding";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { tenant, profile, userId } = await requireCreatorPage();
  const team = await q<TeamMember>(
    "select id, full_name, email, phone, role from public.profiles where tenant_id = $1 order by (role = 'creator_admin') desc, created_at",
    [tenant.id],
  );
  const saved = await q<{ id: string; model_id: string; label: string }>("select id, model_id, label from public.studio_cameras where tenant_id = $1 order by created_at", [tenant.id]);
  const loginUrl = tenant.custom_domain
    ? `https://${tenant.custom_domain}/login`
    : `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/login?studio=${tenant.slug}`;
  return (
    <>
      <PageHeader title="Settings" />
      <div className="mb-4">
        <BannerSettings
          name={tenant.name}
          logoUrl={normaliseBranding(tenant.branding_config, tenant.name).logo_url ?? tenant.logo_url}
          bannerUrl={tenant.studio_banner_url ?? null}
          planLabel={planName(tenant.plan_slab_id)}
          canEdit={profile.role === "creator_admin"}
        />
      </div>
      <div className="mb-4">
        <TeamCard members={team} meId={userId} isOwner={profile.role === "creator_admin"} loginUrl={loginUrl} />
      </div>
      <div className="mb-4">
        <SavedCameras saved={saved} canEdit={profile.role === "creator_admin"} planSlabId={tenant.plan_slab_id} catalog={await planCatalog()} />
      </div>
      <SettingsForm
        canEdit={profile.role === "creator_admin"}
        loginUrl={loginUrl}
        studioName={tenant.name}
        initial={{
          whatsapp_number: tenant.whatsapp_number ?? "",
          instagram_handle: tenant.instagram_handle ?? "",
          whatsapp_reminder_template: tenant.whatsapp_reminder_template,
          whatsapp_webhook_url: tenant.whatsapp_webhook_url ?? "",
          hasToken: !!tenant.whatsapp_api_token,
          website_url: tenant.website_url ?? "",
        }}
      />
    </>
  );
}
