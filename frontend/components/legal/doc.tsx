import { COMPANY, COMPANY_INCOMPLETE } from "@/shared/company";

/** Readable long-form layout for policy pages. */
export function Doc({ title, intro, updated = true, children }: { title: string; intro?: React.ReactNode; updated?: boolean; children: React.ReactNode }) {
  return (
    <article className="pb-6">
      {COMPANY_INCOMPLETE && process.env.NODE_ENV !== "production" ? (
        <p className="mb-6 rounded-2xl bg-warn/10 px-4 py-3 text-sm text-warn-soft ring-1 ring-warn/20">
          Business details are placeholders. Fill the <code>NEXT_PUBLIC_COMPANY_*</code> values in <code>.env.local</code> before applying for Razorpay live mode.
        </p>
      ) : null}
      <h1 className="font-display text-[44px] leading-[1.05]">{title}</h1>
      {updated ? <p className="mt-2 text-sm text-white/45">Last updated {COMPANY.policyDate}</p> : null}
      {intro ? <div className="mt-5 text-[15px] leading-relaxed text-white/75">{intro}</div> : null}
      <div className="mt-8 space-y-8">{children}</div>
    </article>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2.5 text-lg font-bold text-white">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-white/70 [&_a]:text-white [&_a]:underline [&_a]:underline-offset-2 [&_b]:font-semibold [&_b]:text-white/90">{children}</div>
    </section>
  );
}

export function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="space-y-1.5 pl-5 [list-style:disc] marker:text-white/30">
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ul>
  );
}
