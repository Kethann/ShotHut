import { LegalPageTransition } from "@/components/legal/page-transition";

export default function LegalTemplate({ children }: { children: React.ReactNode }) {
  return <LegalPageTransition>{children}</LegalPageTransition>;
}
