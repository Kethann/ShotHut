"use client";
import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { downloadPhotosDirect } from "@/frontend/browser/save-to-phone";

/** "Download all": every photo as its own image file, no ZIP. */
export function DownloadAllButton({ eventId, photoIds }: { eventId: string; photoIds: string[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div>
    <button
      disabled={busy || !photoIds.length}
      onClick={async () => {
        setBusy(true);
        setError("");
        try {
          await downloadPhotosDirect(eventId, photoIds);
        } catch {
          setError("Couldn't start the downloads. Please try again.");
        } finally {
          setBusy(false);
        }
      }}
      className="bg-brand-gradient text-on-brand flex h-12 items-center gap-2 rounded-2xl px-5 font-semibold disabled:opacity-60"
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />} Download all ({photoIds.length})
    </button>
    {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
    </div>
  );
}
