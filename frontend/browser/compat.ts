/**
 * Small stand-ins for browser features newer than some phones still in use (iOS 15, older Android WebViews).
 * Each uses the built-in version when it exists.
 */

/** AbortSignal.timeout (Safari 16+): a signal that aborts after `ms`. */
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException("The operation timed out.", "TimeoutError")), ms);
  return controller.signal;
}

/** signal.throwIfAborted() (Safari 15.4+). */
export function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}
