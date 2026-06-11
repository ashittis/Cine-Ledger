"use client";

// Lightweight custom editable spreadsheet (replaces AG Grid).
// Excel-like interactions:
//   - column resize / reorder
//   - optional row reorder
//   - optional section grouping
//   - per-surface layout persistence (localStorage)
//   - row-number gutter + column-letter header
//   - keyboard navigation (Enter/Shift+Enter/Tab/Shift+Tab, F2, Esc)
//   - active-cell + range selection (Shift+click, drag-fill handle)
//   - Ctrl+D fill-down, Ctrl+C/X/V (TSV), Ctrl+Z/Y undo/redo
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ChevronDown, GripVertical } from "lucide-react";
import { evaluate as evalFormula } from "@/app/lib/formula";
import { formatDate as formatSheetDate } from "@/app/lib/formatters";
import { SheetViewport } from "@/app/components/shared/sheet/SheetViewport";
import { useResizableRows } from "@/app/components/shared/sheet/useResizableRows";

/** Indian comma-formatted number (en-IN locale, no currency symbol).
 * e.g. 1000000 → "10,00,000"; 10000.5 → "10,000.5" */
function fmtIndian(v: number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(v);
}

export interface SheetHandle {
  /** Focus the cell at (rowKey, fieldKey) — used by consumers to jump the user to a problem cell. */
  focusCell: (rowKey: string | number, fieldKey: string) => void;
}

export type ColType = "text" | "number" | "select" | "computed" | "action" | "date";

export interface SheetColumn<R> {
  key: string;
  header: string;
  width?: number;
  type: ColType;
  placeholder?: string;
  numeric?: boolean;
  /** When true the cell renders with Indian comma formatting (e.g. 10,00,000)
   * while idle; switches to a plain number on focus so the user can edit
   * without fighting the formatter. Has no effect on non-number columns. */
  money?: boolean;
  options?: (row: R) => (string | number)[];
  locked?: (row: R) => boolean;
  compute?: (row: R) => number | null;
  /** Column-wide Excel-style formula (e.g. "=I*18%"). When set on a "computed"
   * column we evaluate it per row; bare column letters resolve to that row's
   * value at the matching column. */
  formula?: string;
  format?: (v: number | null) => React.ReactNode;
  cellClass?: string | ((row: R) => string);
  render?: (row: R, rowIndex?: number) => React.ReactNode;
  /** Override the default edit control. Used by `select` columns that want a
   * richer dropdown (e.g. the project-scoped taxonomy picker). The render fn
   * is responsible for calling `onChange(next)` to persist the value. */
  renderEdit?: (
    row: R,
    value: unknown,
    onChange: (next: unknown) => void,
  ) => React.ReactNode;
}

interface Props<R> {
  columns: SheetColumn<R>[];
  rows: R[];
  rowKey: (r: R) => string | number;
  onCellChange: (key: string | number, field: string, value: unknown) => void;
  storageKey?: string;
  rowsReorderable?: boolean;
  onRowsReorder?: (next: R[]) => void;
  sectionOf?: (row: R) => string | null;
  /** View-only mode: no cell is editable and all keyboard/paste/fill/delete
   * mutations are suppressed (copy + selection stay enabled). Used to give
   * non-editing roles (CEO, Financial Controller, …) a locked read-only grid. */
  readOnly?: boolean;
}

// `widthOverrides` holds ONLY columns the user has dragged to resize — never
// the code defaults. That way a column's default width (col.width) always wins
// until the user overrides it, so changing a default in code takes effect for
// everyone immediately (no storageKey bump needed). The `-v2` prefix is a
// one-time reset to drop the old format that persisted every width.
interface Layout { widthOverrides: Record<string, number>; order: string[]; }

function loadLayout(key: string | undefined): Layout | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`sheet-layout-v2:${key}`);
    return raw ? (JSON.parse(raw) as Layout) : null;
  } catch { return null; }
}
function saveLayout(key: string | undefined, layout: Layout) {
  if (!key || typeof window === "undefined") return;
  try { window.localStorage.setItem(`sheet-layout-v2:${key}`, JSON.stringify(layout)); } catch {}
}

function colLetter(n: number): string {
  // 0 → A, 25 → Z, 26 → AA, …
  let s = "", i = n;
  do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1; } while (i >= 0);
  return s;
}

function letterToIdx(s: string): number {
  let n = 0;
  for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Read a raw cell value, transparently following the "extra:<key>" prefix
 * into row.extra. Anything else is a flat property lookup. */
function readCell(row: any, key: string): unknown {
  if (key.startsWith("extra:")) {
    const k = key.slice(6);
    return row?.extra && typeof row.extra === "object" ? row.extra[k] : undefined;
  }
  return row?.[key];
}

interface ActiveCell { ri: number; ci: number; }
interface CellRange { r0: number; c0: number; r1: number; c1: number; }
interface HistoryOp<R> { rowKey: ReturnType<Props<R>["rowKey"]>; field: string; before: unknown; after: unknown; }

const inRange = (ri: number, ci: number, r?: CellRange | null) =>
  !!r && ri >= Math.min(r.r0, r.r1) && ri <= Math.max(r.r0, r.r1)
       && ci >= Math.min(r.c0, r.c1) && ci <= Math.max(r.c0, r.c1);

function EditableSheetInner<R extends Record<string, any>>(
  {
    columns, rows, rowKey, onCellChange,
    storageKey, rowsReorderable, onRowsReorder, sectionOf, readOnly,
  }: Props<R>,
  ref: React.ForwardedRef<SheetHandle>,
) {
  const defaultOrder = useMemo(() => columns.map((c) => c.key), [columns]);

  const [order, setOrder] = useState<string[]>(defaultOrder);
  // Only user-dragged widths; everything else falls back to the column default.
  const [widths, setWidths] = useState<Record<string, number>>({});

  // Hydrate persisted layout once per storageKey.
  useEffect(() => {
    const saved = loadLayout(storageKey);
    if (!saved) { setOrder(defaultOrder); setWidths({}); return; }
    const known = new Set(defaultOrder);
    const restored = (saved.order ?? []).filter((k) => known.has(k));
    for (const k of defaultOrder) if (!restored.includes(k)) restored.push(k);
    setOrder(restored);
    setWidths(saved.widthOverrides ?? {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey) return;
    const t = setTimeout(() => saveLayout(storageKey, { widthOverrides: widths, order }), 200);
    return () => clearTimeout(t);
  }, [widths, order, storageKey]);

  const orderedColumns = useMemo(() => {
    const map = new Map(columns.map((c) => [c.key, c]));
    return order.map((k) => map.get(k)).filter((c): c is SheetColumn<R> => !!c);
  }, [columns, order]);

  // ── Active cell + selection ────────────────────────────────────────────
  const [active, setActive] = useState<ActiveCell | null>(null);
  const [range, setRange] = useState<CellRange | null>(null);
  // Raw text being typed in a numeric cell. The model stores a Number, but a
  // controlled value would drop an in-progress trailing "." (Number("1.")===1),
  // making decimals untypeable — so while a numeric cell is focused we show its
  // raw keystrokes and only fall back to the canonical number on blur.
  const [numDraft, setNumDraft] = useState<{ key: string; raw: string } | null>(null);
  const dragSelect = useRef<ActiveCell | null>(null); // anchor for drag
  const fillFrom = useRef<ActiveCell | null>(null);   // anchor for drag-fill
  const fillRange = useRef<CellRange | null>(null);

  const cellRefs = useRef<Record<string, HTMLElement | null>>({});
  const cellKey = (ri: number, ci: number) => `${ri}:${ci}`;

  // Re-anchor the active cell + range to row keys whenever the rows array
  // changes (e.g. realtime insert / delete / reorder by another user). We
  // track the active row's key in a ref and remap `ri` after each render.
  const activeRowKeyRef = useRef<string | number | null>(null);
  const rangeRowKeysRef = useRef<{ k0: string | number; k1: string | number } | null>(null);
  useEffect(() => {
    if (!active) { activeRowKeyRef.current = null; return; }
    const currentKey = rows[active.ri] ? rowKey(rows[active.ri]) : null;
    if (currentKey != null) activeRowKeyRef.current = currentKey;
  }, [active, rows, rowKey]);
  useEffect(() => {
    if (!range) { rangeRowKeysRef.current = null; return; }
    const k0 = rows[range.r0] ? rowKey(rows[range.r0]) : null;
    const k1 = rows[range.r1] ? rowKey(rows[range.r1]) : null;
    if (k0 != null && k1 != null) rangeRowKeysRef.current = { k0, k1 };
  }, [range, rows, rowKey]);
  // When rows are reshuffled by a remote update, snap active/range back to
  // their key-anchored positions.
  useEffect(() => {
    if (active && activeRowKeyRef.current != null) {
      const ni = rows.findIndex((r) => rowKey(r) === activeRowKeyRef.current);
      if (ni < 0) { setActive(null); }
      else if (ni !== active.ri) { setActive({ ri: ni, ci: active.ci }); }
    }
    if (range && rangeRowKeysRef.current) {
      const r0 = rows.findIndex((r) => rowKey(r) === rangeRowKeysRef.current!.k0);
      const r1 = rows.findIndex((r) => rowKey(r) === rangeRowKeysRef.current!.k1);
      if (r0 < 0 || r1 < 0) { setRange(null); }
      else if (r0 !== range.r0 || r1 !== range.r1) {
        setRange({ r0, c0: range.c0, r1, c1: range.c1 });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const isEditableCell = useCallback((ri: number, ci: number) => {
    if (readOnly) return false;
    const r = rows[ri]; const c = orderedColumns[ci];
    if (!r || !c) return false;
    if (c.type === "computed" || c.type === "action") return false;
    if (c.locked?.(r)) return false;
    return true;
  }, [rows, orderedColumns, readOnly]);

  const focusCell = useCallback((ri: number, ci: number) => {
    const key = cellKey(ri, ci);
    const el = cellRefs.current[key];
    if (el) { el.focus(); if (el instanceof HTMLInputElement) el.select(); }
    setActive({ ri, ci });
    setRange({ r0: ri, c0: ci, r1: ri, c1: ci });
  }, []);

  // Imperative API for consumers (e.g. jump to a missing required cell).
  useImperativeHandle(ref, () => ({
    focusCell: (rk, fieldKey) => {
      const ri = rows.findIndex((r) => rowKey(r) === rk);
      const ci = orderedColumns.findIndex((c) => c.key === fieldKey);
      if (ri >= 0 && ci >= 0) focusCell(ri, ci);
    },
  }), [rows, orderedColumns, rowKey, focusCell]);

  // ── Undo / redo (single-cell, scoped to component lifetime) ──────────
  const history = useRef<HistoryOp<R>[]>([]);
  const histPtr = useRef(0); // points one past last applied op

  const recordChange = useCallback((rk: ReturnType<Props<R>["rowKey"]>, field: string, before: unknown, after: unknown) => {
    history.current = history.current.slice(0, histPtr.current);
    history.current.push({ rowKey: rk, field, before, after });
    histPtr.current = history.current.length;
  }, []);

  const wrappedCellChange = useCallback((rk: ReturnType<Props<R>["rowKey"]>, field: string, value: unknown) => {
    // View-only grid: swallow every mutation (inline edit, paste, fill-down,
    // drag-fill, delete-key all funnel through here).
    if (readOnly) return;
    // Look up "before" from the current rows so undo can restore it.
    const r = rows.find((x) => rowKey(x) === rk);
    const before = r ? (r as any)[field] : undefined;
    recordChange(rk, field, before, value);
    onCellChange(rk, field, value);
  }, [rows, rowKey, onCellChange, recordChange, readOnly]);

  const undo = useCallback(() => {
    if (histPtr.current === 0) return;
    histPtr.current -= 1;
    const op = history.current[histPtr.current];
    onCellChange(op.rowKey, op.field, op.before);
  }, [onCellChange]);

  const redo = useCallback(() => {
    if (histPtr.current >= history.current.length) return;
    const op = history.current[histPtr.current];
    histPtr.current += 1;
    onCellChange(op.rowKey, op.field, op.after);
  }, [onCellChange]);

  // ── Cell value coercion / display ─────────────────────────────────────
  const coerce = (col: SheetColumn<R>, raw: string): unknown => {
    if (col.type === "number") return raw === "" ? null : Number(raw);
    if (col.type === "select" && col.numeric) return Number(raw);
    return raw;
  };

  // Numeric value at a given (rowIdx, colIdx) — used by formula resolver.
  // Mutually recursive with makeRowResolver via closure; safe because the
  // closures only run after both consts are initialised.
  function cellValueAt(ri: number, ci: number): number | null {
    const row = rows[ri]; const col = orderedColumns[ci];
    if (!row || !col) return null;
    if (col.type === "computed") {
      if (col.formula) {
        const r = evalFormula(col.formula, makeRowResolver(ri));
        return r.value;
      }
      return col.compute?.(row) ?? null;
    }
    const v = readCell(row, col.key);
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  // Build a CellResolver bound to a specific row index. Bare column letters
  // ("I") resolve to that row; full refs ("A5") resolve absolutely.
  function makeRowResolver(ri: number) {
    return (ref: string): number | null => {
      const m = ref.match(/^([A-Z]+)([0-9]+)?$/);
      if (!m) return null;
      const ci = letterToIdx(m[1]);
      const rowIdx = m[2] ? parseInt(m[2], 10) - 1 : ri;
      return cellValueAt(rowIdx, ci);
    };
  }

  // Clipboard-safe stringifier — format() now returns ReactNode, so we use raw
  // values (or formula errors) for copy/paste rather than the rich display.
  const cellDisplay = (col: SheetColumn<R>, row: R, ri: number): string => {
    if (col.type === "computed") {
      if (col.formula) {
        const r = evalFormula(col.formula, makeRowResolver(ri));
        if (r.error) return r.error;
        return r.value === null ? "" : String(r.value);
      }
      const v = col.compute?.(row) ?? null;
      return v === null ? "" : String(v);
    }
    const v = readCell(row, col.key);
    return v === null || v === undefined ? "" : String(v);
  };

  // ── Fill-down ──────────────────────────────────────────────────────────
  const fillDown = useCallback(() => {
    if (!active) return;
    const col = orderedColumns[active.ci];
    if (!col || col.type === "computed" || col.type === "action") return;
    const srcRow = rows[active.ri];
    if (!srcRow) return;
    const srcVal = readCell(srcRow, col.key);
    const r0 = active.ri;
    const r1 = range ? Math.max(range.r0, range.r1) : rows.length - 1;
    for (let ri = r0 + 1; ri <= r1; ri++) {
      const row = rows[ri];
      if (!row || col.locked?.(row)) continue;
      wrappedCellChange(rowKey(row), col.key, srcVal);
    }
  }, [active, range, rows, orderedColumns, rowKey, wrappedCellChange]);

  // ── Range copy / paste (TSV) ───────────────────────────────────────────
  const copyRange = useCallback(async () => {
    if (!range) return;
    const r0 = Math.min(range.r0, range.r1), r1 = Math.max(range.r0, range.r1);
    const c0 = Math.min(range.c0, range.c1), c1 = Math.max(range.c0, range.c1);
    const lines: string[] = [];
    for (let ri = r0; ri <= r1; ri++) {
      const cells: string[] = [];
      for (let ci = c0; ci <= c1; ci++) {
        const col = orderedColumns[ci];
        const row = rows[ri];
        if (!col || !row) { cells.push(""); continue; }
        cells.push(cellDisplay(col, row, ri));
      }
      lines.push(cells.join("\t"));
    }
    try { await navigator.clipboard.writeText(lines.join("\n")); } catch {}
  }, [range, rows, orderedColumns]);

  const pasteAtActive = useCallback(async (text: string) => {
    if (!active) return;
    const matrix = text.replace(/\r/g, "").split("\n").map((l) => l.split("\t"));
    if (matrix.length === 1 && matrix[0].length === 1 && matrix[0][0] === "") return;
    for (let ri = 0; ri < matrix.length; ri++) {
      const row = rows[active.ri + ri];
      if (!row) break;
      for (let ci = 0; ci < matrix[ri].length; ci++) {
        const col = orderedColumns[active.ci + ci];
        if (!col || col.type === "computed" || col.type === "action") continue;
        if (col.locked?.(row)) continue;
        const raw = matrix[ri][ci];
        wrappedCellChange(rowKey(row), col.key, coerce(col, raw));
      }
    }
  }, [active, rows, orderedColumns, rowKey, wrappedCellChange]);

  // ── Drag-fill (Phase B) ────────────────────────────────────────────────
  const startDragFill = (ri: number, ci: number) => (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault();
    fillFrom.current = { ri, ci };
    fillRange.current = { r0: ri, c0: ci, r1: ri, c1: ci };
    setRange({ r0: ri, c0: ci, r1: ri, c1: ci });
    document.addEventListener("pointermove", onFillMove);
    document.addEventListener("pointerup", onFillEnd, { once: true });
  };
  const onFillMove = (e: PointerEvent) => {
    if (!fillFrom.current) return;
    const target = (e.target as HTMLElement | null)?.closest("[data-cell]") as HTMLElement | null;
    if (!target) return;
    const ri = Number(target.getAttribute("data-ri"));
    if (Number.isNaN(ri)) return;
    fillRange.current = { r0: fillFrom.current.ri, c0: fillFrom.current.ci, r1: ri, c1: fillFrom.current.ci };
    setRange(fillRange.current);
  };
  const onFillEnd = () => {
    document.removeEventListener("pointermove", onFillMove);
    const f = fillFrom.current, r = fillRange.current;
    fillFrom.current = null;
    if (!f || !r) return;
    const col = orderedColumns[f.ci];
    if (!col || col.type === "computed" || col.type === "action") return;
    const srcVal = rows[f.ri] ? readCell(rows[f.ri], col.key) : undefined;
    const lo = Math.min(r.r0, r.r1), hi = Math.max(r.r0, r.r1);
    for (let ri = lo; ri <= hi; ri++) {
      if (ri === f.ri) continue;
      const row = rows[ri]; if (!row) continue;
      if (col.locked?.(row)) continue;
      wrappedCellChange(rowKey(row), col.key, srcVal);
    }
  };

  // ── Per-row height resize (Excel-style drag) ──────────────────────────
  const rowResize = useResizableRows({ storageKey: storageKey ?? "default", defaultHeight: 32 });

  // ── Resize / reorder (header drag handles) ─────────────────────────────
  // Column resize uses window-level pointer listeners (stable refs so add/remove
  // pair up across the re-renders setWidths triggers). It must NOT rely on the
  // native HTML5 drag of the header (that's column reorder) — see the guard in
  // onHeaderDragStart, which cancels reorder while a resize is in flight.
  const dragCol = useRef<{ key: string; startX: number; startW: number } | null>(null);
  // While the cursor is over a column's resize strip we turn OFF that header's
  // native reorder drag, so a drag on the edge always resizes (never reorders).
  const [resizeHoverKey, setResizeHoverKey] = useState<string | null>(null);
  // Classic mouse-drag column resize: mousedown on the edge strip, then track
  // mousemove/up on the document so the drag keeps working even when the cursor
  // races past the (thin) handle.
  const onResizeMove = useCallback((e: MouseEvent) => {
    if (!dragCol.current) return;
    const { key, startX, startW } = dragCol.current;
    setWidths((w) => ({ ...w, [key]: Math.max(60, startW + (e.clientX - startX)) }));
  }, []);
  const endResize = useCallback(() => {
    dragCol.current = null;
    document.removeEventListener("mousemove", onResizeMove);
    document.removeEventListener("mouseup", endResize);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, [onResizeMove]);
  const startResize = useCallback((key: string, startX: number, startW: number) => {
    dragCol.current = { key, startX, startW };
    document.addEventListener("mousemove", onResizeMove);
    document.addEventListener("mouseup", endResize);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, [onResizeMove, endResize]);

  const dragColKey = useRef<string | null>(null);
  const onHeaderDragStart = (key: string) => (e: React.DragEvent) => {
    // A column resize was started on this header's handle — don't let the
    // native reorder drag hijack the pointer stream (that's the resize bug).
    if (dragCol.current) { e.preventDefault(); return; }
    dragColKey.current = key; e.dataTransfer.effectAllowed = "move";
  };
  const onHeaderDragOver = (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };
  const onHeaderDrop = (targetKey: string) => (e: React.DragEvent) => {
    e.preventDefault();
    const src = dragColKey.current; dragColKey.current = null;
    if (!src || src === targetKey) return;
    setOrder((curr) => {
      const next = [...curr];
      const si = next.indexOf(src); const ti = next.indexOf(targetKey);
      if (si < 0 || ti < 0) return curr;
      next.splice(si, 1); next.splice(ti, 0, src);
      return next;
    });
  };

  const dragRowKey = useRef<string | number | null>(null);
  const canRowReorder = !!rowsReorderable && !sectionOf;
  const onRowDragStart = (k: string | number) => (e: React.DragEvent) => {
    if (!canRowReorder) return;
    dragRowKey.current = k; e.dataTransfer.effectAllowed = "move";
  };
  const onRowDragOver = (e: React.DragEvent) => { if (canRowReorder) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } };
  const onRowDrop = (targetK: string | number) => (e: React.DragEvent) => {
    if (!canRowReorder) return;
    e.preventDefault();
    const src = dragRowKey.current; dragRowKey.current = null;
    if (src === null || src === targetK) return;
    const next = [...rows];
    const si = next.findIndex((r) => rowKey(r) === src);
    const ti = next.findIndex((r) => rowKey(r) === targetK);
    if (si < 0 || ti < 0) return;
    const [moved] = next.splice(si, 1);
    next.splice(ti, 0, moved);
    onRowsReorder?.(next);
  };

  // ── Key bindings on the table wrapper ─────────────────────────────────
  const onKeyDown = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") {
      e.preventDefault(); undo(); return;
    }
    if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) {
      e.preventDefault(); redo(); return;
    }
    if ((e.ctrlKey || e.metaKey) && k === "d") {
      e.preventDefault(); fillDown(); return;
    }
    if ((e.ctrlKey || e.metaKey) && k === "c") {
      // If the user has highlighted text inside an input let the browser handle it.
      const sel = typeof window !== "undefined" ? window.getSelection?.() : null;
      if (sel && sel.toString()) return;
      e.preventDefault(); void copyRange(); return;
    }
    if ((e.ctrlKey || e.metaKey) && k === "v") {
      if (!active) return;
      e.preventDefault();
      navigator.clipboard.readText().then((t) => void pasteAtActive(t)).catch(() => {});
      return;
    }
    if (k === "enter" && active) {
      e.preventDefault();
      const next = e.shiftKey ? active.ri - 1 : active.ri + 1;
      if (next >= 0 && next < rows.length) focusCell(next, active.ci);
      return;
    }
    if (k === "escape" && active) {
      (cellRefs.current[cellKey(active.ri, active.ci)] as HTMLElement | null)?.blur();
      return;
    }

    // Arrow navigation. Inside a text/number <input> we only steal arrow keys
    // when the caret is at the edge so typing/selection still works naturally.
    // <select> elements get full navigation (their native arrow behaviour
    // would otherwise cycle options).
    if (active && (k === "arrowup" || k === "arrowdown" || k === "arrowleft" || k === "arrowright")) {
      const tgt = e.target as HTMLElement;
      const inInput = tgt instanceof HTMLInputElement;
      const inSelect = tgt instanceof HTMLSelectElement;
      if (inInput) {
        const start = (tgt as HTMLInputElement).selectionStart ?? 0;
        const end = (tgt as HTMLInputElement).selectionEnd ?? 0;
        const len = (tgt as HTMLInputElement).value.length;
        // Allow native caret behaviour unless we're at an edge in the matching direction.
        if (k === "arrowleft" && !(start === 0 && end === 0)) return;
        if (k === "arrowright" && !(start === len && end === len)) return;
        // For up/down we always navigate — single-line inputs have no rows.
      }
      let dr = 0, dc = 0;
      if (k === "arrowup") dr = -1;
      else if (k === "arrowdown") dr = 1;
      else if (k === "arrowleft") dc = -1;
      else if (k === "arrowright") dc = 1;
      const nr = Math.max(0, Math.min(rows.length - 1, active.ri + dr));
      const nc = Math.max(0, Math.min(orderedColumns.length - 1, active.ci + dc));
      if (nr !== active.ri || nc !== active.ci) {
        e.preventDefault();
        // Skip native select navigation by blurring then refocusing the next cell.
        if (inSelect) (tgt as HTMLSelectElement).blur();
        focusCell(nr, nc);
      }
      return;
    }

    // Tab navigation across cells (Shift+Tab reverses).
    if (k === "tab" && active) {
      e.preventDefault();
      const dir = e.shiftKey ? -1 : 1;
      let nc = active.ci + dir;
      let nr = active.ri;
      if (nc < 0) { nc = orderedColumns.length - 1; nr -= 1; }
      else if (nc >= orderedColumns.length) { nc = 0; nr += 1; }
      if (nr >= 0 && nr < rows.length) focusCell(nr, nc);
      return;
    }
  };

  // ── Render ────────────────────────────────────────────────────────────
  const headerLeftWidth = 44; // row-number column width

  // ── Formula bar state ─────────────────────────────────────────────────
  const activeCol = active ? orderedColumns[active.ci] : null;
  const activeRow = active ? rows[active.ri] : null;
  const activeAddr = active ? `${colLetter(active.ci)}${active.ri + 1}` : "";
  const activeRawValue = (() => {
    if (!active || !activeCol || !activeRow) return "";
    if (activeCol.type === "computed") {
      if (activeCol.formula) return activeCol.formula;
      const v = activeCol.compute?.(activeRow) ?? null;
      return v === null ? "" : String(v);
    }
    const v = readCell(activeRow, activeCol.key);
    return v === null || v === undefined ? "" : String(v);
  })();
  const activeEditable = active ? isEditableCell(active.ri, active.ci) : false;
  const [barValue, setBarValue] = useState("");
  const [barEditing, setBarEditing] = useState(false);
  useEffect(() => { if (!barEditing) setBarValue(activeRawValue); }, [activeRawValue, barEditing]);
  const commitBar = () => {
    if (!active || !activeCol || !activeRow || !activeEditable) { setBarEditing(false); return; }
    const k = rowKey(activeRow);
    if (activeCol.type === "number") {
      wrappedCellChange(k, activeCol.key, barValue === "" ? null : Number(barValue));
    } else if (activeCol.type === "select" && activeCol.numeric) {
      wrappedCellChange(k, activeCol.key, Number(barValue));
    } else {
      wrappedCellChange(k, activeCol.key, barValue);
    }
    setBarEditing(false);
  };

  return (
    <SheetViewport storageKey={storageKey ?? "default"}>
    <div className="flex flex-col flex-1 min-h-0 bg-card">
      {/* Formula bar */}
      <div className="flex items-stretch gap-2 border-b border-border bg-secondary/40 px-2 py-1.5 text-[12px]">
        <div className="flex items-center justify-center min-w-[64px] px-2 h-7 border border-border rounded bg-card font-mono tabular-nums text-[11px] text-muted-foreground">
          {activeAddr || "—"}
        </div>
        <div className="flex items-center px-2 text-muted-foreground italic">fx</div>
        <input
          className="flex-1 h-7 px-2 border border-border rounded bg-card outline-none focus:ring-2 focus:ring-primary/30 disabled:bg-secondary disabled:text-muted-foreground text-[12px]"
          placeholder={active ? "" : "Select a cell"}
          disabled={!active || !activeEditable}
          value={barValue}
          onFocus={() => setBarEditing(true)}
          onChange={(e) => { setBarValue(e.target.value); setBarEditing(true); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commitBar(); }
            else if (e.key === "Escape") { setBarEditing(false); setBarValue(activeRawValue); (e.currentTarget as HTMLInputElement).blur(); }
          }}
          onBlur={commitBar}
        />
      </div>

    <div
      className="flex-1 min-h-0 overflow-auto"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <table
        className="text-sm border-collapse"
        style={{
          // table-layout:fixed makes the <col> widths authoritative (auto layout
          // treats them as mere hints and overrides them by content — which is
          // why columns wouldn't widen or resize). Width = exact sum of all
          // columns so each renders at its set width and the sheet scrolls.
          tableLayout: "fixed",
          width:
            headerLeftWidth + (canRowReorder ? 32 : 0) +
            orderedColumns.reduce((s, c) => s + (widths[c.key] ?? c.width ?? 140), 0),
          minWidth: "100%",
        }}
      >
        <colgroup>
          <col style={{ width: headerLeftWidth }} />
          {canRowReorder && <col style={{ width: 32 }} />}
          {orderedColumns.map((c) => (
            <col key={c.key} style={{ width: widths[c.key] ?? c.width ?? 140 }} />
          ))}
        </colgroup>
        {/* Excel-style column-letter header */}
        <thead className="sticky top-0 z-20">
          {/* Column-letter row — darker green chrome (A, B, C…) */}
          <tr className="bg-emerald-100 border-b border-emerald-200 text-[10px] text-emerald-900 select-none">
            <th className="sticky left-0 bg-emerald-100 border-r border-emerald-200 w-10" />
            {canRowReorder && <th className="bg-emerald-100 border-r border-emerald-200" />}
            {orderedColumns.map((c, i) => (
              <th key={c.key}
                onClick={() => {
                  setRange({ r0: 0, c0: i, r1: rows.length - 1, c1: i });
                  setActive({ ri: 0, ci: i });
                }}
                className={`text-center px-1 py-0.5 font-semibold border-r border-emerald-200 cursor-pointer hover:bg-emerald-200 transition-colors ${
                  active?.ci === i ? "bg-emerald-600 text-white" : ""
                }`}
              >
                {colLetter(i)}
              </th>
            ))}
          </tr>
          {/* Field-name header row — lighter green tint, bolder text */}
          <tr className="bg-emerald-50 border-b border-emerald-200">
            <th className="sticky left-0 bg-emerald-50 border-r border-emerald-200 w-10" />
            {canRowReorder && <th className="bg-emerald-50 border-r border-emerald-200" />}
            {orderedColumns.map((c, i) => (
              <th
                key={c.key}
                draggable={c.type !== "action" && resizeHoverKey !== c.key}
                onDragStart={onHeaderDragStart(c.key)}
                onDragOver={onHeaderDragOver}
                onDrop={onHeaderDrop(c.key)}
                className={`relative text-left px-3 py-2.5 font-semibold text-emerald-900 text-[11px] uppercase tracking-[0.04em] whitespace-nowrap border-r border-emerald-200 last:border-r-0 select-none transition-colors ${
                  active?.ci === i ? "bg-emerald-100" : ""
                }`}
                title={c.type !== "action" ? "Drag right edge to resize · drag header to reorder · drag row bottoms to resize height · Ctrl + ± to zoom" : undefined}
              >
                {c.header}
                <span
                  draggable={false}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    startResize(c.key, e.clientX, widths[c.key] ?? c.width ?? 140);
                  }}
                  onMouseEnter={() => setResizeHoverKey(c.key)}
                  onMouseLeave={() => setResizeHoverKey(null)}
                  className="absolute top-0 bottom-0 right-0 w-3 cursor-col-resize hover:bg-emerald-500/50 z-10"
                />
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {(() => {
            let lastSection: string | null | undefined;
            const out: React.ReactNode[] = [];
            const totalCols = orderedColumns.length + 1 + (canRowReorder ? 1 : 0);

            rows.forEach((row, ri) => {
              if (sectionOf) {
                const sec = sectionOf(row);
                if (sec !== lastSection) {
                  out.push(
                    <tr key={`sec:${sec}:${ri}`} className="bg-emerald-100/60 border-b border-emerald-200">
                      <td colSpan={totalCols} className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-emerald-900">
                        {sec ?? "—"}
                      </td>
                    </tr>,
                  );
                  lastSection = sec;
                }
              }
              const k = rowKey(row);
              const rowActive = active?.ri === ri;
              const rowProps = rowResize.getRowProps(k);
              out.push(
                <tr key={k}
                  className={`border-b border-emerald-100 ${rowActive ? "bg-emerald-50/60" : "hover:bg-emerald-50/40"}`}
                  onDragOver={onRowDragOver} onDrop={onRowDrop(k)}
                  style={rowProps.style}
                >
                  {/* Row number — Excel-style green gutter */}
                  <td
                    onClick={() => {
                      setRange({ r0: ri, c0: 0, r1: ri, c1: orderedColumns.length - 1 });
                      setActive({ ri, ci: 0 });
                    }}
                    className={`relative sticky left-0 border-r border-emerald-200 text-center text-[11px] font-medium select-none cursor-pointer w-10 transition-colors ${
                      rowActive
                        ? "bg-emerald-600 text-white font-semibold"
                        : "bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                    }`}
                  >
                    {ri + 1}
                    <span
                      {...rowResize.getHandleProps(k)}
                      className="absolute left-0 right-0 bottom-0 h-2 cursor-row-resize hover:bg-emerald-600/40"
                      title="Drag to resize row height"
                    />
                  </td>
                  {canRowReorder && (
                    <td className="border-r text-center text-muted-foreground/60 cursor-grab"
                      draggable onDragStart={onRowDragStart(k)} title="Drag to reorder row">
                      <GripVertical size={14} className="inline" />
                    </td>
                  )}
                  {orderedColumns.map((c, ci) => {
                    const locked = c.locked?.(row);
                    const selected = inRange(ri, ci, range);
                    const isActive = active?.ri === ri && active?.ci === ci;
                    const resolvedCellClass = typeof c.cellClass === "function" ? c.cellClass(row) : (c.cellClass ?? "");
                    const base = `relative px-3 py-1.5 border-r last:border-r-0 align-middle ${resolvedCellClass} ${
                      selected ? "bg-primary/[0.08]" : ""
                    } ${isActive ? "outline outline-2 outline-primary outline-offset-[-2px] z-[1]" : ""}`;

                    const onCellMouseDown = (e: React.MouseEvent) => {
                      if (e.shiftKey && active) {
                        setRange({ r0: active.ri, c0: active.ci, r1: ri, c1: ci });
                        e.preventDefault();
                        return;
                      }
                      setActive({ ri, ci });
                      setRange({ r0: ri, c0: ci, r1: ri, c1: ci });
                    };

                    const editableHere = isEditableCell(ri, ci);
                    const fillHandle = isActive && editableHere ? (
                      <span
                        onPointerDown={startDragFill(ri, ci)}
                        title="Drag to fill"
                        className="absolute -right-[3px] -bottom-[3px] w-2.5 h-2.5 bg-primary border border-white rounded-sm cursor-crosshair z-[2]"
                      />
                    ) : null;

                    if (c.type === "action") {
                      return <td key={c.key} data-cell data-ri={ri} className={base}>{c.render?.(row, ri)}</td>;
                    }

                    if (c.type === "date") {
                      const raw = readCell(row, c.key) as unknown;
                      const dateStr =
                        typeof raw === "string"
                          ? raw
                          : raw instanceof Date
                            ? raw.toISOString()
                            : null;
                      const display = dateStr ? formatSheetDate(dateStr) : "—";
                      return (
                        <td
                          key={c.key}
                          data-cell
                          data-ri={ri}
                          className={`${base} text-[12px] text-muted-foreground font-mono tabular-nums`}
                          onMouseDown={onCellMouseDown}
                        >
                          {display}
                          {fillHandle}
                        </td>
                      );
                    }

                    if (c.type === "computed") {
                      let v: number | null = null;
                      let err: string | undefined;
                      if (c.formula) {
                        const r = evalFormula(c.formula, makeRowResolver(ri));
                        v = r.value; err = r.error;
                      } else if (c.compute) {
                        v = c.compute(row);
                      }
                      return (
                        <td key={c.key} data-cell data-ri={ri}
                          className={`${base} text-right font-mono tabular-nums ${err ? "text-danger" : ""}`}
                          title={err}
                          onMouseDown={onCellMouseDown}>
                          {err ? err : c.format ? c.format(v) : v ?? "—"}
                          {fillHandle}
                        </td>
                      );
                    }

                    if (locked) {
                      const val = readCell(row, c.key);
                      return (
                        <td key={c.key} data-cell data-ri={ri} className={`${base} text-muted-foreground`}
                          onMouseDown={onCellMouseDown}>
                          {val === null || val === undefined || String(val).trim() === "" ? "" : String(val)}
                        </td>
                      );
                    }

                    if (c.type === "select") {
                      const opts = c.options?.(row) ?? [];
                      const cur = readCell(row, c.key);
                      const filled = cur !== null && cur !== undefined && String(cur).trim() !== "";

                      // Column-level override: e.g. project-scoped taxonomy picker.
                      if (c.renderEdit) {
                        return (
                          <td
                            key={c.key}
                            data-cell
                            data-ri={ri}
                            className={base}
                            onMouseDown={(e) => {
                              setActive({ ri, ci });
                              setRange({ r0: ri, c0: ci, r1: ri, c1: ci });
                              // Don't stop propagation — selection state already updated.
                              e.stopPropagation();
                            }}
                          >
                            {c.renderEdit(row, cur, (next) =>
                              wrappedCellChange(k, c.key, c.numeric ? Number(next) : next),
                            )}
                            {fillHandle}
                          </td>
                        );
                      }

                      return (
                        <td key={c.key} data-cell data-ri={ri} className={base} onMouseDown={onCellMouseDown}>
                          <div className="relative">
                            <select
                              ref={(el) => { cellRefs.current[cellKey(ri, ci)] = el; }}
                              value={filled ? String(cur) : ""}
                              onFocus={() => { setActive({ ri, ci }); setRange({ r0: ri, c0: ci, r1: ri, c1: ci }); }}
                              onChange={(e) => {
                                const raw = e.target.value;
                                wrappedCellChange(k, c.key, c.numeric ? Number(raw) : raw);
                              }}
                              className={`w-full bg-transparent outline-none appearance-none pr-5 text-sm cursor-pointer ${
                                filled ? "text-foreground" : "text-muted-foreground"
                              }`}
                            >
                              <option value="" disabled hidden>{c.placeholder ?? "Select…"}</option>
                              {opts.map((o) => (
                                <option key={String(o)} value={String(o)} className="text-foreground">{String(o)}</option>
                              ))}
                            </select>
                            <ChevronDown size={13} className="text-muted-foreground absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                          {fillHandle}
                        </td>
                      );
                    }

                    // text / number
                    const value = readCell(row, c.key);
                    return (
                      <td key={c.key} data-cell data-ri={ri} className={base} onMouseDown={onCellMouseDown}>
                        <input
                          ref={(el) => { cellRefs.current[cellKey(ri, ci)] = el; }}
                          // Always a text input — even for numbers. type="number"
                          // renders spinner arrows AND reports selectionStart/End as
                          // null, which breaks the caret-at-edge guard that drives
                          // left/right cell navigation. inputMode keeps the numeric
                          // keypad on mobile; we validate numeric input below.
                          type="text"
                          inputMode={c.type === "number" ? "decimal" : undefined}
                          value={(() => {
                            const inDraft = c.type === "number" && numDraft && numDraft.key === cellKey(ri, ci);
                            if (inDraft) {
                              if (c.money) {
                                const r = numDraft!.raw;
                                if (r === "" || r === "-" || r === ".") return r;
                                const n = Number(r);
                                return isNaN(n) ? r : fmtIndian(n);
                              }
                              return numDraft!.raw;
                            }
                            if (value === null || value === undefined || value === "") return "";
                            if (c.money && c.type === "number") return fmtIndian(value as number);
                            return value as any;
                          })()}
                          placeholder={c.placeholder}
                          onFocus={() => {
                            setActive({ ri, ci });
                            setRange({ r0: ri, c0: ci, r1: ri, c1: ci });
                            // Seed numDraft so money cells switch from formatted to raw on click
                            if (c.type === "number" && c.money) {
                              const raw = value === null || value === undefined ? "" : String(value);
                              setNumDraft({ key: cellKey(ri, ci), raw });
                            }
                          }}
                          onBlur={() => { if (c.type === "number") setNumDraft(null); }}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (c.type === "number") {
                              // Strip Indian commas from money cells before validation.
                              const stripped = c.money ? raw.replace(/,/g, "") : raw;
                              // Allow empty, an optional leading minus and a single
                              // decimal point; reject anything else (letters, etc.).
                              if (!/^-?\d*\.?\d*$/.test(stripped)) return;
                              setNumDraft({ key: cellKey(ri, ci), raw: stripped });
                              wrappedCellChange(k, c.key, stripped === "" ? null : Number(stripped));
                            } else {
                              wrappedCellChange(k, c.key, raw);
                            }
                          }}
                          className={`w-full bg-transparent outline-none text-sm ${
                            c.type === "number" ? "text-right font-mono" : ""
                          } placeholder:text-muted-foreground/60`}
                        />
                        {fillHandle}
                      </td>
                    );
                  })}
                </tr>,
              );
            });
            return out;
          })()}
        </tbody>
      </table>
    </div>
    </div>
    </SheetViewport>
  );
}

// forwardRef + generic preservation. Existing call sites `<EditableSheet<Row> … />`
// keep their generic inference.
export const EditableSheet = forwardRef(EditableSheetInner) as <R extends Record<string, any>>(
  props: Props<R> & { ref?: React.Ref<SheetHandle> },
) => React.ReactElement;
