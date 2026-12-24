// Creates (or removes) the temporary test studios and logins in the cloud database (Supabase).
// The same accounts as local mode (backend/database/seed.ts), minus the super admin: the login page shows these passwords to
// anyone, and a public super admin login would hand over the whole platform.
//
//   node --experimental-strip-types --no-warnings scripts/tools/seed-cloud-test-accounts.mjs            create / refresh
//   node --experimental-strip-types --no-warnings scripts/tools/seed-cloud-test-accounts.mjs --remove   delete them all
//
// Reads NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and MIGRATION_DATABASE_URL (or DATABASE_URL) from the
// environment or .env.local. Safe to run again: existing studios and logins are reused and their passwords reset.
import { readFileSync, existsSync } from "node:fs";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";
import { GB, slabById } from "../../shared/billing.ts";

const fileEnv = existsSync(".env.local")
  ? Object.fromEntries(
      readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l))
        .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")]; }),
    )
  : {};
const env = (k) => process.env[k] || fileEnv[k] || "";

// Keep in step with TEST_ACCOUNTS in backend/database/seed.ts (the login page lists those).
const CLOUD_TEST_ACCOUNTS = [
  { email: "studio@local.test", password: "Studio@123", role: "creator_admin", label: "Wedding Studio · Owner", tenant: "royal-frames" },
  { email: "editor@local.test", password: "Editor@123", role: "creator_editor", label: "Wedding Studio · Editor", tenant: "royal-frames" },
  { email: "lab@local.test", password: "Lab@123", role: "creator_admin", label: "Album Lab · Owner", tenant: "prime-album-lab" },
  { email: "print@local.test", password: "Print@123", role: "creator_admin", label: "Printer / Agency · Owner", tenant: "pixel-press" },
];
const TENANTS = [
  { slug: "royal-frames", name: "Royal Frames Studio", category: "wedding_studio", color: "#ff4f8b", slab: "professional_12m", wa: "+91 98765 43210", ig: "royalframes" },
  { slug: "prime-album-lab", name: "Prime Album Lab", category: "album_lab", color: "#8b5cf6", slab: "signature_12m", wa: "+91 98765 11111", ig: "primealbumlab" },
  { slug: "pixel-press", name: "Pixel Press & Ads", category: "commercial_printer", color: "#f59e0b", slab: "essential_12m", wa: "+91 98765 22222", ig: "pixelpress" },
];

if (env("NEXT_PUBLIC_APP_MODE") !== "cloud") throw new Error("This is for cloud mode. .env.local is not in cloud mode.");
const supabase = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const sql = postgres(env("MIGRATION_DATABASE_URL") || env("DATABASE_URL"), { max: 1, prepare: false });

async function findUser(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit || data.users.length < 200) return hit ?? null;
  }
  return null;
}

async function create() {
  const tenantIds = new Map();
  for (const t of TENANTS) {
    const [existing] = await sql`select id from public.tenants where slug = ${t.slug}`;
    if (existing) { tenantIds.set(t.slug, existing.id); console.log(`studio ${t.slug}: already there`); continue; }
    const plan = slabById(t.slab);
    if (!plan) throw new Error(`unknown plan ${t.slab}`);
    await sql.begin(async (tx) => {
      const [row] = await tx`
        insert into public.tenants (name, slug, category, primary_color, billing_cycle, whatsapp_number, instagram_handle, subscription_end)
        values (${t.name}, ${t.slug}, ${t.category}::public.tenant_category, ${t.color}, ${plan.cycle}::public.billing_cycle, ${t.wa}, ${t.ig}, now())
        returning id`;
      await tx`select public.apply_billing_change(${row.id}::uuid, 'initial_plan_activation', ${plan.baseGb * GB}::bigint, ${plan.priceInr}::numeric,
        'upi_manual', null, 'Test studio (temporary)', null, ${plan.cycle}::public.billing_cycle, ${plan.id}::text, null)`;
      tenantIds.set(t.slug, row.id);
    });
    console.log(`studio ${t.slug}: created`);
  }
  for (const a of CLOUD_TEST_ACCOUNTS) {
    let user = await findUser(a.email);
    if (user) {
      const { error } = await supabase.auth.admin.updateUserById(user.id, { password: a.password, email_confirm: true });
      if (error) throw error;
    } else {
      const { data, error } = await supabase.auth.admin.createUser({ email: a.email, password: a.password, email_confirm: true });
      if (error) throw error;
      user = data.user;
    }
    await sql`
      insert into public.profiles (id, role, tenant_id, full_name, email)
      values (${user.id}, ${a.role}::public.user_role, ${tenantIds.get(a.tenant)}, ${a.label}, ${a.email})
      on conflict (id) do update set role = excluded.role, tenant_id = excluded.tenant_id, full_name = excluded.full_name, email = excluded.email`;
    console.log(`login ${a.email}: ready`);
  }
}

async function remove() {
  for (const a of CLOUD_TEST_ACCOUNTS) {
    const user = await findUser(a.email);
    if (!user) continue;
    await sql`delete from public.profiles where id = ${user.id}`;
    const { error } = await supabase.auth.admin.deleteUser(user.id);
    if (error) throw error;
    console.log(`login ${a.email}: removed`);
  }
  for (const t of TENANTS) {
    const res = await sql`delete from public.tenants where slug = ${t.slug}`.catch((e) => e);
    if (res instanceof Error) console.log(`studio ${t.slug}: not removed (${res.message}). Delete it from the super admin screen.`);
    else if (res.count) console.log(`studio ${t.slug}: removed`);
  }
}

try {
  await (process.argv.includes("--remove") ? remove() : create());
} finally {
  await sql.end();
}
