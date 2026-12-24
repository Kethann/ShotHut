"use client";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { ArrowRight, CheckCircle2, ChevronDown, ChevronRight, Images, Loader2, RefreshCw } from "lucide-react";
import { reanalysePhotos } from "@/app/studio/insights-actions";
import { useToast } from "@/frontend/components/ui/toast";
import {
  INSIGHT_CATEGORIES, type InsightCategoryInfo, type InsightSummary,
} from "@/shared/insight-categories";
import { cn } from "@/shared/utils";
import { InsightSheet } from "./insight-sheet";

/** A working photo overview: real previews, immediate counts, and one click to review a group. */
export function PhotoSortHero({ initial }: { initial: InsightSummary }) {
  const [data, setData] = useState(initial);
  const [eventId, setEventId] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState<InsightCategoryInfo | null>(null);
  const [rechecking, startRecheck] = useTransition();
  const toast = useToast();

  // Cancel the old event request before showing another event's results. Poll only while checking.
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch(`/api/studio/insights${eventId ? `?event=${encodeURIComponent(eventId)}` : ""}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load photo groups");
        const next = await response.json() as InsightSummary;
        if (!active) return;
        setData(next);
        setError(false);
        if (next.pending) timer = setTimeout(poll, 8000);
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    const poll = () => {
      if (document.hidden) timer = setTimeout(poll, 8000);
      else void refresh();
    };
    if (eventId || revision) void refresh();
    else {
      setData(initial);
      setError(false);
      if (initial.pending) timer = setTimeout(poll, 8000);
    }
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [eventId, revision, initial]);

  const refresh = () => {
    setLoading(true);
    setError(false);
    setRevision((value) => value + 1);
  };
  const moments = INSIGHT_CATEGORIES.filter((category) => !category.cleanup);
  const fixes = INSIGHT_CATEGORIES.filter((category) => category.cleanup);
  const hasIssues = fixes.some((category) => data.counts[category.id] > 0);

  return (
    <section aria-labelledby="ai-sort-title" className="surface mb-6 overflow-hidden rounded-3xl">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0">
          <h2 id="ai-sort-title" className="font-display text-3xl leading-tight">AI Sort</h2>
          <p className="mt-1.5 text-sm text-white/65">Find your best shots and review possible issues.</p>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          {data.events.length > 1 || eventId ? (
            <label className="relative min-w-0 max-w-full">
              <span className="sr-only">Filter photo groups by event</span>
              <select
                value={eventId}
                disabled={rechecking}
                onChange={(event) => {
                  setOpen(null);
                  setEventId(event.target.value);
                  refresh();
                }}
                className="h-11 w-full max-w-[15rem] appearance-none truncate rounded-xl border border-white/15 bg-ink-900 pl-3 pr-9 text-sm text-white disabled:opacity-50"
              >
                <option value="">All events</option>
                {data.events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
              </select>
              <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-white/55" />
            </label>
          ) : null}
          {data.outdated > 0 && !loading && !error ? (
            <button
              type="button"
              disabled={rechecking}
              onClick={() => startRecheck(async () => {
                try {
                  const result = await reanalysePhotos(eventId || null);
                  if (!result.ok) return toast(result.error, "error");
                  toast(`Queued ${result.data.queued.toLocaleString("en-IN")} photos for another check`);
                  refresh();
                } catch {
                  toast("Could not start the check. Please try again.", "error");
                }
              })}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm font-medium transition-colors hover:bg-white/[0.06] disabled:opacity-50"
            >
              {rechecking ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <RefreshCw aria-hidden className="h-4 w-4" />}
              Recheck older photos
            </button>
          ) : null}
        </div>
      </div>

      <div aria-busy={loading} className="border-t border-white/10 p-5 sm:p-6">
        {loading ? (
          <div role="status" className="flex min-h-40 items-center justify-center gap-3 text-sm text-white/65">
            <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> Loading photo groups…
          </div>
        ) : error ? (
          <div role="alert" className="flex min-h-40 flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-white/75">Photo groups could not be refreshed.</p>
            <button type="button" onClick={refresh} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold hover:bg-white/[0.06]">
              <RefreshCw aria-hidden className="h-4 w-4" /> Try again
            </button>
          </div>
        ) : !data.analysed ? (
          <div className="flex flex-col items-center py-6 text-center sm:py-8">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.05] text-[var(--gold)]">
              {data.pending ? <Loader2 aria-hidden className="h-6 w-6 animate-spin" /> : <Images aria-hidden className="h-6 w-6" />}
            </div>
            <h3 className="text-lg font-semibold">{data.pending ? "Your photos are being checked" : "Your photo review starts here"}</h3>
            <p role={data.pending ? "status" : undefined} className="mt-2 max-w-sm text-sm leading-relaxed text-white/60">
              {data.pending
                ? `${data.pending.toLocaleString("en-IN")} photo${data.pending === 1 ? " is" : "s are"} waiting for results. Your groups will appear automatically.`
                : "Upload photos to a live event to see them sorted here."}
            </p>
            {!data.pending ? (
              <Link href={eventId ? `/studio/events/${eventId}` : "/studio/events"} className="text-on-brand mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold hover:bg-brand-2">
                {eventId ? "Open event" : "Go to events"} <ArrowRight aria-hidden className="h-4 w-4" />
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/60">
              <p>{data.analysed.toLocaleString("en-IN")} photos checked</p>
              {data.pending > 0 ? <p role="status" className="flex items-center gap-2"><Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> Checking {data.pending.toLocaleString("en-IN")} more</p> : null}
            </div>
            <TileGroup title="Moments" items={moments} data={data} onOpen={setOpen} />
            {hasIssues ? (
              <TileGroup title="Needs a look" items={fixes} data={data} onOpen={setOpen} attention />
            ) : (
              <p className="flex items-center gap-2.5 rounded-xl bg-white/[0.035] px-4 py-3 text-sm text-white/70">
                <CheckCircle2 aria-hidden className="h-4 w-4 shrink-0 text-[var(--gold)]" /> No issues flagged in the checked photos.
              </p>
            )}
          </div>
        )}
      </div>
      <InsightSheet category={open} eventId={eventId || null} onClose={() => setOpen(null)} onChanged={refresh} />
    </section>
  );
}

function TileGroup({ title, items, data, onOpen, attention }: {
  title: string;
  items: InsightCategoryInfo[];
  data: InsightSummary;
  onOpen: (category: InsightCategoryInfo) => void;
  attention?: boolean;
}) {
  // Empty groups are left out, so the card only shows what there is to open.
  const shown = items.filter((category) => data.counts[category.id] > 0);
  if (!shown.length) return null;
  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold text-white/80">{title}</h3>
      <div className={cn("grid grid-cols-2 gap-2.5 sm:gap-3", attention ? "lg:grid-cols-4" : "sm:grid-cols-3 lg:grid-cols-5")}>
        {shown.map((category) => {
          const count = data.counts[category.id];
          const src = count > 0 ? data.samples[category.id][0] : undefined;
          return (
            <button
              key={category.id}
              type="button"
              disabled={!count}
              onClick={() => onOpen(category)}
              aria-label={`${category.label}: ${count.toLocaleString("en-IN")} photos${count ? ". Open review" : ""}`}
              className={cn(
                "group flex min-w-0 flex-col rounded-2xl border p-3 text-left transition-colors sm:p-4",
                count ? "border-white/15 bg-white/[0.035] hover:border-[var(--gold)] hover:bg-white/[0.07]" : "border-white/[0.06] bg-white/[0.015] text-white/40",
                attention && count > 0 && "border-[color-mix(in_srgb,var(--gold)_35%,transparent)]",
              )}
            >
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <PhotoPreview key={src ?? "empty"} src={src} />
                <span className={cn("break-all text-right text-2xl font-semibold tabular-nums tracking-tight", count > 0 && "text-[var(--gold)]")}>{count.toLocaleString("en-IN")}</span>
              </div>
              <span className="mt-3 flex w-full items-center justify-between gap-1 text-[13px] font-semibold leading-snug">
                {category.label}
                {count > 0 ? <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-white/40 group-hover:text-[var(--gold)]" /> : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PhotoPreview({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.04] text-white/35 sm:h-14 sm:w-14">
      {src && !failed
        ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <Images className="h-5 w-5" />}
    </span>
  );
}
