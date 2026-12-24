import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { BannerSettings } from "@/frontend/components/studio/banner-settings";
import { SavedCameras } from "@/frontend/components/studio/saved-cameras";
import { SettingsForm } from "@/frontend/components/studio/settings-form";
import { TeamCard, type TeamMember } from "@/frontend/components/studio/team-card";
import { q } from "@/backend/database/query";
import { planCatalog } from "@/backend/billing/plans";
import { requireCreatorPage } from "@/backend/auth/session";
import { entitlements, planName } from "@/shared/billing";
import { normaliseBranding } from "@/shared/branding";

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
        <TeamCard members={team} meId={userId} isOwner={profile.role === "creator_admin"} loginUrl={loginUrl} limit={entitlements(tenant.plan_slab_id).teamLogins} />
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
      {/* Google Play requires a way to delete the account from inside the app. */}
      <p className="mt-8 text-center text-sm text-white/45">
        Want to close your account?{" "}
        <Link href="/delete-account" className="text-white/75 underline underline-offset-2 hover:text-white">
          Delete account and data
        </Link>
      </p>
    </>
  );
}
