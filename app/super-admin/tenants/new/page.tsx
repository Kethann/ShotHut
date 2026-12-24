import type { Metadata } from "next";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { ProvisionForm } from "@/frontend/components/admin/provision-form";
import { requireSuperAdminPage } from "@/backend/auth/session";
import { planCatalog, termSettings } from "@/backend/billing/plans";

export const metadata: Metadata = { title: "Add partner" };

export default async function NewTenantPage() {
  await requireSuperAdminPage();
  return (
    <>
      <PageHeader title="Add partner" />
      <ProvisionForm catalog={await planCatalog()} terms={await termSettings()} />
    </>
  );
}
