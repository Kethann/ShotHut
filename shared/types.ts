export type UserRole = "super_admin" | "creator_admin" | "creator_editor";
export type TenantCategory = "wedding_studio" | "album_lab" | "commercial_printer";
export type PlanTier = "founding_common" | "core_ar" | "cinema_3d_commercial" | "spatial_360_lab";
export type BillingCycle = "3_months" | "6_months" | "12_months";
export type TenantStatus = "active" | "quota_locked" | "expired" | "suspended";
export type LedgerEvent =
  | "initial_plan_activation"
  | "plan_renewal"
  | "storage_credit_recharge"
  | "admin_storage_adjustment"
  | "plan_upgrade";
export type PaymentGateway = "razorpay" | "upi_manual" | "bank_transfer";
export type ProjectType = "wedding_album" | "commercial_print" | "vr_360_tour";
export type ProjectStatus = "draft" | "published" | "archived";
export type AssetType = "target_crop" | "video_mp4" | "vr_360_panorama" | "mind_bundle" | "vit_index";

export interface FeatureFlags {
  enable_3d_shaders: boolean;
  enable_360_webxr: boolean;
  enable_cta_analytics: boolean;
  enable_sub_clients: boolean;
}

export type ThemePreset = "plum_gold" | "ruby_gold" | "luxury_dark" | "clean_light" | "royal_editorial" | "modern_print";

export interface BrandingConfig {
  portal_title: string;
  login_heading: string;
  login_subtext: string;
  login_banner_url: string | null;
  logo_url: string | null;
  primary_color: string;
  accent_color: string;
  theme_preset: ThemePreset;
  support_whatsapp: string | null;
}

export type NotificationType = "expiring_15d" | "expiring_3d" | "expired_today";

export interface CreatorNotification {
  id: string;
  tenant_id: string;
  project_id: string;
  notification_type: NotificationType;
  message: string;
  is_read: boolean;
  cycle_expires_at: string;
  created_at: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  custom_domain: string | null;
  logo_url: string | null;
  primary_color: string;
  whatsapp_number: string | null;
  instagram_handle: string | null;
  category: TenantCategory;
  plan_tier: PlanTier;
  billing_cycle: BillingCycle;
  status: TenantStatus;
  subscription_start: string;
  subscription_end: string;
  storage_credits_purchased: number;
  storage_limit_bytes: number;
  plan_slab_id: string | null;
  renewal_plan_id: string | null;
  scheduled_plan_id: string | null;
  plan_storage_bytes: number;
  addon_storage_bytes: number;
  bonus_storage_bytes: number;
  storage_used_bytes: number;
  feature_flags: FeatureFlags;
  uploads_locked: boolean;
  branding_config: BrandingConfig;
  whatsapp_reminder_template: string;
  whatsapp_webhook_url: string | null;
  whatsapp_api_token: string | null;
  website_url: string | null;
  /** Owner-set banner over the Live events page (null = the default drape). */
  studio_banner_url: string | null;
  created_at: string;
}

export interface Profile {
  id: string;
  role: UserRole;
  tenant_id: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  created_at: string;
}

export interface LedgerRow {
  id: string;
  tenant_id: string;
  event_type: LedgerEvent;
  credits_added: number;
  storage_bytes_added: number;
  amount_inr: number;
  payment_gateway: PaymentGateway | null;
  external_payment_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export type ShaderEffect = "none" | "petals" | "bokeh" | "gold_dust";
export type CtaKind = "whatsapp" | "order" | "call" | "website" | "instagram";

export interface SceneTarget {
  id: string;
  label: string;
  crop_asset_id: string;
  crop_url: string;
  width: number;
  height: number;
  trackability: number;
  video_asset_id: string | null;
  video_url: string | null;
  poster_url: string | null;
  effect: ShaderEffect;
  /** 0..0.25 fraction of the edge that fades out */
  feather: number;
}

export interface SceneCta {
  id: string;
  kind: CtaKind;
  label: string;
  value: string;
}

export interface SceneConfig {
  version: 1;
  targets: SceneTarget[];
  ctas: SceneCta[];
  /** true when targets changed after the last .mind compile */
  needs_compile?: boolean;
  /**
   * Snapshot of targets at the last publish, in .mind order. The viewer uses this, so adding or
   * removing photos never breaks a live album; video/effect edits are mirrored into it instantly.
   */
  published_targets?: SceneTarget[];
  panorama_url?: string | null;
  panorama_asset_id?: string | null;
}

export interface Project {
  id: string;
  tenant_id: string;
  title: string;
  sub_client_name: string | null;
  project_type: ProjectType;
  status: ProjectStatus;
  mind_file_url: string | null;
  vit_embeddings_url: string | null;
  scene_config: SceneConfig;
  total_size_bytes: number;
  total_scans: number;
  total_cta_clicks: number;
  client_name: string | null;
  client_whatsapp: string | null;
  event_date: string | null;
  /** null = Lifetime */
  expires_at: string | null;
  auto_whatsapp_remind: boolean;
  last_reminded_at: string | null;
  renewal_count: number;
  created_at: string;
  updated_at: string;
}

export interface MediaAsset {
  id: string;
  tenant_id: string;
  project_id: string;
  target_index: number | null;
  asset_type: AssetType;
  r2_key: string;
  public_url: string;
  file_size_bytes: number;
  vit_embedding: number[] | null;
  trackability_score: number | null;
  created_at: string;
}

/** Embedding index file stored in R2 next to the .mind bundle */
export interface VitIndexFile {
  model: string;
  dim: number;
  /** one L2-normalised vector per target, same order as SceneConfig.targets / .mind */
  vectors: number[][];
  /** for each target, indexes of other stills that look alike (same outfit/pose) */
  lookalikes: number[][];
}

/** What the public viewer receives */
export interface ViewerManifest {
  project: {
    id: string;
    title: string;
    type: ProjectType;
    updated_at: string;
    mind_file_url: string | null;
    vit_embeddings_url: string | null;
    scene: SceneConfig;
    /** null = Lifetime */
    expires_at: string | null;
  };
  brand: {
    name: string;
    logo_url: string | null;
    primary_color: string;
    accent_color: string;
    theme_preset: ThemePreset;
    whatsapp_number: string | null;
    instagram_handle: string | null;
  };
  features: FeatureFlags;
}

// ---------- Live camera-to-cloud events ----------
export type LiveEventStatus = "active" | "paused" | "expired";
export type DeviceStatus = "pending" | "paired" | "revoked" | "expired";

export interface LiveEvent {
  id: string;
  tenant_id: string;
  title: string;
  event_slug: string;
  couple_names: string | null;
  event_date: string | null;
  venue_name: string | null;
  status: LiveEventStatus;
  expires_at: string | null;
  ftp_username: string;
  ftp_password_hash: string;
  ftp_password_encrypted: string;
  allow_full_res_download: boolean;
  /** Face grouping + selfie search for this event (off = its face data is erased). */
  face_search: boolean;
  guest_selfie_only: boolean;
  watermark_enabled: boolean;
  watermark_downloads: boolean;
  total_downloads: number;
  total_photos: number;
  total_size_bytes: number;
  total_guest_views: number;
  created_at: string;
}

export interface PairedDevice {
  id: string;
  device_code: string;
  user_code: string;
  tenant_id: string | null;
  event_id: string | null;
  camera_label: string | null;
  status: DeviceStatus;
  access_token_hash: string | null;
  code_expires_at: string;
  last_upload_at: string | null;
  last_seen_at: string | null;
  created_at: string;
}

export interface EventPhoto {
  id: string;
  tenant_id: string;
  event_id: string;
  device_id: string | null;
  file_hash: string;
  original_filename: string | null;
  full_res_r2_key: string;
  full_res_url: string;
  full_res_bytes: number;
  thumb_r2_key: string;
  thumb_url: string;
  thumb_bytes: number;
  width: number;
  height: number;
  captured_at: string;
}

/** What guests receive: no keys, hashes or device data. */
export interface PublicPhoto {
  id: string;
  thumb_url: string;
  full_res_url: string | null;
  width: number;
  height: number;
  captured_at: string;
}
