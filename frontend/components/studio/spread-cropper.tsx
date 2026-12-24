"use client";
import { useEffect, useRef, useState } from "react";
import { Crop, Trash2, Upload } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";

export interface Box { x: number; y: number; w: number; h: number }

/**
 * 12x36 panoramic spread cropper: draw a box over each photo on the spread.
 * Boxes are kept in the image's natural pixel coordinates.
 */
export function SpreadCropper({ disabled, onCrop }: { disabled: boolean; onCrop: (file: File, boxes: Box[]) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const [busy, setBusy] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const toNatural = (e: React.PointerEvent) => {
    const el = img.current!;
    const r = el.getBoundingClientRect();
    const sx = el.naturalWidth / r.width;
    const sy = el.naturalHeight / r.height;
    return {
      x: Math.max(0, Math.min(el.naturalWidth, (e.clientX - r.left) * sx)),
      y: Math.max(0, Math.min(el.naturalHeight, (e.clientY - r.top) * sy)),
    };
  };
  const pct = (b: Box) => {
    const el = img.current;
    if (!el?.naturalWidth) return {};
    return {
      left: `${(b.x / el.naturalWidth) * 100}%`,
      top: `${(b.y / el.naturalHeight) * 100}%`,
      width: `${(b.w / el.naturalWidth) * 100}%`,
      height: `${(b.h / el.naturalHeight) * 100}%`,
    };
  };

  if (!file || !url) {
    return (
      <label className="flex cursor-pointer flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-white/15 px-6 py-12 text-center hover:border-[var(--brand)]">
        <Upload className="h-8 w-8 text-white/60" />
        <span className="font-semibold">Upload a full spread (e.g. 12×36)</span>
        <span className="text-sm text-white/55">Then draw a box over each photo you want to bring to life.</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={disabled}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setFile(f);
            setUrl(URL.createObjectURL(f));
            setBoxes([]);
          }}
        />
      </label>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-white/65">Drag over each photo on the spread. {boxes.length ? `${boxes.length} selected.` : ""}</p>
      <div
        className="relative touch-none select-none overflow-hidden rounded-2xl bg-black/40"
        onPointerDown={(e) => {
          if (busy) return;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          const p = toNatural(e);
          start.current = p;
          setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const p = toNatural(e);
          const s = start.current;
          setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
        }}
        onPointerUp={() => {
          const el = img.current;
          if (draft && el && draft.w > el.naturalWidth * 0.02 && draft.h > el.naturalHeight * 0.02) setBoxes((b) => [...b, draft]);
          start.current = null;
          setDraft(null);
        }}
      >
        <img ref={img} src={url} alt="Spread" draggable={false} className="block h-auto w-full" />
        {boxes.map((b, i) => (
          <div key={i} className="absolute rounded-md border-2 border-[var(--brand)] bg-[color-mix(in_srgb,var(--brand)_18%,transparent)]" style={pct(b)}>
            <span className="bg-brand-gradient text-on-brand absolute -left-0.5 -top-0.5 rounded-br-lg rounded-tl-md px-1.5 text-xs font-bold">{i + 1}</span>
          </div>
        ))}
        {draft ? <div className="absolute rounded-md border-2 border-dashed border-white" style={pct(draft)} /> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!boxes.length || disabled}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onCrop(file, boxes);
              setBoxes([]);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Crop className="h-4 w-4" /> Add {boxes.length || ""} photo{boxes.length === 1 ? "" : "s"}
        </Button>
        <Button variant="glass" disabled={!boxes.length || busy} onClick={() => setBoxes((b) => b.slice(0, -1))}>Undo box</Button>
        <Button variant="ghost" disabled={busy} onClick={() => { setFile(null); setUrl(null); setBoxes([]); }}>
          <Trash2 className="h-4 w-4" /> Different spread
        </Button>
      </div>
    </div>
  );
}
