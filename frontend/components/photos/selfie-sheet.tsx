"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Camera, ImageIcon, Loader2, ShieldCheck } from "lucide-react";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import type { Person } from "@/backend/events/people";

/** What to do differently, for each reason the server gives. */
const SELFIE_TIPS: Record<string, string> = {
  no_face: "We couldn't see a face. Hold the phone at eye level, facing you, in good light.",
  several_faces: "We can see more than one person. Take the selfie on your own.",
  too_far: "Move the phone a little closer, so your face fills more of the picture.",
  turned: "Look straight at the camera, with your whole face in view.",
  too_dark: "It's a bit dark. Face a light or a window and try again.",
  too_bright: "Too much light on your face. Step out of direct light and try again.",
  blurry: "The selfie came out blurry. Hold still for a second and try again.",
  no_match: "No photos of you yet. New photos are checked as they arrive, so try again a little later.",
};

/** Guests take a selfie; we show the photos they're in. The selfie is matched in memory and never stored. */
export function SelfieSheet({ eventId, open, onClose, onFound }: { eventId: string; open: boolean; onClose: () => void; onFound: (p: Person) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  // DPDP Act: the guest agrees before their face is checked. Remembered for this visit only.
  const consentKey = `arl.selfie-consent.${eventId}`;
  const [consent, setConsent] = useState(false);
  useEffect(() => {
    try {
      setConsent(sessionStorage.getItem(consentKey) === "1");
    } catch {
      setConsent(false);
    }
  }, [consentKey]);
  const agree = (v: boolean) => {
    setConsent(v);
    try {
      if (v) sessionStorage.setItem(consentKey, "1");
      else sessionStorage.removeItem(consentKey);
    } catch {
      /* storage blocked */
    }
  };
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [miss, setMiss] = useState<string | null>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => {
    setPreview(null);
    setMiss(null);
    setBusy(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [open, eventId]);

  async function send(file: File) {
    if (!open || !consent || request.current) return;
    if (file.size > 12 * 1024 * 1024) return toast("That photo is too large. Choose one under 12 MB.", "error");
    const controller = new AbortController();
    request.current = controller;
    setMiss(null);
    setPreview(URL.createObjectURL(file));
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("selfie", file);
      const res = await fetch(`/api/events/${eventId}/selfie`, { method: "POST", body: fd, signal: controller.signal });
      const body = (await res.json()) as { person?: Person | null; reason?: string; error?: string };
      if (controller.signal.aborted) return;
      if (!res.ok) return toast(body.error ?? "Couldn't search right now.", "error");
      if (body.person) {
        onFound(body.person);
        onClose();
        return;
      }
      setMiss(SELFIE_TIPS[body.reason ?? ""] ?? SELFIE_TIPS.no_match!);
    } catch {
      if (!controller.signal.aborted) toast("No connection. Try again.", "error");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => {
        request.current?.abort();
        setPreview(null);
        setMiss(null);
        onClose();
      }}
      title="Find photos of me"
    >
      <div className="space-y-4 text-center">
        <div className="mx-auto grid h-40 w-40 place-items-center overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-white/10">
          {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : <Camera className="h-10 w-10 text-white/50" />}
        </div>
        {miss ? <p role="status" className="text-sm text-warn-soft">{miss}</p> : <p className="text-sm text-white/60">{consent ? "Take a clear selfie on your own. We’ll find matching photos." : "First, agree below. Then take a selfie or choose a photo."}</p>}
        {[input, pick].map((ref, i) => (
          <input
            key={i}
            ref={ref}
            type="file"
            accept="image/*"
            capture={i === 0 ? "user" : undefined}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f && consent) void send(f);
            }}
          />
        ))}
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-white/[0.05] p-3 text-left text-sm text-white/75">
          <input type="checkbox" checked={consent} onChange={(e) => agree(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand)]" />
          <span>
            I&apos;m 18 or older (or my parent agrees), and I agree to my selfie being used once to find my photos at this event. It&apos;s
            compared and deleted straight away, never saved or shared.{" "}
            <a href="/privacy#faces" target="_blank" rel="noopener" className="underline underline-offset-2" onClick={(e) => e.stopPropagation()}>
              How this works
            </a>
          </span>
        </label>
        <button
          disabled={busy || !consent}
          onClick={() => input.current?.click()}
          className="bg-brand-gradient text-on-brand flex h-14 w-full items-center justify-center gap-2 rounded-2xl font-semibold disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />} {busy ? "Looking for you…" : preview ? "Try another selfie" : "Take a selfie"}
        </button>
        <button
          disabled={busy || !consent}
          onClick={() => pick.current?.click()}
          className="glass flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-50"
        >
          <ImageIcon className="h-4 w-4" /> Choose a photo instead
        </button>
        <p className="flex items-center justify-center gap-1.5 text-xs text-white/45">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>
            Used once to find your photos, never saved.{" "}
            <Link href="/privacy#faces" target="_blank" className="underline underline-offset-2 hover:text-white/80">
              Privacy
            </Link>
          </span>
        </p>
      </div>
    </Sheet>
  );
}
