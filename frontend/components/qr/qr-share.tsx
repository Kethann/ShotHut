"use client";
import { useEffect, useState } from "react";
import { Copy, Download, FileImage, FileText, MessageCircle } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import { downloadBlob, qrPdf, qrPng, qrSvg } from "@/frontend/browser/qr";
import { copyText } from "@/frontend/browser/clipboard";
import { normaliseWhatsapp } from "@/shared/utils";

/** Print-ready QR (PNG / SVG / PDF) + copy link + 1-click WhatsApp share. */
export function QrShareSheet({
  open,
  onClose,
  url,
  title,
  filename,
  whatsappTo,
  whatsappText,
}: {
  open: boolean;
  onClose: () => void;
  url: string;
  title: string;
  filename: string;
  whatsappTo?: string | null;
  whatsappText: string;
}) {
  const toast = useToast();
  const [png, setPng] = useState<string | null>(null);
  useEffect(() => {
    if (open) void qrPng(url, 1024).then(setPng);
  }, [open, url]);

  const wa = `https://wa.me/${whatsappTo ? normaliseWhatsapp(whatsappTo) : ""}?text=${encodeURIComponent(`${whatsappText}\n${url}`)}`;

  return (
    <Sheet open={open} onClose={onClose} title="Your print-ready QR code">
      <div className="space-y-4">
        <div className="mx-auto w-56 rounded-3xl bg-white p-3">{png ? <img src={png} alt={`QR code for ${title}`} className="w-full" /> : <div className="aspect-square" />}</div>
        <p className="break-all rounded-2xl bg-white/6 px-4 py-3 text-center text-xs text-white/70">{url}</p>
        <div className="grid grid-cols-3 gap-2">
          <Button variant="glass" size="sm" onClick={async () => downloadBlob(await qrPng(url, 2048), `${filename}-qr.png`)}>
            <FileImage className="h-4 w-4" /> PNG
          </Button>
          <Button variant="glass" size="sm" onClick={async () => downloadBlob(new Blob([await qrSvg(url)], { type: "image/svg+xml" }), `${filename}-qr.svg`)}>
            <Download className="h-4 w-4" /> SVG
          </Button>
          <Button variant="glass" size="sm" onClick={async () => downloadBlob(await qrPdf(url, title, "Scan with your phone camera"), `${filename}-qr.pdf`)}>
            <FileText className="h-4 w-4" /> PDF
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="glass"
            onClick={async () => {
              if (await copyText(url)) toast("Link copied");
              else toast("Couldn't copy. Use WhatsApp or the QR instead.", "error");
            }}
          >
            <Copy className="h-4 w-4" /> Copy link
          </Button>
          <a href={wa} target="_blank" rel="noopener" className="bg-brand-gradient text-on-brand flex h-12 items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold">
            <MessageCircle className="h-4 w-4" /> WhatsApp
          </a>
        </div>
      </div>
    </Sheet>
  );
}
