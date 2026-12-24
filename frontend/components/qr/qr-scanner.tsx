"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, CameraOff, Flashlight, FlashlightOff } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { detectInAppBrowser, InAppBrowserNotice } from "@/frontend/components/viewer/in-app-browser";
import { ourQrPath } from "@/shared/qr-links";

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
  }
}


export function QrScanner() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "scanning" | "denied" | "unsupported">("starting");
  const [torch, setTorch] = useState<boolean | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [inApp, setInApp] = useState(false);
  const track = useRef<MediaStreamTrack | null>(null);

  const toggleTorch = useCallback(async () => {
    const t = track.current;
    if (!t || torch === null) return;
    try {
      await t.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  }, [torch]);

  useEffect(() => {
    if (detectInAppBrowser().blocked) setInApp(true);
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    let stopped = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch {
        setState("denied");
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      track.current = stream.getVideoTracks()[0] ?? null;
      const caps = (track.current?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
      setTorch(caps.torch ? false : null);
      setState("scanning");

      const native = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ["qr_code"] }) : null;
      const jsQR = native ? null : (await import("jsqr")).default;
      let last = 0;

      const tick = async (now: number) => {
        if (stopped) return;
        raf = requestAnimationFrame(tick);
        if (now - last < 180 || v.readyState < 2) return; // ~5 scans/sec keeps phones cool
        last = now;
        let value: string | null = null;
        if (native) {
          const codes = await native.detect(v).catch(() => []);
          value = codes[0]?.rawValue ?? null;
        } else if (jsQR && ctx) {
          const scale = Math.min(1, 640 / v.videoWidth);
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          value = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
        }
        if (!value) return;
        const path = ourQrPath(value);
        if (path) {
          stopped = true;
          navigator.vibrate?.(30);
          router.push(path);
        } else {
          setHint("That isn't a ShotHut code. Scan the QR from your album, the event, or your photographer.");
        }
      };
      raf = requestAnimationFrame(tick);
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [router]);

  return (
    <div className="fixed inset-0 bg-black">
      <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-cover" />

      {/* Focus frame */}
      {state === "scanning" ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="relative h-64 w-64 rounded-[32px] shadow-[0_0_0_100vmax_rgba(0,0,0,0.55)]">
            <div className="absolute inset-0 rounded-[32px] border-2 border-white/80" />
            <div className="animate-scan-line bg-brand-gradient absolute inset-x-6 h-0.5 rounded-full" />
          </div>
        </div>
      ) : null}

      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 safe-top">
        <Link href="/" aria-label="Back" className="glass grid h-11 w-11 place-items-center rounded-full">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        {torch !== null ? (
          <button onClick={toggleTorch} aria-label={torch ? "Turn off flashlight" : "Turn on flashlight"} className="glass grid h-11 w-11 place-items-center rounded-full">
            {torch ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
          </button>
        ) : null}
      </div>

      <div className="absolute inset-x-0 bottom-0 p-6 text-center safe-bottom">
        {state === "starting" ? <p className="text-white/80">Starting camera…</p> : null}
        {state === "scanning" ? (
          <p className="glass mx-auto max-w-xs rounded-2xl px-4 py-3 text-sm font-medium">{hint ?? "Point at the QR from your album or the event"}</p>
        ) : null}
        {state === "denied" || state === "unsupported" ? (
          <div className="glass-strong mx-auto max-w-sm space-y-3 rounded-3xl p-5">
            <CameraOff className="mx-auto h-8 w-8 text-white/70" />
            <p className="font-semibold">{state === "denied" ? "Camera access is off" : "Camera not available here"}</p>
            <p className="text-sm text-white/60">
              {state === "denied" ? "Allow camera access in your browser settings, then try again." : "Open this page in Chrome or Safari."}
            </p>
            <Button className="w-full" onClick={() => window.location.reload()}>Try again</Button>
          </div>
        ) : null}
      </div>
      {inApp ? <InAppBrowserNotice onClose={() => setInApp(false)} /> : null}
    </div>
  );
}
