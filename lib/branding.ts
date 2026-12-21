import type { BrandingConfig, ThemePreset } from "./types";

export const DEFAULT_BRANDING: BrandingConfig = {
  portal_title: "ShotHut",
  login_heading: "Welcome back",
  login_subtext: "Manage your live galleries and AR albums.",
  login_banner_url: null,
  logo_url: null,
  primary_color: "#9A48C8",
  accent_color: "#F2D89B",
  theme_preset: "plum_gold",
  support_whatsapp: null,
};

// Each look is taken from something a photo studio already works with: silk, sindoor and brass, an onyx album box,
// ivory print paper, a royal invitation, a printer's ink. Ids are stored on studios, so they never change.
// Every brand colour keeps its button text at 5:1 or better (white or dark, picked by onBrandColor).
export const THEME_PRESETS: { id: ThemePreset; label: string; primary: string; accent: string }[] = [
  { id: "plum_gold", label: "Plum & Soft Gold", primary: "#9A48C8", accent: "#F2D89B" },
  { id: "ruby_gold", label: "Sindoor Ruby & Brass", primary: "#D02C44", accent: "#E9C98A" },
  { id: "luxury_dark", label: "Onyx & Champagne", primary: "#D8B46E", accent: "#8C6B3E" },
  { id: "clean_light", label: "Ivory & Rosewood", primary: "#A23B52", accent: "#C9A77A" },
  { id: "royal_editorial", label: "Royal Aubergine & Gold", primary: "#CFA54A", accent: "#6B3A8E" },
  { id: "modern_print", label: "Ink & Cobalt", primary: "#5B7CFF", accent: "#F0E4CF" },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Merges stored config over defaults and validates colours, so bad data can never break a page. */
export function normaliseBranding(cfg: Partial<BrandingConfig> | null | undefined, fallbackTitle?: string): BrandingConfig {
  const c = { ...DEFAULT_BRANDING, ...(cfg ?? {}) };
  return {
    ...c,
    portal_title: c.portal_title || fallbackTitle || DEFAULT_BRANDING.portal_title,
    primary_color: HEX.test(c.primary_color) ? c.primary_color : DEFAULT_BRANDING.primary_color,
    accent_color: HEX.test(c.accent_color) ? c.accent_color : DEFAULT_BRANDING.accent_color,
    theme_preset: THEME_PRESETS.some((p) => p.id === c.theme_preset) ? c.theme_preset : DEFAULT_BRANDING.theme_preset,
  };
}

/** Relative luminance (WCAG) of a #rrggbb colour. */
function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

/** Dark or white text — whichever reads better on the brand colour (gold gets dark text, deep pink gets white). */
export function onBrandColor(hex: string): string {
  if (!HEX.test(hex)) return "#ffffff";
  const L = luminance(hex);
  const contrastWhite = 1.05 / (L + 0.05);
  const contrastDark = (L + 0.05) / (luminance("#1a1408") + 0.05);
  return contrastDark >= contrastWhite ? "#1a1408" : "#ffffff";
}

/** CSS variables + theme class to apply a studio's look to any subtree (or <html>). */
export function brandStyle(b: Pick<BrandingConfig, "primary_color" | "accent_color">): React.CSSProperties {
  return {
    "--brand": b.primary_color,
    "--brand-2": `color-mix(in oklab, ${b.primary_color} 70%, #000)`,
    "--accent": b.accent_color,
    "--on-brand": onBrandColor(b.primary_color),
  } as React.CSSProperties;
}

export function themeClass(preset: ThemePreset): string {
  return `theme-${preset}`;
}

/**
 * ShotHut's own look (plum, gold and ivory) for the app itself: the studio workspace and super admin.
 * Studio branding is for what guests and clients see (gallery, AR viewer, login portal), not the app.
 */
export const SHOTHUT_THEME = "theme-shothut";
export const SHOTHUT_STYLE = {
  "--brand": "#9A48C8",
  "--brand-2": "#4B1766",
  "--accent": "#F2D89B",
  "--on-brand": "#FFFFFF",
} as React.CSSProperties;

/** Fills {{placeholders}} in the studio's WhatsApp reminder template. */
export function fillTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? "");
}
