"use client";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";
import { Button } from "@/frontend/components/ui/button";
import { reportTelemetry } from "@/frontend/browser/telemetry";

/**
 * A response cut off on the way (the server stopped mid-render, or the network dropped) is not a real fault: the
 * same page loads fine a moment later. Those are retried quietly a few times before the error screen shows.
 */
const TRANSIENT = /connection closed|failed to fetch|load failed|networkerror|network error|server components render|fetch failed|aborted/i;
const RETRY_KEY = "shothut:error-retries";
const MAX_RETRIES = 3;

function retriesSoFar(): { n: number; at: number } {
  try {
    const v = JSON.parse(sessionStorage.getItem(RETRY_KEY) ?? "null") as { n: number; at: number } | null;
    // Retries a minute or more apart are separate hiccups, each with its own few tries.
    return v && Date.now() - v.at < 60_000 ? v : { n: 0, at: 0 };
  } catch {
    return { n: 0, at: 0 };
  }
}

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  // Same first render on server and browser; the effect below settles it.
  const [retrying, setRetrying] = useState(() => TRANSIENT.test(error.message));

  useEffect(() => {
    const transient = TRANSIENT.test(error.message);
    const tries = retriesSoFar();
    if (!transient || tries.n >= MAX_RETRIES) {
      setRetrying(false);
      reportTelemetry("page_error", `${error.message} ${error.digest ?? ""}`);
      return;
    }
    setRetrying(true);
    reportTelemetry("page_error_retried", `${error.message} ${error.digest ?? ""}`);
    try {
      sessionStorage.setItem(RETRY_KEY, JSON.stringify({ n: tries.n + 1, at: Date.now() }));
    } catch {
      /* private mode: still retry once */
    }
    const t = setTimeout(() => {
      startTransition(() => {
        router.refresh();
        reset();
      });
    }, 1200 * (tries.n + 1));
    return () => clearTimeout(t);
  }, [error, reset, router]);

  if (retrying) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center" role="status">
        <span aria-hidden className="h-6 w-6 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
        <p className="text-sm text-white/60">Reconnecting…</p>
      </div>
    );
  }
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-bold">Something went wrong</h1>
      <p className="max-w-xs text-sm text-white/60">Please try again. If it keeps happening, reload the page.</p>
      <Button
        onClick={() => {
          try {
            sessionStorage.removeItem(RETRY_KEY);
          } catch {
            /* ignore */
          }
          startTransition(() => {
            router.refresh();
            reset();
          });
        }}
      >
        Try again
      </Button>
    </div>
  );
}
