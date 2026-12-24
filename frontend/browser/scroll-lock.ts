/** Locks page scroll while any overlay is open (sheets, lightbox). Counted, so nested overlays work; iOS-safe via <html>. Returns the unlock function. */
let locks = 0;
export function lockScroll(): () => void {
  if (typeof document === "undefined") return () => undefined;
  if (locks++ === 0) document.documentElement.classList.add("sheet-open");
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--locks === 0) document.documentElement.classList.remove("sheet-open");
  };
}
