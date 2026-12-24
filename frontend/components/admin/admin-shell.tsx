"use client";
import { BadgePercent, LayoutGrid, Plus, ReceiptText } from "lucide-react";
import { AppShell, type NavItem } from "@/frontend/components/layout/app-shell";

const NAV: NavItem[] = [
  { href: "/super-admin", label: "Dashboard", icon: LayoutGrid, exact: true },
  { href: "/super-admin/tenants/new", label: "Add partner", icon: Plus, primary: true },
  { href: "/super-admin/plans", label: "Plans & discounts", icon: BadgePercent },
  { href: "/super-admin/ledger", label: "Ledger", icon: ReceiptText },
];

export function AdminShell({ userLabel, children }: { userLabel: string; children: React.ReactNode }) {
  return (
    <AppShell nav={NAV} brandName="ShotHut" subtitle="Super Admin" userLabel={userLabel}>
      {children}
    </AppShell>
  );
}
