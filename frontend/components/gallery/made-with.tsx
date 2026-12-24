import { BrandMark } from "@/frontend/components/ui/brand-mark";

/** Quiet credit under a studio's page, so curious guests can find ShotHut. Hidden for white-label studios. */
export function MadeWithShotHut({ href }: { href: string | null }) {
  if (!href) return null;
  return (
    <a
      href={href}
      className="mx-auto mt-5 flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-xs text-white/50 hover:text-white/85"
    >
      <BrandMark className="h-5 w-5" />
      Live galleries by <span className="font-display text-sm text-white/80">ShotHut</span>
    </a>
  );
}
