"use client";
import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

async function isNativeApp(): Promise<boolean> {
  try {
    const { Capacitor } = await import("@capacitor/core");
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Registers /sw.js (static files + AI models cache). Skipped inside the Capacitor apps and in development. */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    void isNativeApp().then((native) => {
      if (!native) void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    });
  }, []);
  return null;
}

const DISMISS_KEY = "arl.install.dismissed";
const DISMISS_DAYS = 14;

/**
 * "Install the studio app" banner for phones. Chrome/Android: the browser's own install prompt.
 * iPhone Safari (no prompt): a short "Share → Add to Home Screen" hint. Hidden once installed,
 * inside the native app, and for two weeks after "Not now".
 */
export function InstallBanner({ studioName, delayMs = 15_000 }: { studioName: string; delayMs?: number }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    const mobile = window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820;
    let dismissedAt = 0;
    try {
      dismissedAt = Number(localStorage.getItem(DISMISS_KEY)) || 0;
    } catch {
      /* storage blocked */
    }
    if (standalone || !mobile || Date.now() - dismissedAt < DISMISS_DAYS * 864e5) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const onPrompt = (e: Event) => {
      e.preventDefault(); // show our banner instead of the browser's mini-infobar
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => setShow(false);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    void isNativeApp().then((native) => {
      if (native || !alive) return;
      const ua = navigator.userAgent;
      const iosSafari = /iPhone|iPad|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|Instagram|FBAN|FBAV/.test(ua);
      setIos(iosSafari);
      timer = setTimeout(() => setShow(true), delayMs);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [delayMs]);

  const dismiss = () => {
    setShow(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* storage blocked */
    }
  };

  if (!show || (!prompt && !ios)) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-3 safe-bottom" role="dialog" aria-label={`Install the ${studioName} app`}>
      <div className="glass-strong animate-pop pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-3xl p-3">
        <div className="bg-brand-gradient text-on-brand grid h-11 w-11 shrink-0 place-items-center rounded-2xl">
          <Download className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">Get the {studioName} app</p>
          <p className="text-xs text-white/60">
            {prompt ? (
              "Opens instantly from your home screen."
            ) : (
              <>
                Tap <Share className="inline h-3.5 w-3.5 align-[-2px]" aria-label="Share" /> then “Add to Home Screen”.
              </>
            )}
          </p>
        </div>
        {prompt ? (
          <button
            onClick={async () => {
              await prompt.prompt();
              const { outcome } = await prompt.userChoice;
              setPrompt(null);
              if (outcome === "accepted") setShow(false);
              else dismiss();
            }}
            className="bg-brand-gradient text-on-brand h-10 shrink-0 rounded-2xl px-4 text-sm font-semibold"
          >
            Install
          </button>
        ) : null}
        <button onClick={dismiss} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10" aria-label="Not now">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
