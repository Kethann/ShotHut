import type { Metadata } from "next";
import { AdminShell } from "@/components/admin/admin-shell";
import { requireSuperAdminPage } from "@/lib/auth";
import { SHOTHUT_STYLE, SHOTHUT_THEME } from "@/lib/branding";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: { default: "Super Admin", template: "%s · Super Admin" } };

export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSuperAdminPage();
  return (
    <div className={cn(SHOTHUT_THEME, "app-bg min-h-dvh text-white")} style={SHOTHUT_STYLE}>
      <AdminShell userLabel={s.profile.full_name ?? s.email ?? "Super admin"}>{children}</AdminShell>
    </div>
  );
}
