import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { Doc, Section } from "@/frontend/components/legal/doc";
import { COMPANY } from "@/shared/company";
import data from "@/data/generated/licenses.json";
import photos from "@/data/sample-photo-credits.json";

export const metadata: Metadata = { title: "Open-source licences" };

interface Pkg {
  name: string;
  version: string;
  license: string;
  author: string;
  url: string;
}
interface Extra {
  name: string;
  kind: string;
  license: string;
  author: string;
  url: string;
  note?: string;
}

export default function LicensesPage() {
  const packages = data.packages as Pkg[];
  const extras = data.extras as Extra[];
  const byLicense = new Map<string, Pkg[]>();
  for (const p of packages) byLicense.set(p.license, [...(byLicense.get(p.license) ?? []), p]);
  const groups = [...byLicense.entries()].sort((a, b) => b[1].length - a[1].length);

  return (
    <Doc
      title="Open-source licences"
      updated={false}
      intro={
        <p>
          {COMPANY.brand} is built with open-source software and openly licensed AI models. We’re grateful to their authors. Each component is used under the licence shown below.
        </p>
      }
    >
      <a href="/third-party-licenses.txt" className="surface flex items-center gap-3 rounded-2xl px-5 py-4 hover:bg-white/4">
        <FileText className="h-5 w-5 text-white/50" />
        <span className="flex-1">
          <span className="block font-semibold">Full licence texts</span>
          <span className="block text-xs text-white/45">Copyright notices and licence terms for every component · updated {data.generated}</span>
        </span>
      </a>

      <Section title="AI models, libraries and fonts">
        <ul className="space-y-3">
          {extras.map((e) => (
            <li key={e.name} className="surface rounded-2xl px-5 py-4">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <a href={e.url} target="_blank" rel="noopener" className="hit relative font-semibold !no-underline hover:!underline">
                  {e.name}
                </a>
                <span className="text-xs font-semibold text-white/55">{e.license}</span>
              </p>
              <p className="text-xs text-white/45">
                {e.kind} · © {e.author}
              </p>
              {e.note ? <p className="mt-1.5 text-sm text-white/60">{e.note}</p> : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Sample photographs">
        <p className="text-sm leading-7 text-white/60">
          The photographs in the home page’s demo gallery and album are public-domain images (CC0), free to use without
          conditions. We credit them anyway, with thanks.
        </p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {photos.map((p) => (
            <li key={p.file} className="surface rounded-2xl px-4 py-3 text-sm">
              <a href={p.link} target="_blank" rel="noopener" className="hit relative font-semibold !no-underline hover:!underline">{p.title}</a>
              <span className="block text-xs text-white/45">{p.creator} · {p.license}</span>
            </li>
          ))}
        </ul>
      </Section>

      {groups.map(([license, list]) => (
        <Section key={license} title={`${license} · ${list.length}`}>
          <p className="text-sm leading-7">
            {list.map((p, i) => (
              <span key={`${p.name}@${p.version}`}>
                {p.url ? (
                  <a href={p.url} target="_blank" rel="noopener" className="hit relative !text-white/70 !no-underline hover:!text-white hover:!underline">
                    {p.name}
                  </a>
                ) : (
                  p.name
                )}
                <span className="text-white/30"> {p.version}</span>
                {i < list.length - 1 ? <span className="text-white/20"> · </span> : null}
              </span>
            ))}
          </p>
        </Section>
      ))}
    </Doc>
  );
}
