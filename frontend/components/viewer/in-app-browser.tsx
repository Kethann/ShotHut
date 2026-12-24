"use client";
import { useState } from "react";
import { Compass, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { copyText } from "@/frontend/browser/clipboard";

/** WhatsApp / Instagram / Facebook in-app browsers often block the camera. */
export function detectInAppBrowser(): { blocked: boolean; android: boolean; name: string | null } {
  if (typeof navigator === "undefined") return { blocked: false, android: false, name: null };
  const ua = navigator.userAgent;
  const android = /Android/i.test(ua);
  const name = /WhatsApp/i.test(ua)
    ? "WhatsApp"
    : /Instagram/i.test(ua)
      ? "Instagram"
      : /FBAN|FBAV|FB_IAB/i.test(ua)
        ? "Facebook"
        : /Snapchat/i.test(ua)
          ? "Snapchat"
          : /\bLine\//i.test(ua)
            ? "LINE"
            : null;
  const noCamera = !navigator.mediaDevices?.getUserMedia;
  return { blocked: !!name || noCamera, android, name };
}

export function InAppBrowserNotice({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const { android, name } = detectInAppBrowser();
  const url = typeof window !== "undefined" ? window.location.href : "";
  const chromeIntent = url ? `intent://${url.replace(/^https?:\/\//, "")}#Intent;scheme=https;package=com.android.chrome;end` : "";

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center">
      <div className="glass-strong animate-pop w-full max-w-sm space-y-4 rounded-[28px] p-6 text-center safe-bottom">
        <Compass className="mx-auto h-10 w-10 text-[var(--brand)]" />
        <h2 className="text-xl font-bold">Open in {android ? "Chrome" : "Safari"}</h2>
        <p className="text-sm text-white/65">
          {name ? `${name}'s browser` : "This browser"} can&apos;t use the camera for AR. Open this page in {android ? "Chrome" : "Safari"} to scan your album.
        </p>
        {android ? (
          <a href={chromeIntent} className="bg-brand-gradient text-on-brand flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold">
            <ExternalLink className="h-4 w-4" /> Open in Chrome
          </a>
        ) : (
          <p className="rounded-2xl bg-white/8 px-4 py-3 text-sm">
            Tap <b>•••</b> or the share icon, then <b>Open in Safari</b>.
          </p>
        )}
        <Button
          variant="glass"
          className="w-full"
          onClick={async () => {
            setCopied(await copyText(url) ? "yes" : "no");
          }}
        >
          <Copy className="h-4 w-4" /> {copied === "yes" ? "Link copied" : "Copy link"}
        </Button>
        {copied === "no" ? (
          // Copy was blocked: show the link so it can be long-pressed and copied by hand.
          <p className="select-all break-all rounded-2xl bg-white/8 px-4 py-3 text-left font-mono text-xs text-white/80">{url}</p>
        ) : null}
        <button onClick={onClose} className="hit relative text-sm text-white/50 underline-offset-4 hover:underline">Continue anyway</button>
      </div>
    </div>
  );
}
