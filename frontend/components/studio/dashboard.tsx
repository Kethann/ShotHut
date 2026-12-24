"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  AlertTriangle, Bell, CalendarClock, Eye, HardDrive, Images, LayoutGrid, MessageCircle, MoreHorizontal, Plus, RefreshCw, ScanLine, Search, Square, Trash2, Wallet, X,
} from "lucide-react";
import { deleteProject, extendProjectExpiry, markNotificationsRead, whatsappReminder } from "@/app/studio/actions";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { Badge } from "@/frontend/components/ui/badge";
import { Button, ButtonLink } from "@/frontend/components/ui/button";
import { Card, EmptyState, Stat } from "@/frontend/components/ui/card";
import { Sheet } from "@/frontend/components/ui/sheet";
import { StorageMeter } from "@/frontend/components/ui/storage-meter";
import { useToast } from "@/frontend/components/ui/toast";
import { formatBytes, usageLevel, usagePercent } from "@/shared/billing";
import { ALBUM_PRESETS, countdownLabel, expiryBucket, NO_EXPIRY_LABEL, type ExpiryBucket, type ExpiryChoice } from "@/shared/expiry";
import { cn, daysUntil, formatDate } from "@/shared/utils";
import type { CreatorNotification, Project } from "@/shared/types";
import type { InsightSummary } from "@/shared/insight-categories";
import { PhotoSortHero } from "./photo-sort-hero";

type Filter = "all" | "active" | "expiring" | "expired" | "lifetime";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "expiring", label: "Expiring soon" },
  { id: "expired", label: "Expired" },
  { id: "lifetime", label: "No end date" },
];

const bucketTone: Record<ExpiryBucket, "good" | "warn" | "bad" | "neutral"> = { active: "good", expiring: "warn", expired: "bad", lifetime: "neutral" };

export function StudioDashboard({
  tenant,
  isOwner,
  projects,
  notifications,
  insights,
}: {
  tenant: { name: string; used: number; limit: number; subscriptionEnd: string; blockReason: string | null };
  isOwner: boolean;
  projects: Project[];
  notifications: CreatorNotification[];
  insights: InsightSummary;
}) {
  const router = useRouter();
  const toast = useToast();
  const [markingRead, startMarkRead] = useTransition();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [large, setLarge] = useState(false);
  useEffect(() => setLarge(localStorage.getItem("arl.albums.large") === "1"), []);
  const toggleLarge = () =>
    setLarge((v) => {
      localStorage.setItem("arl.albums.large", v ? "0" : "1");
      return !v;
    });
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<Project | null>(null);

  const alerts = useMemo(() => projects.filter((p) => ["expiring", "expired"].includes(expiryBucket(p.expires_at)) && p.status !== "draft"), [projects]);
  useEffect(() => {
    // Pop the renewal alerts once per browser session.
    if (alerts.length && !sessionStorage.getItem("arl.alerts.seen")) {
      sessionStorage.setItem("arl.alerts.seen", "1");
      setAlertsOpen(true);
    }
  }, [alerts.length]);

  const qNorm = query.trim().toLowerCase();
  const shown = projects.filter((p) => {
    if (filter !== "all" && expiryBucket(p.expires_at) !== filter) return false;
    if (!qNorm) return true;
    return [p.title, p.client_name, p.sub_client_name].some((v) => v?.toLowerCase().includes(qNorm));
  });
  const pct = usagePercent(tenant.used, tenant.limit);
  const scans = projects.reduce((s, p) => s + p.total_scans, 0);
  const planDays = daysUntil(tenant.subscriptionEnd);

  return (
    <>
      <PageHeader title="Home" subtitle={`${projects.length} album${projects.length === 1 ? "" : "s"} and ${insights.analysed.toLocaleString("en-IN")} event photos`} />

      {/* Quick actions: the things studios do most, big and first. */}
      <nav aria-label="Quick actions" className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        <QuickAction href="/studio/projects/new" label="New album" primary />
        <QuickAction href="/studio/events" label="Live events" />
        <QuickAction onClick={() => setAlertsOpen(true)} label="Renewals" sub={alerts.length ? `${alerts.length} need attention` : "All up to date"} badge={alerts.length || undefined} />
        {isOwner ? <QuickAction href="/studio/wallet" label="Plan & billing" /> : null}
        <QuickAction href="/studio/settings" label="Settings" className="hidden lg:flex" />
      </nav>

      {tenant.blockReason ? (
        <Card className="mb-5 flex flex-col gap-3 border-warn/30 bg-warn/10 sm:flex-row sm:items-center">
          <AlertTriangle className="h-6 w-6 shrink-0 text-warn" />
          <p className="flex-1 text-sm font-medium">{tenant.blockReason}</p>
          {isOwner ? <ButtonLink href="/studio/wallet" size="sm">Recharge / renew</ButtonLink> : null}
        </Card>
      ) : null}

      <PhotoSortHero initial={insights} />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <p className="flex items-center gap-2 text-sm font-semibold text-white/70"><HardDrive className="h-4 w-4" /> Storage</p>
            {isOwner ? (
              <Link href="/studio/wallet" className={cn("hit relative text-sm font-semibold", usageLevel(pct) === "ok" ? "text-white/60" : "text-[var(--brand)]")}>
                Add storage
              </Link>
            ) : null}
          </div>
          <StorageMeter used={tenant.used} limit={tenant.limit} />
        </Card>
        <Stat label="Guest scans" value={scans.toLocaleString("en-IN")} />
        <Stat label="Plan" value={planDays > 0 ? `${planDays} days` : "Expired"} sub={`renews ${formatDate(tenant.subscriptionEnd)}`} />
      </div>

      {notifications.length ? (
        <Card className="mt-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="flex items-center gap-2 text-sm font-semibold"><Bell className="h-4 w-4 text-[var(--brand)]" /> {notifications.length} new alert{notifications.length > 1 ? "s" : ""}</p>
            <button
              type="button"
              disabled={markingRead}
              onClick={() =>
                startMarkRead(async () => {
                  const r = await markNotificationsRead();
                  if (!r.ok) return toast(r.error, "error");
                  router.refresh();
                })
              }
              className="text-xs font-semibold text-white/55 hover:text-white disabled:opacity-50"
            >
              {markingRead ? "Clearing…" : "Mark all read"}
            </button>
          </div>
          <ul className="space-y-1.5">
            {notifications.slice(0, 4).map((n) => (
              <li key={n.id} className="text-sm text-white/70">• {n.message}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mb-3 mt-9 flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-display text-[28px] leading-none md:text-[32px]">Your albums</h2>
        <div className="flex flex-wrap items-center gap-2">
          {projects.length >= 4 ? (
            <label className="relative">
              <span className="sr-only">Search albums</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search albums or clients"
                className="h-10 w-48 rounded-full bg-white/[0.06] pl-9 pr-8 text-sm text-white placeholder:text-white/45 ring-1 ring-inset ring-white/10 focus:bg-white/[0.1] focus:outline-none sm:w-56"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear album search"
                  className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-white/55 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              ) : null}
            </label>
          ) : null}
          <button
            onClick={toggleLarge}
            aria-pressed={large}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.06] px-3.5 text-sm font-semibold text-white/75 ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.1] active:scale-95"
          >
            {large ? <LayoutGrid className="h-4 w-4" /> : <Square className="h-4 w-4" />} {large ? "Compact" : "Bigger photos"}
          </button>
        </div>
      </div>
      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4">
        {FILTERS.map((f) => {
          const count = f.id === "all" ? projects.length : projects.filter((p) => expiryBucket(p.expires_at) === f.id).length;
          // Older albums may have no end date; the chip only shows while any are left.
          if (f.id === "lifetime" && !count) return null;
          return (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={cn("h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition active:scale-95", filter === f.id ? "bg-white text-ink-950 shadow-[0_8px_20px_-10px_rgb(255_255_255/0.5)]" : "bg-white/[0.06] text-white/70 ring-1 ring-inset ring-white/10 hover:bg-white/[0.1]")}
            >
              {f.label} <span className="opacity-60">{count}</span>
            </button>
          );
        })}
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={<Images className="h-7 w-7" />}
          title={projects.length ? "Nothing here" : "Create your first AR album"}
          text={projects.length ? (qNorm ? "No albums match that search." : "No albums match this filter.") : "Add photos, attach a video to each, and print the QR."}
          action={
            !projects.length ? (
              <ButtonLink href="/studio/projects/new"><Plus className="h-4 w-4" /> New album</ButtonLink>
            ) : qNorm ? (
              <Button variant="glass" size="sm" onClick={() => setQuery("")}>Clear search</Button>
            ) : undefined
          }
        />
      ) : (
        <div className={cn("grid grid-cols-1 gap-3", large ? "lg:grid-cols-2 min-[1900px]:grid-cols-3" : "sm:grid-cols-2 xl:grid-cols-3 min-[1900px]:grid-cols-4")}>
          {shown.map((p) => (
            <AlbumCard key={p.id} p={p} large={large} onMenu={() => setMenuFor(p)} />
          ))}
        </div>
      )}

      <RenewalAlerts open={alertsOpen} onClose={() => setAlertsOpen(false)} albums={alerts} />
      <AlbumActions project={menuFor} isOwner={isOwner} onClose={() => setMenuFor(null)} />
    </>
  );
}

function QuickAction({
  href, onClick, label, sub, primary, badge, className,
}: {
  href?: string;
  onClick?: () => void;
  label: string;
  sub?: string;
  primary?: boolean;
  badge?: number;
  className?: string;
}) {
  // Plain, labelled buttons: the words say where each goes, so no icon tiles. The main action is the one filled in ruby.
  const cls = cn(
    "relative flex min-h-[4.5rem] flex-col justify-center rounded-2xl px-4 py-3 text-left ring-1 ring-inset transition-colors duration-150 active:scale-[0.98]",
    primary ? "bg-[var(--brand)] text-on-brand ring-black/10 hover:bg-[var(--brand-2)]" : "bg-white/[0.04] ring-edge hover:bg-white/[0.08]",
    className,
  );
  const body = (
    <>
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-semibold">{label}</span>
        {sub ? <span className={cn("block truncate text-xs", primary ? "opacity-80" : "text-white/50")}>{sub}</span> : null}
      </span>
      {badge ? <span className="absolute right-2.5 top-2.5 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--brand)] px-1.5 text-[11px] font-bold text-white">{badge}</span> : null}
    </>
  );
  return href ? (
    <Link href={href} className={cls}>{body}</Link>
  ) : (
    <button onClick={onClick} className={cls}>{body}</button>
  );
}

function AlbumCard({ p, large, onMenu }: { p: Project; large: boolean; onMenu: () => void }) {
  const bucket = expiryBucket(p.expires_at);
  const cover = p.scene_config.targets[0]?.crop_url;
  const videos = p.scene_config.targets.filter((t) => t.video_url).length;
  return (
    <Card className="cv-auto group overflow-hidden p-0">
      <Link href={`/studio/projects/${p.id}`} className="block">
        <div className={cn("relative overflow-hidden bg-white/5", large ? "aspect-[4/3]" : "aspect-[16/10]")}>
          {cover ? <img src={cover} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" /> : <div className="grid h-full place-items-center text-white/30"><Images className="h-10 w-10" /></div>}
          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/70 to-transparent" />
          <div className="absolute left-3 top-3 flex gap-1.5">
            {p.status === "draft" ? <Badge>Draft</Badge> : null}
            {p.status === "archived" ? <Badge>Archived</Badge> : null}
            {p.status === "published" && bucket !== "expired" ? <Badge tone="good">Live</Badge> : null}
          </div>
          <Badge tone={bucketTone[bucket]} className="absolute right-3 top-3">
            <CalendarClock className="h-3 w-3" /> <span suppressHydrationWarning>{countdownLabel(p.expires_at)}</span>
          </Badge>
        </div>
      </Link>
      <div className="flex items-start gap-3 p-4">
        <Link href={`/studio/projects/${p.id}`} className="min-w-0 flex-1">
          <p className="truncate font-bold">{p.title}</p>
          <p className="truncate text-xs text-white/55">{[p.client_name, p.sub_client_name].filter(Boolean).join(" · ") || "No client set"}</p>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-white/55">
            <span className="flex items-center gap-1"><ScanLine className="h-3.5 w-3.5" /> {p.total_scans}</span>
            <span className="flex items-center gap-1"><Images className="h-3.5 w-3.5" /> {p.scene_config.targets.length} photos · {videos} videos</span>
            <span className="flex items-center gap-1"><HardDrive className="h-3.5 w-3.5" /> {formatBytes(p.total_size_bytes)}</span>
          </div>
        </Link>
        <button onClick={onMenu} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/8 transition active:scale-90 hover:bg-white/14" aria-label={`Actions for ${p.title}`}>
          <MoreHorizontal className="h-5 w-5" />
        </button>
      </div>
    </Card>
  );
}

function useAlbumOps() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const renew = (id: string, preset: ExpiryChoice, done?: () => void) =>
    start(async () => {
      const r = await extendProjectExpiry(id, preset);
      if (!r.ok) return toast(r.error, "error");
      toast(r.data.expires_at ? `Extended to ${formatDate(r.data.expires_at)}` : "Album now has no expiry.");
      done?.();
      router.refresh();
    });
  const remind = (id: string) =>
    start(async () => {
      const r = await whatsappReminder(id);
      if (!r.ok) return toast(r.error, "error");
      window.open(r.data.url, "_blank", "noopener");
      router.refresh();
    });
  return { pending, renew, remind };
}

function RenewalAlerts({ open, onClose, albums }: { open: boolean; onClose: () => void; albums: Project[] }) {
  const { pending, renew, remind } = useAlbumOps();
  return (
    <Sheet open={open} onClose={onClose} title="Album renewal & collection alerts">
      <div className="space-y-3">
        {albums.map((p) => {
          const bucket = expiryBucket(p.expires_at);
          return (
            <div key={p.id} className="rounded-2xl border border-edge bg-white/5 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-bold">{p.title}</p>
                  <p className="text-xs text-white/55">{p.client_name ?? "No client"} · {formatBytes(p.total_size_bytes)}</p>
                </div>
                <Badge tone={bucket === "expired" ? "bad" : "warn"}><span suppressHydrationWarning>{countdownLabel(p.expires_at)}</span></Badge>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {ALBUM_PRESETS.map((pr) => (
                  <button key={pr.id} disabled={pending} onClick={() => renew(p.id, pr.id)} className="h-10 rounded-xl bg-white/8 text-xs font-semibold hover:bg-white/14 disabled:opacity-50">
                    {pr.label.replace("Months", "Mo").replace("Years", "Yr").replace("Year", "Yr")}
                  </button>
                ))}
              </div>
              <Button variant="glass" size="sm" className="mt-2 w-full" disabled={pending || !p.client_whatsapp} onClick={() => remind(p.id)}>
                <MessageCircle className="h-4 w-4" /> {p.client_whatsapp ? "WhatsApp client" : "No client WhatsApp number"}
              </Button>
              {p.last_reminded_at ? <p className="mt-1.5 text-center text-[11px] text-white/45">Last reminded {formatDate(p.last_reminded_at)}</p> : null}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

function AlbumActions({ project, isOwner, onClose }: { project: Project | null; isOwner: boolean; onClose: () => void }) {
  const { pending, renew, remind } = useAlbumOps();
  const router = useRouter();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [deleting, startDelete] = useTransition();
  useEffect(() => setConfirm(false), [project?.id]);
  if (!project) return null;
  const p = project;
  return (
    <Sheet open onClose={onClose} title={p.title}>
      <div className="space-y-2">
        <ButtonLink href={`/studio/projects/${p.id}`} variant="glass" className="w-full justify-start"><Images className="h-4 w-4" /> Open album builder</ButtonLink>
        {p.status === "published" ? (
          <ButtonLink href={`/v/${p.id}`} target="_blank" variant="glass" className="w-full justify-start"><Eye className="h-4 w-4" /> Preview as guest</ButtonLink>
        ) : null}
        <Button variant="glass" className="w-full justify-start" disabled={pending || !p.client_whatsapp} onClick={() => remind(p.id)}>
          <MessageCircle className="h-4 w-4" /> Send WhatsApp reminder
        </Button>
        <p className="pt-3 text-xs font-bold text-white/45" suppressHydrationWarning><RefreshCw className="mr-1 inline h-3 w-3" /> Renew / extend · now {countdownLabel(p.expires_at)}</p>
        <div className="grid grid-cols-2 gap-2">
          {ALBUM_PRESETS.map((pr) => (
            <Button key={pr.id} variant="glass" size="sm" disabled={pending} onClick={() => renew(p.id, pr.id, onClose)}>{pr.label}</Button>
          ))}
          {p.expires_at ? (
            <Button variant="glass" size="sm" disabled={pending} onClick={() => renew(p.id, "never", onClose)}>{NO_EXPIRY_LABEL}</Button>
          ) : null}
        </div>
        {isOwner ? (
          <div className="pt-3">
            {!confirm ? (
              <Button variant="danger" className="w-full" onClick={() => setConfirm(true)}>
                <Trash2 className="h-4 w-4" /> Delete &amp; reclaim {formatBytes(p.total_size_bytes)}
              </Button>
            ) : (
              <div className="space-y-2 rounded-2xl border border-bad/30 bg-bad/10 p-3">
                <p className="text-sm">Delete <b>{p.title}</b> and all its photos and videos? The printed QR will stop working. This can&apos;t be undone.</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="glass" size="sm" onClick={() => setConfirm(false)}>Cancel</Button>
                  <Button
                    variant="danger"
                    size="sm"
                    loading={deleting}
                    onClick={() =>
                      startDelete(async () => {
                        const r = await deleteProject(p.id);
                        if (!r.ok) return toast(r.error, "error");
                        toast(`Deleted. ${formatBytes(p.total_size_bytes)} reclaimed.`);
                        onClose();
                        router.refresh();
                      })
                    }
                  >
                    Yes, delete
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}
        {isOwner ? (
          <ButtonLink href="/studio/wallet" variant="ghost" className="w-full"><Wallet className="h-4 w-4" /> Need more storage?</ButtonLink>
        ) : null}
      </div>
    </Sheet>
  );
}
