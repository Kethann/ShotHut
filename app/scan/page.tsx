import type { Metadata } from "next";
import { QrScanner } from "@/frontend/components/qr/qr-scanner";

export const metadata: Metadata = { title: "Scan" };

export default function ScanPage() {
  return <QrScanner />;
}
