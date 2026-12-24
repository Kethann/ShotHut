import type { Metadata } from "next";
import { Doc, Section } from "@/frontend/components/legal/doc";
import { COMPANY } from "@/shared/company";

export const metadata: Metadata = { title: "Delete your account" };

/**
 * Public account and data deletion page. Google Play asks for this address ("Delete account URL") and
 * the apps link to it from Settings. Timings match the Privacy page.
 */
export default function DeleteAccountPage() {
  const c = COMPANY;
  const mail = (subject: string, body: string) => `mailto:${c.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const studio = mail(
    `Delete my ${c.brand} account`,
    `Please delete my ${c.brand} account and its data.\n\nStudio name:\nSign-in email or phone:\nDelete the whole studio (owners only) or just my login:\n`,
  );
  const guest = mail(
    `Remove my photos or face data on ${c.brand}`,
    `Please remove my data.\n\nStudio or gallery link:\nWhat to remove (my face data / specific photos):\nA selfie is NOT needed; describe the photos or attach links to them.\n`,
  );
  return (
    <Doc
      title="Delete your account"
      intro={
        <p>
          How to delete a {c.brand} account, or the data we hold about you, from the app or the website. Send the request from the email address on the account, so we
          know it’s you.
        </p>
      }
    >
      <Section title="Studio owners and team members">
        <p>
          <a href={studio}>Email us to delete your account</a> ({c.email}). Say whether you want just your own login removed or, if you own the studio, the whole studio
          deleted. A studio owner can also remove team members at any time in Settings → Team.
        </p>
        <p>We confirm within 48 hours, and complete the deletion within 30 days of confirming.</p>
      </Section>

      <Section title="What is deleted">
        <ul className="list-disc space-y-1.5 pl-5 marker:text-white/35">
          <li>Your login, name, email and phone number.</li>
          <li>For a whole studio: every event, photo, video, AR album, gallery, share link and QR code, and all face data found in those photos.</li>
          <li>Copies in backups are overwritten within 90 days.</li>
        </ul>
      </Section>

      <Section title="What we keep">
        <p>
          Invoices and payment records, for as long as Indian tax law requires (they hold no photos or face data). Payments themselves are handled by Razorpay under its own
          policy.
        </p>
      </Section>

      <Section title="Guests">
        <p>
          You don’t have an account: galleries are opened by QR code or link. To remove your face data or photos of you, ask the studio that shared the gallery, or{" "}
          <a href={guest}>email us</a> and we’ll pass it on and follow it up. We reply within 30 days.
        </p>
      </Section>

      <Section title="Questions">
        <p>
          Our Grievance Officer, {c.grievanceOfficer}, handles privacy requests: <a href={`mailto:${c.email}`}>{c.email}</a>. See the <a href="/privacy">Privacy policy</a> for
          your other rights.
        </p>
      </Section>
    </Doc>
  );
}
