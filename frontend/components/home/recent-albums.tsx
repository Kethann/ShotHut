"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getRecentAlbums, type RecentAlbum } from "@/frontend/browser/native/recent";

export function RecentAlbums() {
  const [items, setItems] = useState<RecentAlbum[] | null>(null);
  useEffect(() => {
    void getRecentAlbums().then(setItems);
  }, []);
  if (!items?.length) return null;
  return (
    <div>
      <p className="mb-3 text-sm font-bold text-white/80">Recently opened</p>
      <div className="no-scrollbar -mx-5 flex gap-4 overflow-x-auto px-5 pb-1">
        {items.map((a) => (
          <Link key={a.id} href={`/v/${a.id}`} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 text-center">
            <span className="rounded-full p-[2.5px]" style={{ background: `linear-gradient(135deg, ${a.color}, var(--brand-2))` }}>
              <span className="grid h-16 w-16 place-items-center overflow-hidden rounded-full border-[3px] border-ink-950 bg-ink-800 text-lg font-bold">
                {a.logo ? <img src={a.logo} alt="" className="h-full w-full object-cover" /> : a.studio.slice(0, 1)}
              </span>
            </span>
            <span className="line-clamp-2 text-[11px] font-medium leading-tight text-white/75">{a.title}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
