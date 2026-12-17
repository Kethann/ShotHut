/**
 * Copy text, also where the async Clipboard API is missing or blocked (plain http on a LAN,
 * Instagram / Facebook in-app browsers, older Android webviews). Resolves true only if it really copied.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  // Off screen, and 16px so iOS doesn't zoom in while it is focused.
  ta.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0;font-size:16px";
  const active = document.activeElement as HTMLElement | null;
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  active?.focus({ preventScroll: true });
  return ok;
}
