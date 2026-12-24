"use client";
import { House, Plus, Radio, Settings, Wallet } from "lucide-react";
import { AppShell, type NavItem, type Workspace } from "@/frontend/components/layout/app-shell";

const NAV: NavItem[] = [
  { href: "/studio", label: "Home", icon: House, exact: true },
  { href: "/studio/events", label: "Live events", icon: Radio },
  { href: "/studio/projects/new", label: "New album", icon: Plus, primary: true },
  { href: "/studio/wallet", label: "Plan & billing", icon: Wallet },
  { href: "/studio/settings", label: "Settings", icon: Settings },
];

export function StudioShell(props: { brandName: string; workspace: Workspace; children: React.ReactNode }) {
  return <AppShell nav={NAV} {...props} />;
}
