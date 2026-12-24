"use client";
import { Film, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Card } from "@/frontend/components/ui/card";
import { Select } from "@/frontend/components/ui/input";
import { cn } from "@/shared/utils";
import type { SceneTarget, ShaderEffect } from "@/shared/types";

export interface VideoJob {
  label: string;
  fraction: number;
}

export function VideoPairCard({
  n,
  target,
  job,
  shaders,
  disabled,
  onAttach,
  onRemove,
  onChange,
}: {
  n: number;
  target: SceneTarget;
  job: VideoJob | undefined;
  shaders: boolean;
  disabled: boolean;
  onAttach: (file: File) => void;
  onRemove: () => void;
  onChange: (patch: Partial<Pick<SceneTarget, "effect" | "feather" | "label">>) => void;
}) {
  const input = (
    <input
      type="file"
      accept="video/mp4,video/quicktime,video/*"
      className="sr-only"
      disabled={disabled || !!job}
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) onAttach(f);
      }}
    />
  );
  return (
    <Card className="p-3">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <p className="text-sm font-bold">Photo #{n}</p>
        <input
          value={target.label}
          maxLength={120}
          onChange={(e) => onChange({ label: e.target.value })}
          className="min-w-0 flex-1 truncate rounded-lg bg-transparent px-2 py-1.5 text-right text-base text-white/60 outline-none focus:bg-white/8 pointer-fine:text-xs"
          aria-label={`Name of photo ${n}`}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <img src={target.crop_url} alt="" loading="lazy" className="aspect-[4/5] w-full rounded-2xl object-cover" />
        {job ? (
          <div className="flex aspect-[4/5] flex-col items-center justify-center gap-3 rounded-2xl bg-white/6 p-3 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
            <p className="text-xs font-semibold">{job.label}</p>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div className="bg-brand-gradient h-full transition-[width]" style={{ width: `${Math.round(job.fraction * 100)}%` }} />
            </div>
          </div>
        ) : target.video_url ? (
          <video src={target.video_url} controls playsInline preload="metadata" poster={target.crop_url} className="aspect-[4/5] w-full rounded-2xl bg-black object-cover" />
        ) : (
          <label className={cn("flex aspect-[4/5] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/15 p-3 text-center transition hover:border-[var(--brand)]", disabled && "pointer-events-none opacity-50")}>
            <Film className="h-7 w-7 text-white/55" />
            <span className="text-sm font-semibold">+ Attach video</span>
            <span className="text-[11px] text-white/45">.mp4 · auto-compressed</span>
            {input}
          </label>
        )}
      </div>
      {target.video_url && !job ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className={cn("flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-white/8 text-xs font-semibold hover:bg-white/14", disabled && "pointer-events-none opacity-50")}>
            <RefreshCw className="h-3.5 w-3.5" /> Swap video
            {input}
          </label>
          <button disabled={disabled} onClick={onRemove} className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-bad/12 text-xs font-semibold text-bad-soft hover:bg-bad/20 disabled:opacity-50">
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </button>
        </div>
      ) : null}
      {shaders ? (
        <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-2">
          <Select value={target.effect} onChange={(e) => onChange({ effect: e.target.value as ShaderEffect })} className="h-10 text-sm" aria-label="3D effect">
            <option value="none">No 3D effect</option>
            <option value="petals">Rose petals</option>
            <option value="bokeh">Soft bokeh</option>
            <option value="gold_dust">Gold dust</option>
          </Select>
          <label className="flex items-center gap-2 text-[11px] text-white/55" title="Soft edges">
            Soft edge
            <input type="range" min={0} max={0.2} step={0.01} value={target.feather} onChange={(e) => onChange({ feather: Number(e.target.value) })} className="w-20 accent-[var(--brand)]" />
          </label>
        </div>
      ) : null}
    </Card>
  );
}
