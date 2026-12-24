import "server-only";
import { one } from "@/backend/database/query";

/**
 * Wakes open guest galleries the moment a photo lands, without each guest polling the database.
 *
 *   - Same server: ingest calls notifyEventPhotos() and every gallery waiting on that event wakes at once.
 *   - Other servers (several web replicas): one shared, cheap check per event per server, every
 *     CHECK_MS, instead of one query per guest. 300 guests on an event cost one tiny query a second
 *     and a half, not 120 a second.
 */
const CHECK_MS = 1500;

type Listener = () => void;

interface Feed {
  listeners: Set<Listener>;
  /** event's photo counter + last photo time: changes on every add or delete */
  stamp: string | null;
  timer: ReturnType<typeof setInterval> | null;
  checking: boolean;
}

const g = globalThis as { __arlLiveFeeds?: Map<string, Feed> };
const feeds = (g.__arlLiveFeeds ??= new Map());

function fire(feed: Feed) {
  for (const l of [...feed.listeners]) {
    try {
      l();
    } catch {
      /* one bad listener never stops the others */
    }
  }
}

async function check(eventId: string, feed: Feed) {
  if (feed.checking) return;
  feed.checking = true;
  try {
    const r = await one<{ s: string }>(
      "select total_photos::text || ':' || coalesce((select max(captured_at)::text from public.event_photos where event_id = $1), '') as s from public.live_events where id = $1",
      [eventId],
    );
    const stamp = r?.s ?? null;
    if (feed.stamp !== null && stamp !== feed.stamp) fire(feed);
    feed.stamp = stamp;
  } catch {
    /* database blip: try again next tick */
  } finally {
    feed.checking = false;
  }
}

/** Calls `listener` whenever this event may have new photos. Returns an unsubscribe function. */
export function subscribeEventPhotos(eventId: string, listener: Listener): () => void {
  let feed = feeds.get(eventId);
  if (!feed) {
    feed = { listeners: new Set(), stamp: null, timer: null, checking: false };
    feeds.set(eventId, feed);
  }
  feed.listeners.add(listener);
  if (!feed.timer) {
    const f = feed;
    void check(eventId, f);
    f.timer = setInterval(() => void check(eventId, f), CHECK_MS);
    f.timer.unref?.();
  }
  return () => {
    const f = feeds.get(eventId);
    if (!f) return;
    f.listeners.delete(listener);
    if (!f.listeners.size) {
      if (f.timer) clearInterval(f.timer);
      feeds.delete(eventId);
    }
  };
}

/** Called right after a photo is saved: wakes this server's galleries for the event immediately. */
export function notifyEventPhotos(eventId: string): void {
  const feed = feeds.get(eventId);
  if (!feed) return;
  feed.stamp = null; // the next shared check re-reads it without firing twice
  fire(feed);
}
