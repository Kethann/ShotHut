"use client";
import Link, { useLinkStatus } from "next/link";
import { useState } from "react";
import { Camera, Eye, Images, Loader2, Plus, Radio, Search, X } from "lucide-react";
import { CreateEventSheet } from "@/frontend/components/events/create-event-sheet";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { StatusRibbon } from "@/frontend/components/events/event-status";
import { Button } from "@/frontend/components/ui/button";
import { Card, EmptyState } from "@/frontend/components/ui/card";
import { formatBytes } from "@/shared/billing";
import { countdownLabel, expiryBucket } from "@/shared/expiry";
import type { LiveEventStatus } from "@/shared/types";
import { formatDate } from "@/shared/utils";

export interface EventCard {
  id: string;
  title: string;
  event_slug: string;
  couple_names: string | null;
  event_date: string | null;
  venue_name: string | null;
  status: LiveEventStatus;
  expires_at: string | null;
  total_photos: number;
  total_size_bytes: number;
  total_guest_views: number;
  created_at: string;
  cover_url: string | null;
  cameras_online: number;
}

export function liveState(e: { status: LiveEventStatus; expires_at: string | null }): { label: string; tone: "good" | "warn" | "bad" } {
  if (expiryBucket(e.expires_at) === "expired" || e.status === "expired") return { label: "Ended", tone: "bad" };
  if (e.status === "paused") return { label: "Paused", tone: "warn" };
  return { label: "Live", tone: "good" };
}

function OpeningEvent() {
  const { pending } = useLinkStatus();
  return pending ? <span role="status" className="absolute inset-0 z-10 grid place-items-center bg-black/45 text-sm font-semibold"><span className="flex items-center gap-2 rounded-xl bg-black/70 px-3 py-2"><Loader2 className="h-4 w-4 animate-spin" /> Opening event…</span></span> : null;
}

export function EventsList({ events, blockReason, selfieReady = true }: { events: EventCard[]; blockReason: string | null; selfieReady?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const newButton = (
    <Button onClick={() => setOpen(true)} disabled={!!blockReason}>
      <Plus className="h-5 w-5" /> New live event
    </Button>
  );
  const liveNow = events.filter((e) => liveState(e).label === "Live").length;
  const qNorm = query.trim().toLowerCase();
  const shown = qNorm
    ? events.filter((e) => [e.title, e.couple_names, e.venue_name].some((v) => v?.toLowerCase().includes(qNorm)))
    : events;
  return (
    <>
      <PageHeader
        title="Live events"
        subtitle={events.length ? `${events.length} event${events.length === 1 ? "" : "s"}, ${liveNow} live now` : undefined}
        action={events.length ? newButton : undefined}
      />
      {blockReason ? <Card className="mb-4 border-warn/30 bg-warn/10 text-sm">{blockReason}</Card> : null}
      {events.length === 0 ? (
        <EmptyState
          icon={<Radio className="h-7 w-7" />}
          title="Share photos while the party is on"
          text="Pair a camera and guests see every shot by scanning one QR."
          action={newButton}
        />
      ) : (
        <>
          {events.length >= 4 ? (
            <div className="mb-4 flex items-center justify-between gap-3">
              <label className="relative w-full max-w-xs">
                <span className="sr-only">Search events</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search events, couples or venues"
                  className="h-11 w-full rounded-full bg-white/[0.06] pl-10 pr-9 text-sm text-white placeholder:text-white/45 ring-1 ring-inset ring-white/10 focus:bg-white/[0.1] focus:outline-none"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear event search"
                    className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-white/55 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                ) : null}
              </label>
            </div>
          ) : null}
          {shown.length === 0 ? (
            <EmptyState
              icon={<Radio className="h-7 w-7" />}
              title="No matching events"
              text="Try another name, couple or venue."
              action={<Button variant="glass" size="sm" onClick={() => setQuery("")}>Clear search</Button>}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 min-[1900px]:grid-cols-4">
              {shown.map((e) => {
              const s = liveState(e);
              return (
                <Link key={e.id} href={`/studio/events/${e.id}`} className="group">
                  <Card className="h-full overflow-hidden p-0 transition group-hover:bg-white/10">
                    <div className="relative aspect-[16/9] bg-white/5">
                      <OpeningEvent />
                      {e.cover_url ? (
                        <img src={e.cover_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                      ) : (
                        <div className="absolute inset-0 grid place-items-center text-white/30">
                          <Camera className="h-10 w-10" />
                        </div>
                      )}
                      <StatusRibbon label={s.label} tone={s.tone} />
                      {e.cameras_online ? (
                        <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur">
                          <Camera className="h-3 w-3" /> {e.cameras_online} {e.cameras_online === 1 ? "camera" : "cameras"} on
                        </span>
                      ) : null}
                    </div>
                    <div className="p-4">
                      <p className="truncate font-bold">{e.title}</p>
                      <p className="truncate text-xs text-white/50">
                        {[e.couple_names, e.event_date ? formatDate(e.event_date) : null, e.venue_name].filter(Boolean).join(" · ") || "—"}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/60">
                        <span className="flex items-center gap-1">
                          <Images className="h-3.5 w-3.5" /> {e.total_photos} photos · {formatBytes(e.total_size_bytes)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Eye className="h-3.5 w-3.5" /> {e.total_guest_views}
                        </span>
                        <span suppressHydrationWarning>{countdownLabel(e.expires_at)}</span>
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
            </div>
          )}
        </>
      )}
      <CreateEventSheet open={open} onClose={() => setOpen(false)} selfieReady={selfieReady} />
    </>
  );
}
