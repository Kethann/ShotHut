import { one } from "@/backend/database/query";
import { isUuid, liveCursor, photosAfter } from "@/backend/events/live";
import { subscribeEventPhotos } from "@/backend/events/live-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const PING_MS = 15_000;
const LIFETIME_MS = 240_000; // close before the platform limit; EventSource reconnects with Last-Event-ID

/**
 * Server-Sent Events: pushes new photos to the guest gallery the moment they land.
 * Waits on the event's live feed (backend/events/live-feed.ts) instead of polling per guest.
 * Resumes from `Last-Event-ID` (or ?since=<photoId>) so reconnects never miss or repeat a photo.
 */
export async function GET(req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await ctx.params;
  if (!isUuid(eventId)) return new Response("Not found", { status: 404 });
  const access = () => one<{ allow_full_res_download: boolean; is_public: boolean; guest_selfie_only: boolean }>(
    "select allow_full_res_download, guest_selfie_only, public.live_event_is_public(id) as is_public from public.live_events where id = $1",
    [eventId],
  );
  const ev = await access();
  if (!ev?.is_public || ev.guest_selfie_only) return new Response("Not found", { status: 404 });

  const url = new URL(req.url);
  const sinceId = req.headers.get("last-event-id") || url.searchParams.get("since");
  let cursor = await liveCursor(eventId, isUuid(sinceId) ? sinceId : null);

  const enc = new TextEncoder();
  let closed = false;
  let unsubscribe = () => {};
  let ping: ReturnType<typeof setInterval> | undefined;
  let lifetime: ReturnType<typeof setTimeout> | undefined;
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          close();
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      cleanup = () => {
        unsubscribe();
        clearInterval(ping);
        clearTimeout(lifetime);
        req.signal.removeEventListener("abort", close);
      };
      req.signal.addEventListener("abort", close, { once: true });
      if (req.signal.aborted) {
        close();
        return;
      }
      send("retry: 2000\n\n");

      // One fetch at a time; a wake-up during a fetch runs one more right after it.
      let fetching = false;
      let again = false;
      const pull = async () => {
        if (closed) return;
        if (fetching) {
          again = true;
          return;
        }
        fetching = true;
        try {
          do {
            again = false;
            const current = await access();
            if (!current?.is_public || current.guest_selfie_only) {
              close();
              return;
            }
            const next = await photosAfter(eventId, current.allow_full_res_download, cursor);
            if (next.photos.length) {
              cursor = next.cursor;
              send(`id: ${cursor.id}\nevent: photos\ndata: ${JSON.stringify(next.photos)}\n\n`);
              // Drain a full batch before waiting for another upload notification.
              if (next.photos.length === 100) again = true;
            }
          } while (again && !closed);
        } catch {
          send(": retry\n\n");
        } finally {
          fetching = false;
        }
      };

      unsubscribe = subscribeEventPhotos(eventId, () => void pull());
      void pull(); // anything that arrived while the guest was reconnecting
      ping = setInterval(() => {
        send(": ping\n\n");
        void pull(); // recheck access and recover after a transient query failure
      }, PING_MS);
      lifetime = setTimeout(close, LIFETIME_MS);
    },
    cancel() {
      if (closed) return;
      closed = true;
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
