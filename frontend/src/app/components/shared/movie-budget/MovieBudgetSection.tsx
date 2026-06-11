"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { Button } from "@/app/components/ui/button";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/app/components/ui/popover";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/app/components/ui/dropdown-menu";
import {
  Save, Plus, FolderPlus, Columns3, ChevronsUpDown, ChevronsDownUp, StickyNote,
  Upload, BookmarkPlus, ChevronDown,
} from "lucide-react";
import { RowActionsMenu } from "./RowActionsMenu";
import { AddGroupDialog, type NewGroup } from "./AddGroupDialog";
import { ColumnManagerSheet } from "./ColumnManagerSheet";
import type { UndoOp } from "./useUndoStack";
import { evaluate as evalFormula } from "@/app/lib/formula";

// ── Types ────────────────────────────────────────────────────────────────

export type MBRowType = "HEADER" | "GROUP_HEADER" | "DATA" | "TOTAL" | "SPACER";

export interface MBRow {
  _key: number;
  id: string;
  row_order: number;
  row_type: MBRowType;
  group_id: string | null;
  acct_number: string | null;
  description: string | null;
  unit: string | null;
  no_of_units: number | null;
  qty_per_units: number | null;
  rate: number | null;
  amount: number | null;
  group_wise_total: number | null;
  remarks: string | null;
  is_locked: boolean;
  color_class: string | null;
  note: string | null;
  extras: Record<string, unknown>;
}

export interface MBColumnDef {
  key: string;
  label: string;
  type: "text" | "number" | "currency" | "select";
  width?: number;
  editable?: boolean;
  visible?: boolean;
  computed?: boolean;
  formula?: string;
  select_options?: string[];
}

export interface MBSection {
  id: string;
  tab_key: string;
  section_type: string;
  display_name: string;
  tab_order: number;
  section_order: number;
  column_config: MBColumnDef[];
  is_hidden: boolean;
  summary_row_id: string | null;
  rows: Array<Omit<MBRow, "_key" | "extras" | "note"> & {
    note?: string | null;
    custom_fields?: Record<string, unknown>;
    extras?: Record<string, unknown>;
  }>;
}

// ── Visuals ──────────────────────────────────────────────────────────────

const ROW_COLOR_BG: Record<string, string> = {
  salmon: "bg-orange-100",
  yellow: "bg-yellow-100",
  green:  "bg-emerald-100",
  blue:   "bg-blue-50",
  gray:   "bg-gray-100",
};

const fmtINR = (n: number | null) =>
  n === null || n === undefined
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency", currency: "INR", maximumFractionDigits: 2,
      }).format(Number(n) || 0);

const num = (v: unknown) =>
  v === null || v === undefined || v === "" ? 0 : Number(v) || 0;

let _localSeq = 1;
const tempId = () => `tmp_${Math.random().toString(36).slice(2, 10)}`;

export const toLocalRows = (rows: MBSection["rows"]): MBRow[] =>
  rows.map((r) => ({
    _key: _localSeq++,
    id: r.id,
    row_order: r.row_order,
    row_type: r.row_type,
    group_id: r.group_id ?? null,
    acct_number: r.acct_number ?? null,
    description: r.description ?? null,
    unit: r.unit ?? null,
    no_of_units: r.no_of_units !== null && r.no_of_units !== undefined ? Number(r.no_of_units) : null,
    qty_per_units: r.qty_per_units !== null && r.qty_per_units !== undefined ? Number(r.qty_per_units) : null,
    rate: r.rate !== null && r.rate !== undefined ? Number(r.rate) : null,
    amount: r.amount !== null && r.amount !== undefined ? Number(r.amount) : null,
    group_wise_total: r.group_wise_total !== null && r.group_wise_total !== undefined ? Number(r.group_wise_total) : null,
    remarks: r.remarks ?? null,
    is_locked: !!r.is_locked,
    color_class: r.color_class ?? null,
    note: r.note ?? null,
    extras: { ...(r.custom_fields ?? {}), ...(r.extras ?? {}) } as Record<string, unknown>,
  }));

// ── Component ────────────────────────────────────────────────────────────

interface Props {
  section: MBSection;
  readOnly: boolean;
  onSave: (sectionId: string, rows: MBRow[]) => Promise<void>;
  /** Persist column_config to the backend (PATCH /sections/{id}). */
  onColumnConfigChange?: (sectionId: string, next: MBColumnDef[]) => Promise<void>;
  /** Server-side row ops — parent calls API + refetches the section. */
  onDuplicateRow?: (rowId: string) => Promise<void>;
  onDeleteRow?: (rowId: string) => Promise<void>;
  /** Bulk row reorder (server-side, immediate). */
  onReorderRows?: (sectionId: string, updates: Array<{ id: string; row_order: number; group_id?: string | null }>) => Promise<void>;
  /** Push an op onto the workbook-wide undo stack. */
  pushUndo?: (op: UndoOp) => void;
  /** Open "Save as template" dialog with this section pre-selected. */
  onSaveAsTemplate?: (sectionId: string, sectionLabel: string) => void;
  /** Open file picker → upload .xlsx → show preview → commit. */
  onImportXlsx?: (sectionId: string) => void;
}

export function MovieBudgetSection({
  section, readOnly, onSave, onColumnConfigChange,
  onDuplicateRow, onDeleteRow, onReorderRows, pushUndo,
  onSaveAsTemplate, onImportXlsx,
}: Props) {
  const [rows, setRows] = useState<MBRow[]>(() => toLocalRows(section.rows));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [showColumnMgr, setShowColumnMgr] = useState(false);
  const [notePopFor, setNotePopFor] = useState<MBRow | null>(null);
  const [noteText, setNoteText] = useState("");
  const [pendingDelete, setPendingDelete] = useState<MBRow | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // Groups in this section — used by Move to group menu + AddGroup position.
  const groups = useMemo(
    () => rows
      .filter((r) => r.row_type === "GROUP_HEADER")
      .map((r) => ({ id: r.id, display_name: r.description ?? "—", acct_number: r.acct_number })),
    [rows],
  );

  // Filter rows by collapsed groups for rendering.
  const visibleRows = useMemo(() => {
    if (collapsedGroups.size === 0) return rows;
    return rows.filter((r) => {
      if (r.row_type === "GROUP_HEADER") return true;
      if (r.group_id && collapsedGroups.has(r.group_id)) return false;
      // TOTAL rows track the most recent GROUP_HEADER walked above them.
      return true;
    });
  }, [rows, collapsedGroups]);

  // Visible columns from column_config + the pinned _actions column on the right.
  const visibleCols = useMemo(
    () => section.column_config.filter((c) => c.visible !== false),
    [section.column_config],
  );

  const columns = useMemo<SheetColumn<MBRow>[]>(() => {
    const dataCols = visibleCols.map((c): SheetColumn<MBRow> => {
      // Computed columns
      if (c.computed) {
        if (c.formula === "sum_group") {
          return {
            key: c.key, header: c.label, type: "computed",
            width: c.width ?? 130,
            cellClass: "bg-emerald-50/40 font-semibold text-right font-mono tabular-nums",
            compute: (r) => r.row_type === "TOTAL" ? r.group_wise_total : null,
            format: (v) => v === null || v === undefined ? "—" : fmtINR(Number(v)),
          };
        }
        if (c.formula === "sum_monthly") {
          const monthlyKeys = visibleCols.filter((x) => x.key.startsWith("monthly_")).map((x) => x.key);
          return {
            key: c.key, header: c.label, type: "computed",
            width: c.width ?? 140,
            cellClass: "bg-blue-50/40 font-semibold text-right font-mono tabular-nums",
            // Prefer server-set group_wise_total when present (cross-tab sync);
            // fall back to client-side sum of monthly cells.
            compute: (r) => {
              if (r.row_type !== "DATA") return null;
              if (r.group_wise_total !== null) return Number(r.group_wise_total);
              return monthlyKeys.reduce((sum, k) => sum + num(r.extras[k]), 0);
            },
            format: (v) => v === null || v === undefined || v === 0 ? "—" : fmtINR(Number(v)),
          };
        }
        return {
          key: c.key, header: c.label, type: "computed",
          width: c.width ?? 120,
          cellClass: "bg-secondary/30 font-semibold text-right font-mono tabular-nums",
          compute: (r) => {
            if (r.row_type !== "DATA") return null;
            const n = num(r.no_of_units);
            const q = num(r.qty_per_units);
            const rt = num(r.rate);
            // Two hard-coded shorthands (kept for the seeded amount column).
            if (c.formula === "rate * no_of_units") return rt * n;
            if (!c.formula || c.formula === "no_of_units * qty_per_units * rate") {
              return n * q * rt;
            }
            // Arbitrary user formula. Resolve refs against the row + extras.
            const resolve = (ref: string): number | null => {
              const key = ref.toLowerCase();
              // Try typed row field first, then extras (custom_* / monthly_*).
              const direct = (r as unknown as Record<string, unknown>)[key];
              const fromExtras = r.extras[key];
              const v = direct ?? fromExtras;
              if (v === null || v === undefined || v === "") return null;
              const n2 = Number(v);
              return Number.isFinite(n2) ? n2 : null;
            };
            const { value } = evalFormula(c.formula, resolve);
            return value;
          },
          format: (v) => v === null || v === undefined || v === 0 ? "—" : fmtINR(Number(v)),
        };
      }
      if (c.type === "select" && c.select_options) {
        return {
          key: c.key, header: c.label, type: "select",
          width: c.width ?? 110,
          options: () => c.select_options ?? [],
          locked: (r) => readOnly || r.is_locked || c.editable === false,
          placeholder: "—",
        };
      }
      if (c.type === "currency") {
        return {
          key: c.key, header: c.label, type: "number", money: true,
          width: c.width ?? 110,
          locked: (r) => readOnly || r.is_locked || c.editable === false,
          cellClass: "text-right font-mono tabular-nums",
          placeholder: "0.00",
        };
      }
      if (c.type === "number") {
        return {
          key: c.key, header: c.label, type: "number",
          width: c.width ?? 90,
          locked: (r) => readOnly || r.is_locked || c.editable === false,
          cellClass: "text-right font-mono tabular-nums",
          placeholder: "0",
        };
      }
      return {
        key: c.key, header: c.label, type: "text",
        width: c.width ?? 200,
        locked: (r) => readOnly || r.is_locked || c.editable === false,
        cellClass: (r) =>
          (r.row_type === "GROUP_HEADER" ? "font-semibold uppercase tracking-wide " : "") +
          (r.row_type === "HEADER" ? "font-bold uppercase tracking-wider " : "") +
          (r.row_type === "TOTAL" ? "font-semibold " : ""),
        placeholder: "",
      };
    });

    // Pin an actions column at the right (hidden in readOnly).
    if (!readOnly) {
      dataCols.push({
        key: "_actions", header: "", type: "action", width: 56,
        render: (r) => {
          if (r.row_type !== "DATA" && r.row_type !== "TOTAL" && r.row_type !== "GROUP_HEADER") {
            return null;
          }
          return (
            <div className="flex items-center gap-1 justify-center">
              {r.note && (
                <button
                  onClick={() => { setNoteText(r.note ?? ""); setNotePopFor(r); }}
                  title={r.note}
                  className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-amber-600"
                >
                  <StickyNote size={11} />
                </button>
              )}
              <RowActionsMenu
                row={r}
                groups={groups}
                onDuplicate={handleDuplicate}
                onHighlight={handleHighlight}
                onEditNote={(row) => { setNoteText(row.note ?? ""); setNotePopFor(row); }}
                onMove={handleMove}
                onMoveToGroup={handleMoveToGroup}
                onDelete={(row) => setPendingDelete(row)}
              />
            </div>
          );
        },
      });
    }
    return dataCols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleCols, readOnly, groups]);

  // Cell change handler.
  const onCellChange = useCallback(
    (rowKey: string | number, field: string, value: unknown) => {
      const key = typeof rowKey === "number" ? rowKey : Number(rowKey);
      setRows((prev) =>
        prev.map((r) => {
          if (r._key !== key) return r;
          if (field.startsWith("monthly_") || field.startsWith("custom_")) {
            return { ...r, extras: { ...r.extras, [field]: value } };
          }
          return { ...r, [field]: value } as MBRow;
        }),
      );
      setDirty(true);
    },
    [],
  );

  // Section grouping bar for GROUP_HEADER rows.
  const sectionOf = useCallback((r: MBRow) => {
    if (r.row_type === "GROUP_HEADER") {
      const collapsed = collapsedGroups.has(r.id) ? "▶ " : "▼ ";
      const suffix = collapsedGroups.has(r.id) ? "  (collapsed)" : "";
      return `${collapsed}${r.description ?? "—"}${suffix}`;
    }
    return null;
  }, [collapsedGroups]);

  // ── Local mutation handlers ────────────────────────────────────────────

  const markDirty = () => setDirty(true);

  const handleAddRow = useCallback((targetGroupId?: string | null) => {
    // Default target: last group in the section.
    const gid = targetGroupId === undefined
      ? (groups[groups.length - 1]?.id ?? null)
      : targetGroupId;

    // Auto-assign next numeric acct_number based on the highest existing in
    // the target group. e.g. group has 200, 201, …, 218 → new row gets 219.
    // Falls back to null when the group has no numeric accts.
    const autoAcct = (() => {
      if (!gid) return null;
      let max = 0;
      let any = false;
      for (const r of rowsRef.current) {
        if (r.group_id !== gid || r.row_type !== "DATA") continue;
        const n = Number(r.acct_number);
        if (Number.isFinite(n) && n > 0) { any = true; if (n > max) max = n; }
      }
      return any ? String(max + 1) : null;
    })();

    const newRow: MBRow = {
      _key: _localSeq++, id: tempId(), row_order: rowsRef.current.length,
      row_type: "DATA", group_id: gid,
      acct_number: autoAcct, description: "", unit: null,
      no_of_units: null, qty_per_units: null, rate: null,
      amount: null, group_wise_total: null, remarks: null,
      is_locked: false, color_class: null, note: null, extras: {},
    };
    setRows((prev) => {
      // Insert after the last DATA row of the target group (so it lands
      // BEFORE the group's TOTAL row), or at the end of the section if no
      // group is selected.
      if (!gid) return [...prev, newRow];
      const arr = [...prev];
      let lastIdx = arr.length - 1;
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i].group_id === gid && arr[i].row_type === "DATA") {
          lastIdx = i; break;
        }
      }
      // If no DATA rows yet in the group, insert right after the GROUP_HEADER.
      if (lastIdx === arr.length - 1) {
        for (let i = 0; i < arr.length; i++) {
          if (arr[i].id === gid && arr[i].row_type === "GROUP_HEADER") {
            lastIdx = i; break;
          }
        }
      }
      arr.splice(lastIdx + 1, 0, newRow);
      return arr;
    });
    markDirty();
    pushUndo?.({
      label: "Add row",
      revert: () => setRows((prev) => prev.filter((r) => r._key !== newRow._key)),
    });
  }, [groups, pushUndo]);

  const handleAddGroup = useCallback((g: NewGroup) => {
    const headerId = tempId();
    const headerRow: MBRow = {
      _key: _localSeq++, id: headerId, row_order: 0,
      row_type: "GROUP_HEADER", group_id: null,
      acct_number: g.acct_number, description: g.display_name, unit: null,
      no_of_units: null, qty_per_units: null, rate: null,
      amount: null, group_wise_total: null, remarks: null,
      is_locked: false, color_class: g.color_class, note: null, extras: {},
    };
    const newRows: MBRow[] = [headerRow];
    for (let i = 0; i < g.row_count; i++) {
      newRows.push({
        _key: _localSeq++, id: tempId(), row_order: 0,
        row_type: "DATA", group_id: headerId,
        acct_number: null, description: "", unit: null,
        no_of_units: null, qty_per_units: null, rate: null,
        amount: null, group_wise_total: null, remarks: null,
        is_locked: false, color_class: null, note: null, extras: {},
      });
    }
    newRows.push({
      _key: _localSeq++, id: tempId(), row_order: 0,
      row_type: "TOTAL", group_id: headerId,
      acct_number: "", description: `Total (${g.acct_number || g.display_name})`,
      unit: null, no_of_units: null, qty_per_units: null, rate: null,
      amount: null, group_wise_total: null, remarks: null,
      is_locked: false, color_class: "green", note: null, extras: {},
    });

    setRows((prev) => {
      const arr = [...prev];
      let insertAt = arr.length;
      if (g.after_group_id) {
        // Find the TOTAL row of after_group_id and insert after it.
        for (let i = 0; i < arr.length; i++) {
          if (arr[i].group_id === g.after_group_id && arr[i].row_type === "TOTAL") {
            insertAt = i + 1; break;
          }
        }
      }
      arr.splice(insertAt, 0, ...newRows);
      return arr;
    });
    markDirty();
    pushUndo?.({
      label: "Add group",
      revert: () => setRows((prev) => prev.filter((r) => !newRows.some((n) => n._key === r._key))),
    });
  }, [pushUndo]);

  const handleHighlight = useCallback((row: MBRow, color: string | null) => {
    const prevColor = row.color_class;
    setRows((prev) => prev.map((r) => r._key === row._key ? { ...r, color_class: color } : r));
    markDirty();
    pushUndo?.({
      label: "Highlight row",
      revert: () => setRows((prev) => prev.map((r) => r._key === row._key ? { ...r, color_class: prevColor } : r)),
    });
  }, [pushUndo]);

  const handleSaveNote = useCallback(() => {
    if (!notePopFor) return;
    const prevNote = notePopFor.note;
    setRows((prev) => prev.map((r) => r._key === notePopFor._key ? { ...r, note: noteText.trim() || null } : r));
    markDirty();
    setNotePopFor(null);
    pushUndo?.({
      label: "Edit note",
      revert: () => setRows((prev) => prev.map((r) => r._key === notePopFor._key ? { ...r, note: prevNote } : r)),
    });
  }, [notePopFor, noteText, pushUndo]);

  const handleMove = useCallback((row: MBRow, direction: "up" | "down") => {
    setRows((prev) => {
      const idx = prev.findIndex((r) => r._key === row._key);
      if (idx < 0) return prev;
      const arr = [...prev];
      // Find swap partner — same group, adjacent DATA row.
      let swapIdx = -1;
      if (direction === "up") {
        for (let i = idx - 1; i >= 0; i--) {
          if (arr[i].group_id === row.group_id && arr[i].row_type === "DATA") { swapIdx = i; break; }
        }
      } else {
        for (let i = idx + 1; i < arr.length; i++) {
          if (arr[i].group_id === row.group_id && arr[i].row_type === "DATA") { swapIdx = i; break; }
        }
      }
      if (swapIdx < 0) return prev;
      [arr[idx], arr[swapIdx]] = [arr[swapIdx], arr[idx]];
      return arr;
    });
    markDirty();
  }, []);

  const handleMoveToGroup = useCallback((row: MBRow, groupId: string | null) => {
    const prevGroup = row.group_id;
    setRows((prev) => prev.map((r) => r._key === row._key ? { ...r, group_id: groupId } : r));
    markDirty();
    pushUndo?.({
      label: "Move to group",
      revert: () => setRows((prev) => prev.map((r) => r._key === row._key ? { ...r, group_id: prevGroup } : r)),
    });
  }, [pushUndo]);

  const handleDuplicate = useCallback(async (row: MBRow) => {
    // If the row is a temp (unsaved) one, just clone locally; else hit server.
    if (row.id.startsWith("tmp_")) {
      const clone: MBRow = { ...row, _key: _localSeq++, id: tempId() };
      setRows((prev) => {
        const idx = prev.findIndex((r) => r._key === row._key);
        const arr = [...prev]; arr.splice(idx + 1, 0, clone); return arr;
      });
      markDirty();
      return;
    }
    if (onDuplicateRow) {
      await onDuplicateRow(row.id);
    }
  }, [onDuplicateRow]);

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete) return;
    if (pendingDelete.id.startsWith("tmp_")) {
      setRows((prev) => prev.filter((r) => r._key !== pendingDelete._key));
      markDirty();
    } else if (onDeleteRow) {
      await onDeleteRow(pendingDelete.id);
    }
    setPendingDelete(null);
  }, [pendingDelete, onDeleteRow]);

  // Persist row order to current array order on Save.
  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const withOrder = rowsRef.current.map((r, i) => ({ ...r, row_order: i }));
      await onSave(section.id, withOrder);
      setDirty(false);
    } finally {
      setSaving(false);
    }
  }, [onSave, section.id]);

  // Per-row color background via cellClass merging.
  const wrappedColumns = useMemo<SheetColumn<MBRow>[]>(
    () =>
      columns.map((col) => {
        const orig = col.cellClass;
        const next: SheetColumn<MBRow>["cellClass"] = (r: MBRow) => {
          const base = typeof orig === "function" ? orig(r) : (orig ?? "");
          const bg = r.color_class ? ROW_COLOR_BG[r.color_class] ?? "" : "";
          return [base, bg].filter(Boolean).join(" ");
        };
        return { ...col, cellClass: next };
      }),
    [columns],
  );

  const toggleAllCollapse = useCallback(() => {
    setCollapsedGroups((cur) =>
      cur.size === groups.length
        ? new Set()
        : new Set(groups.map((g) => g.id)),
    );
  }, [groups]);

  const allCollapsed = collapsedGroups.size > 0 && collapsedGroups.size === groups.length;

  const handleColumnSave = useCallback(async (next: MBColumnDef[]) => {
    if (!onColumnConfigChange) return;
    await onColumnConfigChange(section.id, next);
  }, [onColumnConfigChange, section.id]);

  return (
    // No `overflow-hidden` on <section> so the sticky header below sticks to
    // the TabsContent scroll container (the workbook-level scroll), not to
    // this section's own bounds.
    <section className="bg-card border border-border rounded-lg flex flex-col">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-card rounded-t-lg shadow-sm">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-foreground truncate">
          {section.display_name}
        </h3>
        {!readOnly && (
          <div className="flex items-center gap-1.5">
            {groups.length <= 1 ? (
              <Button variant="outline" size="sm" onClick={() => handleAddRow()} title="Add row">
                <Plus size={12} /> Row
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" title="Add row to a group">
                    <Plus size={12} /> Row <ChevronDown size={10} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 max-h-80 overflow-y-auto">
                  {groups.map((g) => (
                    <DropdownMenuItem
                      key={g.id}
                      onSelect={() => handleAddRow(g.id)}
                      className="text-[12px]"
                    >
                      <span className="font-mono text-muted-foreground mr-2">
                        {g.acct_number ?? "—"}
                      </span>
                      <span className="truncate">{g.display_name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Button variant="outline" size="sm" onClick={() => setShowAddGroup(true)} title="Add group">
              <FolderPlus size={12} /> Group
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowColumnMgr(true)} title="Manage columns">
              <Columns3 size={12} /> Columns
            </Button>
            {groups.length > 0 && (
              <Button variant="outline" size="sm" onClick={toggleAllCollapse}
                title={allCollapsed ? "Expand all groups" : "Collapse all groups"}>
                {allCollapsed
                  ? <><ChevronsUpDown size={12} /> Expand all</>
                  : <><ChevronsDownUp size={12} /> Collapse all</>}
              </Button>
            )}
            {onImportXlsx && (
              <Button variant="outline" size="sm"
                onClick={() => onImportXlsx(section.id)}
                title="Import rows from an .xlsx file">
                <Upload size={12} /> Import
              </Button>
            )}
            {onSaveAsTemplate && (
              <Button variant="outline" size="sm"
                onClick={() => onSaveAsTemplate(section.id, section.display_name)}
                title="Save this section's structure as a reusable template">
                <BookmarkPlus size={12} /> Save as template
              </Button>
            )}
            <Button
              size="sm" variant={dirty ? "default" : "outline"}
              disabled={saving || !dirty}
              onClick={handleSave}
            >
              <Save size={12} strokeWidth={1.5} />
              {saving ? "Saving…" : dirty ? "Save changes" : "Saved"}
            </Button>
          </div>
        )}
      </header>
      <div className="flex-1 min-h-[40vh]">
        <EditableSheet<MBRow>
          columns={wrappedColumns}
          rows={visibleRows}
          rowKey={(r) => r._key}
          onCellChange={onCellChange}
          sectionOf={sectionOf}
          storageKey={`movie-budget-${section.id}`}
        />
      </div>

      <AddGroupDialog
        open={showAddGroup}
        onClose={() => setShowAddGroup(false)}
        existingGroups={groups}
        onCreate={handleAddGroup}
      />

      <ColumnManagerSheet
        open={showColumnMgr}
        onClose={() => setShowColumnMgr(false)}
        columns={section.column_config}
        onSave={handleColumnSave}
      />

      {/* Note popover — anchored to a hidden trigger so we can open it from anywhere. */}
      <Popover open={!!notePopFor} onOpenChange={(o) => !o && setNotePopFor(null)}>
        <PopoverTrigger asChild>
          <span className="sr-only" />
        </PopoverTrigger>
        <PopoverContent className="w-72">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">
            Note · {notePopFor?.acct_number || notePopFor?.description || "row"}
          </p>
          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Add a note for this row…"
            rows={4}
            className="w-full border border-border rounded p-2 text-[12px] outline-none focus:ring-2 focus:ring-primary/30"
          />
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" size="sm" onClick={() => setNotePopFor(null)}>Cancel</Button>
            <Button size="sm" onClick={handleSaveNote}>Save note</Button>
          </div>
        </PopoverContent>
      </Popover>

      <AlertDialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete row?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.description || pendingDelete?.acct_number || "This row"} will be removed.
              {pendingDelete && !pendingDelete.id.startsWith("tmp_") && " The row is soft-deleted — audit history is preserved."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

