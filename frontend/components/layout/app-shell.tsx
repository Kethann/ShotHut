"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { KeyRound, LogOut, UserRound, type LucideIcon } from "lucide-react";
import { AccountSheet } from "@/frontend/components/auth/account-sheet";
import { BrandMark } from "@/frontend/components/ui/brand-mark";
import { buttonClass } from "@/frontend/components/ui/button";
import { formatBytes, USAGE_BAR, usageLevel, usagePercent } from "@/shared/billing";
import { cn } from "@/shared/utils";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** rendered as the round gradient centre button on phones */
  primary?: boolean;
  exact?: boolean;
}

function isActive(pathname: string, item: NavItem) {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** The studio's plan at a glance, for the foot of the sidebar. Dates come preformatted from the server. */
export interface PlanSummary {
  label: string;
  usedBytes: number;
  limitBytes: number;
  /** AR albums made this plan year, and the plan's yearly allowance (null = unlimited). */
  albumsThisYear: number;
  albumLimit: number | null;
  events: number;
  /** e.g. "16 Dec 2027"; null when there is no active plan. */
  renewsOn: string | null;
  /** Only the owner pays; editors see the figures without the buy button. */
  canBuy: boolean;
}

/** The signed-in workspace: the studio (the customer) and who is using it. */
export interface Workspace {
  name: string;
  person: string;
  role: string;
  plan: PlanSummary;
}

export function AppShell({
  nav,
  brandName,
  subtitle,
  userLabel,
  workspace,
  children,
}: {
  nav: NavItem[];
  /** The app's name: ShotHut, or a white-label studio's own app name. */
  brandName: string;
  /** Shown under the app name when there is no workspace (e.g. "Super Admin"). */
  subtitle?: string;
  /** Who is signed in, when there is no workspace. */
  userLabel?: string;
  workspace?: Workspace;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  async function signOut() {
    setLeaving(true);
    if (process.env.NEXT_PUBLIC_APP_MODE === "cloud") {
      const { supabaseBrowser } = await import("@/frontend/browser/supabase");
      await supabaseBrowser().auth.signOut();
    } else {
      await fetch("/api/auth/logout", { method: "POST" });
    }
    router.replace("/login");
    router.refresh();
  }

  // Two identities, each in its own place: the app (ShotHut wordmark) and the studio using it (its logo and name).
  const app = (
    <div className="flex min-w-0 items-center gap-2.5">
      <BrandMark className="h-9 w-9" />
      <div className="min-w-0">
        <p className="font-display truncate text-[24px] leading-none">{brandName}</p>
        {!workspace && subtitle ? <p className="mt-1 truncate text-xs text-white/55">{subtitle}</p> : null}
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh md:flex">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r border-white/[0.06] bg-black/[0.12] p-5 md:flex">
        {app}
        <nav className="flex flex-col gap-1">
          {nav.map((item) => {
            const active = isActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-11 items-center gap-3 rounded-xl px-3.5 text-[14px] font-semibold transition active:scale-[0.98]",
                  item.primary && "bg-brand-gradient text-on-brand mb-3 h-12 rounded-2xl",
                  !item.primary &&
                    (active
                      ? "bg-white/[0.07] text-white before:absolute before:-left-5 before:top-2.5 before:h-6 before:w-[3px] before:rounded-r-full before:bg-[var(--brand)]"
                      : "text-white/55 hover:bg-white/[0.04] hover:text-white active:bg-white/[0.06]"),
                )}
              >
                <item.icon className="h-5 w-5" />
                {item.label}
                <PendingDot />
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto space-y-2">
          {workspace ? <PlanCard plan={workspace.plan} /> : null}
          {workspace ? (
            <p className="truncate px-1 pt-1 text-xs text-white/45" title={`${workspace.person} (${workspace.role})`}>
              {workspace.person}
              {workspace.person.toLowerCase().includes(workspace.role.toLowerCase()) ? null : <span className="text-white/30"> ({workspace.role})</span>}
            </p>
          ) : userLabel ? (
            <p className="truncate px-1 text-xs text-white/45">{userLabel}</p>
          ) : null}
          <button onClick={() => setAccountOpen(true)} className="flex h-11 w-full items-center gap-3 rounded-2xl px-4 text-sm font-semibold text-white/60 transition active:scale-[0.98] hover:bg-white/6 hover:text-white">
            <KeyRound className="h-4 w-4" /> Change password
          </button>
          <button onClick={signOut} disabled={leaving} className="flex h-11 w-full items-center gap-3 rounded-2xl px-4 text-sm font-semibold text-white/60 transition active:scale-[0.98] hover:bg-white/6 hover:text-white">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>
      <AccountSheet
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        who={workspace ? `${workspace.person} (${workspace.role})` : (userLabel ?? null)}
        onSignOut={signOut}
        leaving={leaving}
      />

      <div className="min-w-0 flex-1">
        {/* Phone header */}
        <header className="glass-strong sticky top-0 z-40 flex items-center justify-between gap-3 border-x-0 border-t-0 px-4 pb-3 safe-top md:hidden">
          {workspace ? (
            // Phones: one block, app name above the studio's name, so both read fully.
            <div className="flex min-w-0 items-center gap-2.5">
              <BrandMark className="h-10 w-10" />
              <div className="min-w-0">
                <p className="font-display truncate text-[21px] leading-none">{brandName}</p>
                <p className="mt-1 truncate text-[13px] font-semibold leading-tight text-white/80">{workspace.name}</p>
              </div>
            </div>
          ) : (
            app
          )}
          {/* Phones: one account button (password, sign out) instead of a one-tap sign-out. */}
          <button onClick={() => setAccountOpen(true)} aria-label="Your account" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/8 transition active:scale-90">
            <UserRound className="h-5 w-5" />
          </button>
        </header>

        <main className="mx-auto w-full max-w-6xl 2xl:max-w-7xl min-[1900px]:max-w-[1600px] px-4 pb-32 pt-5 md:px-8 md:pb-12 md:pt-8">{children}</main>

        {/* Phone bottom tab bar */}
        <nav className="glass-strong fixed inset-x-3 bottom-3 z-40 flex items-center justify-around rounded-[26px] px-2 pt-2 safe-bottom md:hidden" aria-label="Main">
          {nav.map((item) => {
            const active = isActive(pathname, item);
            if (item.primary) {
              return (
                <Link key={item.href} href={item.href} aria-label={item.label} className="bg-brand-gradient text-on-brand -mt-7 grid h-14 w-14 place-items-center rounded-full ring-4 ring-ink-950 transition-transform active:scale-90">
                  <item.icon className="h-6 w-6" />
                </Link>
              );
            }
            return (
              <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cn("relative flex min-h-12 min-w-16 flex-col items-center justify-center gap-0.5 rounded-2xl px-2 py-1 text-[11px] font-semibold transition-[color,transform] active:scale-90", active ? "text-white" : "text-white/45")}>
                <span className={cn("grid h-8 w-12 place-items-center rounded-full transition-colors", active && "bg-[color-mix(in_oklab,var(--brand)_18%,transparent)]")}>
                  <item.icon className={cn("h-5 w-5", active && "text-[var(--brand)]")} />
                </span>
                <span className="max-w-[4.5rem] truncate">{item.label.split(" ")[0]}</span>
                <PendingDot phone />
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

/** Instant feedback while the next page loads (Link status), so a tap never feels ignored. */
function PendingDot({ phone }: { phone?: boolean }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span
      aria-hidden
      className={cn("animate-pulse rounded-full bg-[var(--brand)]", phone ? "absolute top-0.5 h-1 w-6" : "ml-auto h-1.5 w-1.5")}
    />
  );
}

export function PageHeader({ title, subtitle, action, eyebrow }: { title: string; subtitle?: string; action?: React.ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <p className="mb-1.5 text-xs font-semibold text-[var(--brand)]">{eyebrow}</p> : null}
        <h1 className="font-display text-[34px] leading-[1.02] md:text-[44px]">{title}</h1>
        {subtitle ? <p className="mt-2 max-w-xl text-sm text-white/55">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** Plan, storage, albums and events at the foot of the sidebar; opens the wallet, or goes straight to buying storage. */
function PlanCard({ plan }: { plan: PlanSummary }) {
  const pct = usagePercent(plan.usedBytes, plan.limitBytes);
  const level = usageLevel(pct);
  return (
    <div className="surface rounded-2xl p-4">
      <Link href="/studio/wallet" className="-m-2 block rounded-xl p-2 transition hover:bg-white/[0.05]">
      <p className="line-clamp-2 text-[15px] font-semibold leading-snug">{plan.label}</p>
      {plan.renewsOn ? <p className="mt-0.5 text-xs text-[var(--gold)]/80">Renews {plan.renewsOn}</p> : null}

      <div className="mt-3.5">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-white/55">Storage</span>
          <span className="tabular-nums text-white/80">
            {formatBytes(plan.usedBytes)} <span className="text-white/40">of {formatBytes(plan.limitBytes)}</span>
          </span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.08]" role="meter" aria-label="Storage used" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={cn("h-full rounded-full", USAGE_BAR[level])} style={{ width: `${Math.max(pct, 1.5)}%` }} />
        </div>
      </div>

      <dl className="mt-3.5 grid grid-cols-2 gap-2 border-t border-edge pt-3">
        {/* Label first in the markup (dt before dd), number shown on top. */}
        <div className="flex min-w-0 flex-col-reverse justify-end gap-1">
          <dt className="text-[11px] leading-tight text-white/50">AR albums this year</dt>
          <dd className="text-lg font-semibold tabular-nums leading-none text-[var(--gold)]">
            {plan.albumsThisYear}
            {plan.albumLimit !== null ? <span className="text-xs font-medium text-white/40"> / {plan.albumLimit}</span> : null}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col-reverse justify-end gap-1">
          <dt className="text-[11px] leading-tight text-white/50">Live events</dt>
          <dd className="text-lg font-semibold tabular-nums leading-none text-[var(--gold)]">{plan.events}</dd>
        </div>
      </dl>
      </Link>
      {plan.canBuy ? (
        <Link href="/studio/wallet#buy-storage" className={cn(buttonClass("primary", "sm"), "mt-3.5 w-full")}>
          Buy storage
        </Link>
      ) : null}
    </div>
  );
}
