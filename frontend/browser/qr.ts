"use client";
import QRCode from "qrcode";
import { saveBlobInApp } from "@/frontend/browser/native/files";
import { isMobileApp } from "@/frontend/browser/native/platform";

/** High-DPI print-ready QR exports. 2048px PNG ≈ 7 cm at 750 dpi. */
export async function qrPng(text: string, size = 2048): Promise<string> {
  return QRCode.toDataURL(text, { width: size, margin: 2, errorCorrectionLevel: "H", color: { dark: "#000000", light: "#ffffff" } });
}

export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 2, errorCorrectionLevel: "H" });
}

export async function qrPdf(text: string, title: string, subtitle: string): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a6", orientation: "portrait" });
  const png = await qrPng(text, 1600);
  const w = doc.internal.pageSize.getWidth();
  const side = 70;
  doc.setFontSize(14);
  doc.text(title, w / 2, 16, { align: "center", maxWidth: w - 16 });
  doc.addImage(png, "PNG", (w - side) / 2, 24, side, side);
  doc.setFontSize(9);
  doc.text(subtitle, w / 2, 24 + side + 8, { align: "center", maxWidth: w - 16 });
  return doc.output("blob");
}

export function downloadBlob(blob: Blob | string, filename: string) {
  // In the iPhone / Android apps there is no download bar: hand the file to the share sheet instead.
  if (isMobileApp()) {
    void (typeof blob === "string" ? fetch(blob).then((r) => r.blob()) : Promise.resolve(blob))
      .then((b) => saveBlobInApp(b, filename))
      .catch(() => window.alert("Couldn't save the file. Try again."));
    return;
  }
  const url = typeof blob === "string" ? blob : URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof blob !== "string") setTimeout(() => URL.revokeObjectURL(url), 5000);
}
