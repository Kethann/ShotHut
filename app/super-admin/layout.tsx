import type { Metadata } from "next";
import { AdminShell } from "@/frontend/components/admin/admin-shell";
import { requireSuperAdminPage } from "@/backend/auth/session";
import { SHOTHUT_STYLE, SHOTHUT_THEME } from "@/shared/branding";
import { cn } from "@/shared/utils";

export const metadata: Metadata = { title: { default: "Super Admin", template: "%s · Super Admin" } };

export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSuperAdminPage();
  return (
    <div className={cn(SHOTHUT_THEME, "app-bg min-h-dvh text-white")} style={SHOTHUT_STYLE}>
      <AdminShell userLabel={s.profile.full_name ?? s.email ?? "Super admin"}>{children}</AdminShell>
    </div>
  );
}
