import "server-only";

/**
 * Tiny per-server cache for public reads that hundreds of guests ask for at once (people list,
 * photo pages). Keeps an answer for a few seconds and merges identical requests that are in flight,
 * so one wedding with 500 phones open costs a handful of queries instead of hundreds.
 * Only for data that is the same for every guest — never for studio or per-person answers.
 */
interface Entry {
  at: number;
  value: Promise<unknown>;
}

const store = new Map<string, Entry>();
const MAX_ENTRIES = 2000;

export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load();
  store.set(key, { at: now, value });
  // A failed load must not be served to the next caller.
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key);
  });
  if (store.size > MAX_ENTRIES) {
    for (const [k, e] of store) {
      if (now - e.at > 60_000 || store.size > MAX_ENTRIES) store.delete(k);
      if (store.size <= MAX_ENTRIES * 0.8) break;
    }
  }
  return value;
}

/** Drops every cached answer for one event (call after a change the guests must see at once). */
export function forgetCached(prefix: string): void {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}
