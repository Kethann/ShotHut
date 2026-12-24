import type { Metadata } from "next";
import Link from "next/link";
import { Doc, List, Section } from "@/frontend/components/legal/doc";
import { COMPANY } from "@/shared/company";

export const metadata: Metadata = { title: "Terms of service" };

export default function TermsPage() {
  const c = COMPANY;
  return (
    <Doc
      title="Terms of service"
      intro={
        <p>
          These terms are an agreement between {c.legalName} (“we”) and the studio, lab or business that uses {c.brand} (“you”). By creating or using a studio account you accept
          them. Guests who only view albums and galleries don’t need an account; our <Link href="/privacy">privacy policy</Link> explains how their data is handled.
        </p>
      }
    >
      <Section title="1. The service">
        <p>
          {c.brand} lets you publish AR photo albums (printed photos that play a video when scanned), run live event galleries with camera uploads, share photos by QR code and
          group event photos by the people in them. You can use your own logo and colours. We may improve or change features over time; we won’t remove a paid core feature
          during your current plan without offering a fair alternative or a pro-rata refund.
        </p>
      </Section>

      <Section title="2. Your account and team">
        <List
          items={[
            "Your account is created by us after you sign up for a plan. Keep your login details private.",
            "Owners can add team members. You are responsible for everything done through your account and your team’s logins, and for removing access when someone leaves.",
            "Tell us straight away if you think your account has been misused.",
          ]}
        />
      </Section>

      <Section title="3. Plans, storage and payment">
        <List
          items={[
            <>
              Each plan includes a set amount of storage for a fixed period, shown on our <Link href="/pricing">pricing page</Link>. Prices are in Indian Rupees and paid in advance.
            </>,
            "Storage is a hard limit. When you reach it, new uploads stop until you free space, buy extra storage or upgrade. Nothing already uploaded is deleted.",
            "Extra storage bought during a plan is charged only for the months left, and is included in your renewal quote unless you choose to drop it.",
            "Upgrading changes your plan immediately; you pay the difference for the remaining months and your renewal date stays the same.",
            "Plans don’t renew automatically and we never charge you without your action. Renewing early adds the new period after your current end date.",
            "Payments are processed by Razorpay, or by UPI or bank transfer that we confirm manually.",
            <>
              Refunds follow our <Link href="/refunds">refund policy</Link>.
            </>,
          ]}
        />
      </Section>

      <Section title="4. When a plan ends">
        <p>
          After your plan’s end date, uploads and new albums stop, but your published albums and their QR codes keep working until the expiry date you set for each album. Renew at any
          time to continue. If your account stays unpaid for more than 12 months, we may close it after giving you at least 30 days’ notice by email, so you can download your content.
        </p>
      </Section>

      <Section title="5. Your content">
        <List
          items={[
            "You own the photos, videos and other content you upload. You give us permission to store, copy, resize, watermark, process and display it only as needed to run the service for you and your clients.",
            "You confirm you have the rights to everything you upload and the consent of the people shown, as the law requires.",
            "You can download or delete your content at any time.",
          ]}
        />
      </Section>

      <Section title="6. Face grouping and selfie search">
        <p>
          If you use People or Find me in an event, you act as the Data Fiduciary for your guests’ data under the DPDP Act and we process it on your behalf. You agree to:
        </p>
        <List
          items={[
            "tell your clients and their guests that event photos are grouped by face and can be searched with a selfie;",
            "obtain any consent the law requires, including from a parent or guardian for children under 18;",
            "act promptly on a guest’s request to hide them or remove photos, using the tools provided;",
            "not use face features to track, profile or identify people outside the event.",
          ]}
        />
      </Section>

      <Section title="7. Acceptable use">
        <p>You must not use the service to:</p>
        <List
          items={[
            "upload anything illegal, sexually explicit, hateful, or that infringes someone else’s copyright, trademark or privacy;",
            "upload photos of people without the permission the law requires;",
            "send spam or malware, or try to break, overload, reverse-engineer or get around the limits of the service;",
            "resell access to the platform itself without a written agreement with us.",
          ]}
        />
        <p>We may remove content that breaks these rules and, for serious or repeated breaches, suspend the account.</p>
      </Section>

      <Section title="8. Suspension">
        <p>
          We may suspend an account for non-payment, a serious breach of these terms, or when the law requires it. While suspended, your albums and galleries are offline. Where
          possible we will warn you first and give you a chance to fix the problem. Suspension ends as soon as the issue is resolved.
        </p>
      </Section>

      <Section title="9. Availability and backups">
        <p>
          We work to keep the service available and your content safe, using reliable cloud providers. We can’t promise it will never be interrupted, and you should keep your own
          copies of original files. Planned maintenance will be announced in advance where possible.
        </p>
      </Section>

      <Section title="10. Liability">
        <List
          items={[
            "The service is provided “as is”, to the extent the law allows.",
            "We are not liable for indirect or consequential losses, such as lost profits, lost bookings or reputational harm.",
            "Our total liability to you for any claim is limited to the amount you paid us in the 12 months before the claim.",
            "Nothing in these terms limits liability that cannot be limited under Indian law.",
          ]}
        />
      </Section>

      <Section title="11. Indemnity">
        <p>
          You agree to cover our reasonable costs if a third party makes a claim against us because of content you uploaded or your breach of these terms, including a claim by a person
          shown in your photos.
        </p>
      </Section>

      <Section title="12. Ending the agreement">
        <p>
          You can stop using the service at any time by contacting us; download your content first. We will delete your content as described in our privacy policy. Sections 5, 10, 11
          and 13 continue after the agreement ends.
        </p>
      </Section>

      <Section title="13. Law and disputes">
        <p>
          These terms are governed by the laws of India. We’ll first try to resolve any dispute by talking to you. If that fails, the courts at {c.jurisdiction} have exclusive
          jurisdiction.
        </p>
      </Section>

      <Section title="14. Changes and contact">
        <p>
          We may update these terms. We will email you at least 15 days before important changes take effect; continuing to use the service after that means you accept them.
          Questions: <a href={`mailto:${c.email}`}>{c.email}</a> or {c.phone}.
        </p>
      </Section>
    </Doc>
  );
}
