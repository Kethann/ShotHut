import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Short QR link: /e/<eventSlug> → the event's guest gallery (on whichever domain it was scanned). */
export default async function ShortEventLink({ params }: { params: Promise<{ eventSlug: string }> }) {
  const { eventSlug } = await params;
  if (!/^[a-z0-9-]{3,80}$/.test(eventSlug)) notFound();
  redirect(`/gallery/${eventSlug}`);
}
