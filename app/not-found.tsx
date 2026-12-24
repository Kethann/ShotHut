import { ButtonLink } from "@/frontend/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-display text-7xl text-[var(--gold)]">404</p>
      <h1 className="text-xl font-bold">We couldn&apos;t find that page</h1>
      <p className="max-w-xs text-sm text-white/60">The album may not be published yet, or the link is incomplete.</p>
      <ButtonLink href="/">Go home</ButtonLink>
    </div>
  );
}
