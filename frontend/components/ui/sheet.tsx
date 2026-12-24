"use client";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { lockScroll } from "@/frontend/browser/scroll-lock";
import { cn } from "@/shared/utils";

/**
 * Bottom sheet on phones (swipe down on the header to close), centred dialog on larger screens.
 * Esc / backdrop closes. Page scroll is locked underneath (also on iOS Safari), and nested sheets are counted.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; id: number } | null>(null);
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    const unlock = lockScroll();
    return () => {
      document.removeEventListener("keydown", onKey);
      unlock();
      prev?.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) setDy(0);
  }, [open]);

  if (!open) return null;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" || window.innerWidth >= 640) return;
    if ((e.target as HTMLElement).closest("button")) return;
    drag.current = { y: e.clientY, t: performance.now(), id: e.pointerId };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    setDy(Math.max(0, e.clientY - drag.current.y));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const d = Math.max(0, e.clientY - drag.current.y);
    const v = d / Math.max(1, performance.now() - drag.current.t);
    drag.current = null;
    setDragging(false);
    if (d > 110 || (d > 30 && v > 0.6)) onClose();
    else setDy(0);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <button
        aria-label="Close"
        tabIndex={-1}
        className="animate-fade absolute inset-0 bg-black/60 backdrop-blur-sm"
        style={dy ? { opacity: Math.max(0.2, 1 - dy / 400) } : undefined}
        onClick={onClose}
      />
      <div
        ref={panel}
        tabIndex={-1}
        style={dy ? { transform: `translateY(${dy}px)` } : undefined}
        className={cn(
          "glass-strong animate-pop relative flex max-h-[92dvh] w-full flex-col rounded-t-[28px] outline-none sm:max-h-[min(88dvh,900px)] sm:max-w-lg sm:rounded-[28px]",
          !dragging && "transition-transform duration-200 ease-out",
          className,
        )}
      >
        <div
          className="shrink-0 cursor-grab touch-none px-5 pt-3 sm:cursor-auto sm:touch-auto sm:pt-5"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/25 sm:hidden" />
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="min-w-0 truncate text-lg font-bold">{title}</h2>
            <button
              onClick={onClose}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/8 transition active:scale-90 hover:bg-white/15"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}
