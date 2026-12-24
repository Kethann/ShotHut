import type { Metadata } from "next";
import { Doc, List, Section } from "@/frontend/components/legal/doc";
import { COMPANY } from "@/shared/company";

export const metadata: Metadata = { title: "Refund, cancellation and delivery" };

export default function RefundsPage() {
  const c = COMPANY;
  return (
    <Doc title="Refunds, cancellation & delivery" intro={<p>Plain and simple: what you get, when you get it, and when you can have your money back.</p>}>
      <Section title="Delivery">
        <List
          items={[
            "Everything we sell is a digital service. Nothing is shipped.",
            "Online payments (Razorpay): your plan, upgrade or extra storage is active immediately after the payment succeeds.",
            "UPI or bank transfer: active within 1 working day after we receive the money.",
            "New studios get their login by email within 1 working day of the first payment.",
            <>
              Not active when it should be? Write to <a href={`mailto:${c.email}`}>{c.email}</a> with your payment ID and we’ll fix it the same working day.
            </>,
          ]}
        />
      </Section>

      <Section title="Cancellation">
        <List
          items={[
            "Plans are prepaid for a fixed period and never renew or charge automatically, so there is nothing to cancel to stop future payments.",
            "You can stop using the service at any time. Your published albums stay live until the expiry date you set.",
          ]}
        />
      </Section>

      <Section title="When you get a full refund">
        <List
          items={[
            <>
              <b>7-day trial guarantee:</b> on your first plan, if you ask within 7 days of activation and haven’t published an album or run a live event yet.
            </>,
            <>
              <b>Payment problems:</b> if you were charged twice, or money was taken but the plan or storage was never activated.
            </>,
            <>
              <b>Our fault:</b> if a paid feature is unavailable for more than 7 days in a row because of a problem on our side, we refund the affected period pro-rata.
            </>,
          ]}
        />
      </Section>

      <Section title="When refunds aren’t available">
        <List
          items={[
            "After the first 7 days, or once you have published an album or run a live event.",
            "For extra storage once it has been added, and for upgrades once applied — these are prorated to the months left, so you only pay for what you use.",
            "For the unused part of a plan when you stop using the service early.",
            "When an account is suspended for breaking our terms of service.",
          ]}
        />
      </Section>

      <Section title="How to ask for a refund">
        <p>
          Email <a href={`mailto:${c.email}`}>{c.email}</a> or call {c.phone} with your studio name and the payment ID. We reply within 2 working days. Approved refunds go back to the
          original payment method within 5–7 working days (bank processing times may vary).
        </p>
      </Section>
    </Doc>
  );
}
