"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";

const MIN = 0.5;
const MAX = 2;
const STEP = 0.1;

const storageKeyFor = (key: string) => `sheet-zoom:${key}`;

function loadZoom(key: string): number {
  if (typeof window === "undefined") return 1;
  try {
    const raw = window.localStorage.getItem(storageKeyFor(key));
    if (!raw) return 1;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= MIN && n <= MAX) return n;
  } catch { /* ignore */ }
  return 1;
}

function saveZoom(key: string, value: number) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(storageKeyFor(key), String(value)); } catch { /* ignore */ }
}

function clamp(n: number) {
  return Math.min(MAX, Math.max(MIN, Math.round(n * 100) / 100));
}

interface Props {
  storageKey: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Wraps any sheet/table content with zoom controls.
 *
 * - Floating bottom-right toolbar: − / pct / reset / +.
 * - Keyboard shortcuts when the viewport is hovered or focused:
 *   Ctrl/Cmd + = zoom in · Ctrl/Cmd + − zoom out · Ctrl/Cmd + 0 reset.
 * - Zoom level persists per storageKey via localStorage.
 *
 * Implementation: CSS transform: scale(zoom) on an inner wrapper, with
 * width compensation so horizontal scrollbars still cover the rightmost
 * column at any zoom level.
 */
export function SheetViewport({ storageKey, children, className }: Props) {
  const [zoom, setZoom] = useState<number>(1);
  const [hovered, setHovered] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  // Hydrate from localStorage on mount (avoids SSR mismatch).
  useEffect(() => { setZoom(loadZoom(storageKey)); }, [storageKey]);

  const apply = useCallback((next: number) => {
    const c = clamp(next);
    setZoom(c);
    saveZoom(storageKey, c);
  }, [storageKey]);

  // Keyboard shortcuts — only fire when the user is interacting with this
  // viewport (focused or hovered) so we don't capture global Ctrl+= globally.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const node = wrapperRef.current;
    if (!node) return;

    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const focused = node.contains(document.activeElement);
      if (!hovered && !focused) return;
      if (e.key === "=" || e.key === "+") {
        e.preventDefault(); apply(zoom + STEP);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault(); apply(zoom - STEP);
      } else if (e.key === "0") {
        e.preventDefault(); apply(1);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [zoom, apply, hovered]);

  // Ctrl + mouse-wheel zoom (Excel / Google Sheets style). Trackpad pinch
  // gestures also surface here as wheel events with ctrlKey set.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const node = wrapperRef.current;
    if (!node) return;

    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      // deltaY < 0 means scroll up → zoom in. Step scales with deltaY size
      // so trackpad pinches feel smooth and mouse-wheel clicks feel discrete.
      const delta = -e.deltaY;
      const factor = Math.min(0.25, Math.max(-0.25, delta * 0.0015));
      apply(zoom + factor);
    };
    // passive: false is required so preventDefault() actually stops browser zoom.
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [zoom, apply]);

  const pct = Math.round(zoom * 100);
  const innerStyle: React.CSSProperties = {
    transform: `scale(${zoom})`,
    transformOrigin: "top left",
    width: `${100 / zoom}%`,
    height: `${100 / zoom}%`,
    // display:flex is required so the EditableSheet inside this wrapper
    // can use `flex-1 min-h-0` to constrain its scroll container — without
    // it, the inner `overflow-auto` table renders at full content height
    // and the sticky <thead> loses its scrolling ancestor (the whole page
    // ends up scrolling instead).
    display: "flex",
    flexDirection: "column",
  };

  return (
    <div
      ref={wrapperRef}
      className={`relative h-full w-full ${className ?? ""}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div style={innerStyle}>{children}</div>

      {/* Toolbar is `fixed` (anchored to the browser viewport) so it always
          sits in the same screen corner regardless of how the sheet is
          scrolled. Only rendered when the cursor is over this viewport so
          multiple sheets on the same page don't show competing toolbars. */}
      {hovered && (
      <div className="fixed bottom-4 left-4 z-50 flex items-center gap-1 rounded-md border border-border bg-card/95 px-1 py-0.5 shadow-md backdrop-blur-sm text-[11px] text-foreground/80">
        <button
          type="button"
          onClick={() => apply(zoom - STEP)}
          disabled={zoom <= MIN + 1e-9}
          className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-40 disabled:pointer-events-none"
          title="Zoom out (Ctrl + −)"
        >
          <Minus size={12} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          onClick={() => apply(1)}
          className="min-w-[44px] h-6 px-1 inline-flex items-center justify-center rounded hover:bg-secondary font-mono tabular-nums"
          title="Reset zoom (Ctrl + 0)"
        >
          {pct}%
        </button>
        <button
          type="button"
          onClick={() => apply(1)}
          className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary"
          title="Reset zoom"
        >
          <RotateCcw size={11} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          onClick={() => apply(zoom + STEP)}
          disabled={zoom >= MAX - 1e-9}
          className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-40 disabled:pointer-events-none"
          title="Zoom in (Ctrl + =)"
        >
          <Plus size={12} strokeWidth={1.8} />
        </button>
      </div>
      )}
    </div>
  );
}
