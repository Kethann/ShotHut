import "server-only";
import { normaliseBranding } from "@/shared/branding";
import { one } from "@/backend/database/query";
import type { BrandingConfig, FeatureFlags, ProjectType, SceneConfig, TenantStatus, ViewerManifest } from "@/shared/types";

const DEFAULT_FLAGS: FeatureFlags = { enable_3d_shaders: true, enable_360_webxr: true, enable_cta_analytics: true, enable_sub_clients: true };

interface Row {
  id: string;
  title: string;
  project_type: ProjectType;
  updated_at: string;
  mind_file_url: string | null;
  vit_embeddings_url: string | null;
  scene_config: SceneConfig;
  expires_at: string | null;
  t_name: string;
  t_logo: string | null;
  t_wa: string | null;
  t_ig: string | null;
  t_status: TenantStatus;
  t_flags: Partial<FeatureFlags> | null;
  t_branding: Partial<BrandingConfig> | null;
}

/** Published album + studio brand for the zero-login viewer (expiry is decided by the viewer page). */
export async function loadManifest(projectId: string): Promise<ViewerManifest | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) return null;
  const r = await one<Row>(
    `select p.id, p.title, p.project_type, p.updated_at, p.mind_file_url, p.vit_embeddings_url, p.scene_config, p.expires_at,
            t.name t_name, t.logo_url t_logo, t.whatsapp_number t_wa, t.instagram_handle t_ig,
            t.status t_status, t.feature_flags t_flags, t.branding_config t_branding
       from public.projects p join public.tenants t on t.id = p.tenant_id
      where p.id = $1 and p.status = 'published'`,
    [projectId],
  );
  if (!r || r.t_status === "suspended") return null;
  const b = normaliseBranding(r.t_branding, r.t_name);
  return {
    project: {
      id: r.id,
      title: r.title,
      type: r.project_type,
      updated_at: r.updated_at,
      mind_file_url: r.mind_file_url,
      vit_embeddings_url: r.vit_embeddings_url,
      // Viewer always uses the snapshot that matches the compiled .mind.
      scene: { ...r.scene_config, targets: r.scene_config.published_targets ?? r.scene_config.targets },
      expires_at: r.expires_at,
    },
    brand: {
      name: r.t_name,
      logo_url: b.logo_url ?? r.t_logo,
      primary_color: b.primary_color,
      accent_color: b.accent_color,
      theme_preset: b.theme_preset,
      whatsapp_number: b.support_whatsapp ?? r.t_wa,
      instagram_handle: r.t_ig,
    },
    features: { ...DEFAULT_FLAGS, ...(r.t_flags ?? {}) },
  };
}

export function isExpired(m: ViewerManifest): boolean {
  return !!m.project.expires_at && new Date(m.project.expires_at).getTime() <= Date.now();
}
