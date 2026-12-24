"use client";
import { useCallback, useEffect, useState } from "react";
import type { IndexProgress, Person } from "@/backend/events/people";

/** People of an event; refreshes every 15 s while faces are still being found. */
export function usePeople(eventId: string) {
  const [people, setPeople] = useState<Person[]>([]);
  const [progress, setProgress] = useState<IndexProgress | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/events/${eventId}/people`)
      .then((r) => (r.ok ? (r.json() as Promise<{ people: Person[]; progress: IndexProgress }>) : null))
      .then((b) => {
        if (!alive || !b) return;
        setPeople(b.people);
        setProgress(b.progress);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [eventId, tick]);

  const indexing = !!progress && progress.done < progress.total;
  useEffect(() => {
    if (!indexing) return;
    // 12–20 s, different on every phone, so a full hall of guests doesn't ask at the same moment.
    let t: ReturnType<typeof setTimeout>;
    const schedule = () => (t = setTimeout(() => (refresh(), schedule()), 12_000 + Math.random() * 8_000));
    schedule();
    return () => clearTimeout(t);
  }, [indexing, refresh]);

  return { people, progress, refresh, setPeople };
}
