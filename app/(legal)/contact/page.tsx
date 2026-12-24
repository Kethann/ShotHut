import type { Metadata } from "next";
import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { Doc, Section } from "@/frontend/components/legal/doc";
import { COMPANY, shown } from "@/shared/company";

export const metadata: Metadata = { title: "Contact us" };

export default function ContactPage() {
  const c = COMPANY;
  const digits = c.phone.replace(/\D/g, "");
  // Placeholders (an unset email, phone or address) are never shown to visitors: only details that are filled in.
  const email = shown(c.email), address = shown(c.address);
  const officer = shown(c.grievanceOfficer), legalName = shown(c.legalName);
  const rows = [
    { icon: Mail, label: "Email", value: c.email, href: `mailto:${c.email}` },
    { icon: Phone, label: "Phone", value: c.phone, href: `tel:+${digits}` },
    { icon: MessageCircle, label: "WhatsApp", value: c.phone, href: `https://wa.me/${digits}` },
    { icon: Clock, label: "Hours", value: c.hours },
    { icon: MapPin, label: "Address", value: c.address },
  ].filter((r) => shown(r.value));
  return (
    <Doc title="Contact us" updated={false} intro={<p>Studios, labs and guests — we usually reply within one working day.</p>}>
      {!email && !shown(c.phone) ? (
        <p className="surface rounded-[22px] px-5 py-4 text-sm text-white/70">
          Our support email and phone line are being set up. Studios already with us can reach us from their workspace in the meantime.
        </p>
      ) : null}
      <ul className="surface divide-y divide-white/8 rounded-[22px]">
        {rows.map((r) => {
          const inner = (
            <>
              <r.icon className="h-5 w-5 shrink-0 text-white/45" />
              <span className="min-w-0">
                <span className="block text-xs text-white/45">{r.label}</span>
                <span className="block break-words text-[15px] font-semibold">{r.value}</span>
              </span>
            </>
          );
          return (
            <li key={r.label}>
              {r.href ? (
                <a href={r.href} target={r.href.startsWith("https") ? "_blank" : undefined} rel="noopener" className="flex items-center gap-4 px-5 py-4 hover:bg-white/4">
                  {inner}
                </a>
              ) : (
                <div className="flex items-center gap-4 px-5 py-4">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>

      <Section title="Guests">
        <p>Questions about a photo, an album or a gallery? Contact the studio that shared it — their details are at the bottom of every gallery. We’re happy to help if you can’t reach them.</p>
      </Section>

      <Section title="Grievance Officer">
        <p>
          For privacy or data complaints under the DPDP Act and IT Rules, write to {officer ? `${officer}, our Grievance Officer` : "our Grievance Officer"}
          {email ? <>{" "}at <a href={`mailto:${email}`}>{email}</a></> : null}. We acknowledge within 48 hours and resolve within 30 days.
          {email ? null : <>{" "}Their direct contact details will be listed here shortly.</>}
        </p>
      </Section>

      {legalName || address || c.gstin ? (
        <Section title="Business details">
          <p>
            {[legalName, address, c.gstin && `GSTIN ${c.gstin}`].filter(Boolean).map((line, i) => (
              <span key={i}>{i ? <br /> : null}{line}</span>
            ))}
          </p>
        </Section>
      ) : null}
    </Doc>
  );
}
