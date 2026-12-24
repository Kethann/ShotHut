import type { Metadata } from "next";
import { Doc, List, Section } from "@/frontend/components/legal/doc";
import { COMPANY } from "@/shared/company";

export const metadata: Metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  const c = COMPANY;
  return (
    <Doc
      title="Privacy policy"
      intro={
        <p>
          {c.brand} is run by {c.legalName} (“we”). We give photo studios and album labs (“studios”) a platform for AR photo albums and live event galleries.
          This policy explains what we collect, why, and the choices you have. It is written to meet India’s Digital Personal Data Protection Act, 2023 (DPDP Act).
        </p>
      }
    >
      <Section title="Who is responsible for your data">
        <List
          items={[
            <>
              <b>Studio accounts:</b> we decide how studio account data is used, so we are the <i>Data Fiduciary</i> for it.
            </>,
            <>
              <b>Photos, videos and albums:</b> studios upload these and decide how they are used. For this content the studio is the Data Fiduciary and we are its
              <i> Data Processor</i>: we store and process it only to provide the service to that studio.
            </>,
            <>If you are a guest and your question is about a particular album or gallery, the studio that shared it is your first point of contact. We will help them respond.</>,
          ]}
        />
      </Section>

      <Section title="What we collect">
        <p>
          <b>From studios and their team members</b>
        </p>
        <List
          items={[
            "Name, email, phone number and password (stored only as a secure hash).",
            "Business name, logo, colours, website and social links used for branding.",
            "Plan, storage use and payment records. Card, UPI and bank details are handled by Razorpay — we never see or store them.",
            "Camera and device pairing details used for live uploads.",
          ]}
        />
        <p>
          <b>Content studios upload</b> — photos, videos, album pages and event photos, plus the date, time and camera model stored inside each photo file.
        </p>
        <p>
          <b>From guests</b> (people who scan an album or open a gallery — no account needed)
        </p>
        <List
          items={[
            "Your camera is used inside your browser to recognise album pages. Camera frames stay on your device and are never uploaded.",
            "Anonymous counts of scans, views and downloads, including the type of device (phone, tablet or computer) and its system (such as iOS or Android), so studios can see how their albums are used. We do not log guest names or IP addresses with these counts.",
            "Technical error reports (browser and device type, error message) to fix problems.",
            "A list of albums you recently opened, saved only on your own device.",
          ]}
        />
      </Section>

      <Section title="Face grouping and selfie search" >
        <div id="faces" className="scroll-mt-6 space-y-3">
          <p>
            In live event galleries, we can group photos by the people in them (“People”) and let a guest find their own photos with a selfie (“Find me”). This involves facial
            data, so we handle it with extra care:
          </p>
          <List
            items={[
              <>
                <b>What we create:</b> for each face in an event photo, our own servers compute a face template — a list of numbers that cannot be turned back into a photo — and a
                small face thumbnail for the People list.
              </>,
              <>
                <b>Where it is used:</b> only inside that one event, to group that event’s photos. Templates are never compared across events or studios, never used to find people
                elsewhere, never sold and never used for advertising.
              </>,
              <>
                <b>Names:</b> we do not identify anyone. A studio may add a label such as a first name or “Bride” to a group.
              </>,
              <>
                <b>Selfies:</b> a “Find me” selfie is processed in memory to find matching photos and discarded immediately. It is never saved or logged, and taking one is your
                choice. Guests confirm they are 18 or older, or that a parent agrees, before using it.
              </>,
              <>
                <b>Processed by us, not third parties:</b> face processing runs on our own servers with open-source models. No outside face-recognition service receives your photos.
              </>,
              <>
                <b>Deletion:</b> deleting a photo deletes the faces found in it; a person’s group and thumbnail are deleted once none of their photos remain; deleting an event
                deletes all of its face data. Studios can hide a person from the gallery, erase one person’s face data on request (their photos stay), or switch face search
                off for an event, which erases all of that event’s face data at once.
              </>,
              <>
                <b>Consent:</b> studios must tell their clients and guests that photos are taken and grouped by face, and obtain consent where the law requires it, including consent from a
                parent or guardian for children under 18.
              </>,
            ]}
          />
        </div>
      </Section>

      <Section title="Why we use it">
        <List
          items={[
            "To run the service: host albums and galleries, show AR videos, accept live camera uploads, apply watermarks and deliver downloads.",
            "To manage accounts, storage limits, plans, payments and invoices.",
            "To keep the service secure, prevent abuse and fix errors.",
            "To send service messages, such as plan-expiry reminders. We do not send marketing without your permission.",
          ]}
        />
        <p>We process studio data to perform our contract with the studio, and guest data on the studio’s instructions and with the consent they collect.</p>
      </Section>

      <Section title="Who we share it with">
        <p>We do not sell personal data. We share it only with service providers that help us run the platform, under contracts that limit their use of it:</p>
        <List
          items={[
            "Supabase — database and sign-in.",
            "Cloudflare — file storage and content delivery.",
            "Razorpay — payments.",
            "Our cloud hosting provider — application servers.",
            "jsDelivr and Hugging Face — your browser downloads open-source code and models from them when you open an AR album; they see your IP address as with any website.",
          ]}
        />
        <p>We may also disclose data when Indian law, a court or a government authority lawfully requires it.</p>
        <p>Some providers store data outside India. Where they do, we rely on their contractual protections and the transfer rules of the DPDP Act.</p>
      </Section>

      <Section title="How long we keep it">
        <List
          items={[
            "Studio content stays while the studio’s account is open, including after a plan expires (published albums stay live), unless the studio deletes it.",
            "Albums and galleries stop showing on the expiry date the studio sets.",
            "When a studio account is closed, we delete its content and face data within 90 days.",
            "Payment and invoice records are kept for as long as Indian tax and accounting laws require.",
            "Error reports are deleted after 90 days.",
          ]}
        />
      </Section>

      <Section title="Cookies">
        <p>
          We use one essential cookie to keep studio users signed in. We do not use advertising or third-party tracking cookies. Guests don’t need any cookie to view albums.
        </p>
      </Section>

      <Section title="Security">
        <p>
          Data is sent over HTTPS and stored with encryption at rest by our providers. Access is limited by role, passwords are hashed, and studios only ever see their own data. No
          system is perfectly secure; if a breach affects you, we will inform you and the Data Protection Board of India as the law requires.
        </p>
      </Section>

      <Section title="Your rights">
        <p>Under the DPDP Act you can ask to:</p>
        <List
          items={[
            "see a summary of the personal data we hold about you and how it is used;",
            "correct, complete or update it;",
            "erase it, or withdraw consent you gave (this doesn’t affect processing done before);",
            "nominate someone to exercise these rights if you cannot;",
            "raise a grievance with us, and then with the Data Protection Board of India if you aren’t satisfied.",
          ]}
        />
        <p>
          Guests asking to remove a photo or face group should contact the studio first; you can also write to us and we will pass it on. We reply within 30 days.
        </p>
      </Section>

      <Section title="Children">
        <p>
          The studio platform is for businesses and is not meant for anyone under 18. Event photos may include children; studios are responsible for obtaining a parent’s or guardian’s
          consent before sharing them or grouping them by face.
        </p>
      </Section>

      <Section title="Grievance Officer and contact">
        <p>
          {c.grievanceOfficer}
          <br />
          {c.legalName}, {c.address}
          <br />
          Email: <a href={`mailto:${c.email}`}>{c.email}</a> · Phone: {c.phone}
        </p>
      </Section>

      <Section title="Changes">
        <p>We will update the date above when this policy changes and tell studios by email about important changes.</p>
      </Section>
    </Doc>
  );
}
