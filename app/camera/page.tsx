import type { Metadata } from "next";
import { CameraUploader } from "@/frontend/components/gallery/camera-uploader";

export const metadata: Metadata = { title: "Camera uploader", robots: { index: false } };

export default function CameraPage() {
  return <CameraUploader />;
}
