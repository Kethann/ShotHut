import "server-only";
import { GB, slabById } from "@/shared/billing";
import { hashPassword } from "@/backend/auth/password";
import type { Query } from "@/backend/database/query";

/** Temporary local test accounts. Shown on the local login screen. */
export const TEST_ACCOUNTS = [
  { email: "superadmin@local.test", password: "Admin@123", role: "super_admin", label: "Super Admin" },
  { email: "studio@local.test", password: "Studio@123", role: "creator_admin", label: "Wedding Studio · Owner", tenant: "royal-frames" },
  { email: "editor@local.test", password: "Editor@123", role: "creator_editor", label: "Wedding Studio · Editor", tenant: "royal-frames" },
  { email: "lab@local.test", password: "Lab@123", role: "creator_admin", label: "Album Lab · Owner", tenant: "prime-album-lab" },
  { email: "print@local.test", password: "Print@123", role: "creator_admin", label: "Printer / Agency · Owner", tenant: "pixel-press" },
] as const;

const TENANTS = [
  { slug: "royal-frames", name: "Royal Frames Studio", category: "wedding_studio", color: "#ff4f8b", slab: "professional_12m", wa: "+91 98765 43210", ig: "royalframes" },
  { slug: "prime-album-lab", name: "Prime Album Lab", category: "album_lab", color: "#8b5cf6", slab: "signature_12m", wa: "+91 98765 11111", ig: "primealbumlab" },
  { slug: "pixel-press", name: "Pixel Press & Ads", category: "commercial_printer", color: "#f59e0b", slab: "essential_12m", wa: "+91 98765 22222", ig: "pixelpress" },
] as const;

export async function seedLocal(q: Query): Promise<void> {
  const tenantIds = new Map<string, string>();
  for (const t of TENANTS) {
    const plan = slabById(t.slab);
    if (!plan) throw new Error(`seed: unknown plan ${t.slab}`);
    const [row] = await q<{ id: string }>(
      `insert into public.tenants (name, slug, category, primary_color, billing_cycle, whatsapp_number, instagram_handle, subscription_end)
       values ($1, $2, $3::public.tenant_category, $4, $5::public.billing_cycle, $6, $7, now()) returning id`,
      [t.name, t.slug, t.category, t.color, plan.cycle, t.wa, t.ig],
    );
    tenantIds.set(t.slug, row!.id);
    await q(
      `select public.apply_billing_change($1::uuid, 'initial_plan_activation', $2::bigint, $3::numeric,
         'upi_manual', null, 'Seeded test plan', null, $4::public.billing_cycle, $5::text, null)`,
      [row!.id, plan.baseGb * GB, plan.priceInr, plan.cycle, plan.id],
    );
  }
  for (const a of TEST_ACCOUNTS) {
    const [u] = await q<{ id: string }>(
      "insert into auth.users (email, encrypted_password) values ($1, $2) returning id",
      [a.email, await hashPassword(a.password)],
    );
    await q(
      "insert into public.profiles (id, role, tenant_id, full_name, email) values ($1, $2::public.user_role, $3, $4, $5)",
      [u!.id, a.role, "tenant" in a ? tenantIds.get(a.tenant) : null, a.label, a.email],
    );
  }
}
