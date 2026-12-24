"use client";
import { useEffect, useState } from "react";
import { Copy, Download, MessageCircle } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import { downloadBlob, qrPng } from "@/frontend/browser/qr";
import { copyText } from "@/frontend/browser/clipboard";

/** A scannable QR for a gallery, a single photo or a selection — with save / copy / WhatsApp. */
export function QrSheet({
  open,
  onClose,
  title,
  hint,
  url,
  filename,
  shareText,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  hint?: string;
  url: string | null;
  filename: string;
  shareText: string;
}) {
  const toast = useToast();
  const [png, setPng] = useState<string | null>(null);
  useEffect(() => {
    setPng(null);
    if (open && url) void qrPng(url, 768).then(setPng);
  }, [open, url]);

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        {hint ? <p className="text-center text-sm text-white/60">{hint}</p> : null}
        <div className="mx-auto w-60 rounded-3xl bg-white p-3">
          {png ? <img src={png} alt="QR code" className="w-full" /> : <div className="aspect-square animate-pulse rounded-2xl bg-black/10" />}
        </div>
        {url ? <p className="break-all rounded-2xl bg-white/6 px-4 py-2.5 text-center text-xs text-white/65">{url}</p> : null}
        <div className="grid grid-cols-3 gap-2">
          <Button variant="glass" size="sm" disabled={!url} onClick={async () => url && downloadBlob(await qrPng(url, 1600), `${filename}-qr.png`)}>
            <Download className="h-4 w-4" /> QR
          </Button>
          <Button
            variant="glass"
            size="sm"
            disabled={!url}
            onClick={async () => {
              if (!url) return;
              if (await copyText(url)) toast("Link copied");
              else toast("Couldn't copy. Use WhatsApp or the QR instead.", "error");
            }}
          >
            <Copy className="h-4 w-4" /> Link
          </Button>
          <a
            href={url ? `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${url}`)}` : undefined}
            target="_blank"
            rel="noopener"
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#25D366] text-sm font-semibold text-white"
          >
            <MessageCircle className="h-4 w-4" /> Share
          </a>
        </div>
      </div>
    </Sheet>
  );
}
