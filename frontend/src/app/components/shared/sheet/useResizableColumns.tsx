"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const MIN = 60;

interface Layout { widths: Record<string, number>; }

const keyFor = (k: string) => `sheet-cols:${k}`;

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
  columnIds: string[];
  defaultWidths?: Record<string, number>;
}

/**
 * Persistent per-column width management for read-only HTML tables.
 *
 * Wire-up per table:
 *   const cols = useResizableColumns({ storageKey: "my-table", columnIds: ["a", "b", "c"] });
 *   <table>
 *     <colgroup>{cols.Colgroup}</colgroup>
 *     <thead><tr>
 *       <th className="relative">A<div {...cols.getHandleProps("a")} className="..." /></th>
 *       …
 *     </tr></thead>
 *     …
 *   </table>
 */
export function useResizableColumns({ storageKey, columnIds, defaultWidths = {} }: Options) {
  const [widths, setWidths] = useState<Record<string, number>>(() => ({ ...defaultWidths }));

  useEffect(() => {
    const persisted = load(storageKey);
    if (persisted?.widths) {
      setWidths((prev) => ({ ...prev, ...persisted.widths }));
    }
  }, [storageKey]);

  useEffect(() => {
    save(storageKey, { widths });
  }, [storageKey, widths]);

  const dragging = useRef<{ id: string; startX: number; startW: number } | null>(null);

  const onPointerMove = useCallback((e: PointerEvent) => {
    if (!dragging.current) return;
    const { id, startX, startW } = dragging.current;
    setWidths((w) => ({ ...w, [id]: Math.max(MIN, startW + (e.clientX - startX)) }));
  }, []);

  const onPointerUp = useCallback(() => {
    dragging.current = null;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
  }, [onPointerMove]);

  const getHandleProps = useCallback((colId: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragging.current = { id: colId, startX: e.clientX, startW: widths[colId] ?? defaultWidths[colId] ?? 140 };
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
    },
  }), [widths, defaultWidths, onPointerMove, onPointerUp]);

  // Render-as-children: caller drops {Colgroup} directly inside <table>.
  const Colgroup = (
    <>
      {columnIds.map((id) => (
        <col key={id} style={{ width: widths[id] ?? defaultWidths[id] ?? undefined }} />
      ))}
    </>
  );

  return { widths, Colgroup, getHandleProps };
}
