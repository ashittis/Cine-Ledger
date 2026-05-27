"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const MIN = 24;

interface Layout { heights: Record<string, number>; }

const keyFor = (k: string) => `sheet-rows:${k}`;

function load(key: string): Layout | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(keyFor(key));
    return raw ? (JSON.parse(raw) as Layout) : null;
  } catch { return null; }
}

function save(key: string, layout: Layout) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(keyFor(key), JSON.stringify(layout)); } catch { /* ignore */ }
}

interface Options {
  storageKey: string;
  defaultHeight?: number;
}

/**
 * Persistent per-row height management for any table/grid.
 *
 *   const rows = useResizableRows({ storageKey: "my-table", defaultHeight: 32 });
 *   <tr {...rows.getRowProps(rowId)}>
 *     <td className="relative">…
 *       <div {...rows.getHandleProps(rowId)} className="absolute left-0 right-0 bottom-0 h-1 cursor-row-resize hover:bg-emerald-600/40" />
 *     </td>
 *     …
 *   </tr>
 */
export function useResizableRows({ storageKey, defaultHeight = 32 }: Options) {
  const [heights, setHeights] = useState<Record<string, number>>({});

  useEffect(() => {
    const persisted = load(storageKey);
    if (persisted?.heights) setHeights(persisted.heights);
  }, [storageKey]);

  useEffect(() => {
    save(storageKey, { heights });
  }, [storageKey, heights]);

  const dragging = useRef<{ id: string; startY: number; startH: number } | null>(null);

  const onPointerMove = useCallback((e: PointerEvent) => {
    if (!dragging.current) return;
    const { id, startY, startH } = dragging.current;
    setHeights((h) => ({ ...h, [id]: Math.max(MIN, startH + (e.clientY - startY)) }));
  }, []);

  const onPointerUp = useCallback(() => {
    dragging.current = null;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
  }, [onPointerMove]);

  const getRowProps = useCallback((rowId: string | number) => {
    const id = String(rowId);
    const h = heights[id];
    return { style: h ? { height: h } : undefined };
  }, [heights]);

  const getHandleProps = useCallback((rowId: string | number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const id = String(rowId);
      // Use the parent row's actual rendered height as the starting point
      // when no override exists yet (so first drag picks up cleanly).
      let startH = heights[id];
      if (!startH) {
        const tr = (e.currentTarget as HTMLElement).closest("tr");
        startH = tr?.getBoundingClientRect().height ?? defaultHeight;
      }
      dragging.current = { id, startY: e.clientY, startH };
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
    },
  }), [heights, defaultHeight, onPointerMove, onPointerUp]);

  return { heights, getRowProps, getHandleProps };
}
