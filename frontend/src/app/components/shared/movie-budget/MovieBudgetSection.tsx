"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  ChevronDown, Pencil, Trash2,
} from "lucide-react";
import { RowActionsMenu } from "./RowActionsMenu";
import { AddGroupDialog, type NewGroup } from "./AddGroupDialog";
import { AddSubheadRowDialog } from "./AddSubheadRowDialog";
import { AddHeadBlockDialog } from "./AddHeadBlockDialog";
import { ColumnManagerSheet } from "./ColumnManagerSheet";
import type { UndoOp } from "./useUndoStack";
import type { UseProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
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
  head_of_expense: string | null;
  sub_head_of_expense: string | null;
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
  tab_label?: string | null;
  taxonomy_head?: string | null;
  location?: string | null;
  tab_order: number;
  section_order: number;
  column_config: MBColumnDef[];
  is_hidden: boolean;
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
    head_of_expense: r.head_of_expense ?? null,
    sub_head_of_expense: r.sub_head_of_expense ?? null,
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
  /** v2 — live actuals maps from the workbook response. */
  estimateByHead?: Record<string, number>;
  spentByHead?: Record<string, number>;
  spentByHeadSub?: Record<string, Record<string, number>>;
  /** v2 — location-scoped spend (head → sub → location → released base).
   *  Passed only for LOCATION_BLOCK sections so the block's SPENT reflects
   *  just its own location, not the consolidated head+sub total. */
  locationSpent?: Record<string, Record<string, Record<string, number>>>;
  locationName?: string;
  /** v2 — project taxonomy hook result; enables taxonomy-aware add row/block. */
  taxonomy?: UseProjectTaxonomy;
  /** v2 — the taxonomy group of this tab (add-block creates heads under it). */
  groupName?: string | null;
  /** v2 — location-block controls (rename heading / delete the block). */
  onRenameSection?: (sectionId: string, name: string) => Promise<void>;
  onDeleteSection?: (section: MBSection) => void;
}

export function MovieBudgetSection({
  section, readOnly, onSave, onColumnConfigChange,
  onDuplicateRow, onDeleteRow, onReorderRows, pushUndo,
  estimateByHead, spentByHead, spentByHeadSub, locationSpent, locationName,
  taxonomy, groupName,
  onRenameSection, onDeleteSection,
}: Props) {
  // Resolve a DATA row's SPENT — location-scoped for location blocks, else the
  // consolidated head→sub total.
  const subSpentFor = (head: string | null, sub: string | null): number => {
    if (!head) return 0;
    if (locationName !== undefined && locationSpent) {
      return Number(locationSpent[head]?.[sub ?? ""]?.[locationName] ?? 0) || 0;
    }
    return Number(spentByHeadSub?.[head]?.[sub ?? ""] ?? 0) || 0;
  };
  // A head's total SPENT — location-scoped (Σ over this location's subs) for
  // location blocks, else the consolidated head total.
  const headSpentFor = (head: string | null): number => {
    if (!head) return 0;
    if (locationName !== undefined && locationSpent) {
      const subs = locationSpent[head] ?? {};
      let sum = 0;
      for (const sub of Object.keys(subs)) sum += Number(subs[sub]?.[locationName] ?? 0) || 0;
      return sum;
    }
    return Number(spentByHead?.[head] ?? 0) || 0;
  };
  const [rows, setRows] = useState<MBRow[]>(() => toLocalRows(section.rows));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Re-sync from the server after a save/reload (fresh UUIDs replace tmp ids,
  // server-computed totals arrive). Never clobbers in-progress edits — only
  // syncs while the section has no unsaved changes.
  useEffect(() => {
    if (!dirty) setRows(toLocalRows(section.rows));
  }, [section.rows, dirty]);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [showAddGroup, setShowAddGroup] = useState(false);
  // v2 — taxonomy-aware add row/block dialogs.
  const [addSubheadFor, setAddSubheadFor] = useState<{ groupId: string; head: string } | null>(null);
  const [showAddHeadBlock, setShowAddHeadBlock] = useState(false);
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

  // Live per-group amount totals (recompute as the user types, before save).
  const liveGroupTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const r of rows) {
      if (r.row_type !== "DATA" || !r.group_id) continue;
      const a = num(r.no_of_units) * num(r.qty_per_units) * num(r.rate);
      totals.set(r.group_id, (totals.get(r.group_id) ?? 0) + a);
    }
    return totals;
  }, [rows]);

  // Summary tab — walk rows in order accumulating per-group + grand totals
  // from the estimate/spent maps; TOTAL rows read their accumulated value.
  const summaryComputed = useMemo(() => {
    const map = new Map<number, { total: number; spent: number }>();
    if (section.section_type !== "SUMMARY") return map;
    let gt = 0, gs = 0, grandT = 0, grandS = 0;
    for (const r of rows) {
      if (r.row_type === "HEADER") {
        gt = 0; gs = 0;
      } else if (r.row_type === "DATA" && r.head_of_expense) {
        const t = Number(estimateByHead?.[r.head_of_expense] ?? 0) || 0;
        const s = Number(spentByHead?.[r.head_of_expense] ?? 0) || 0;
        map.set(r._key, { total: t, spent: s });
        gt += t; gs += s; grandT += t; grandS += s;
      } else if (r.row_type === "TOTAL") {
        const scope = r.extras?.summary_scope;
        map.set(r._key, scope === "grand"
          ? { total: grandT, spent: grandS }
          : { total: gt, spent: gs });
      }
    }
    return map;
  }, [rows, section.section_type, estimateByHead, spentByHead]);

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
        // v2 — Summary tab rollups (per head, from the actuals maps).
        if (c.formula === "head_total" || c.formula === "head_spent" || c.formula === "head_remaining") {
          return {
            key: c.key, header: c.label, type: "computed",
            width: c.width ?? 150,
            cellClass: (r) =>
              (r.row_type === "TOTAL" ? "font-semibold " : "") +
              "bg-secondary/20 text-right font-mono tabular-nums",
            compute: (r) => {
              const v = summaryComputed.get(r._key);
              if (!v) return null;
              if (c.formula === "head_total") return v.total;
              if (c.formula === "head_spent") return v.spent;
              return v.total - v.spent;
            },
            format: (v) => v === null || v === undefined ? "—" : fmtINR(Number(v)),
          };
        }
        // v2 — per-row SPENT from PAID-PR entries matched by head + sub.
        if (c.formula === "sub_spent") {
          return {
            key: c.key, header: c.label, type: "computed",
            width: c.width ?? 120,
            cellClass: "bg-amber-50/40 text-right font-mono tabular-nums",
            compute: (r) => {
              if (r.row_type === "DATA" && r.head_of_expense) {
                return subSpentFor(r.head_of_expense, r.sub_head_of_expense);
              }
              if (r.row_type === "TOTAL" && r.head_of_expense) {
                return headSpentFor(r.head_of_expense);
              }
              return null;
            },
            format: (v) => v === null || v === undefined || v === 0 ? "—" : fmtINR(Number(v)),
          };
        }
        // v2 — REMAINING = live amount − spent (updates while typing).
        if (c.formula === "amount_minus_spent") {
          return {
            key: c.key, header: c.label, type: "computed",
            width: c.width ?? 120,
            cellClass: "bg-emerald-50/40 text-right font-mono tabular-nums",
            compute: (r) => {
              if (r.row_type === "DATA" && r.head_of_expense) {
                const amt = num(r.no_of_units) * num(r.qty_per_units) * num(r.rate);
                const spent = subSpentFor(r.head_of_expense, r.sub_head_of_expense);
                if (amt === 0 && spent === 0) return null;
                return amt - spent;
              }
              if (r.row_type === "TOTAL" && r.head_of_expense) {
                const amt = r.group_id ? (liveGroupTotals.get(r.group_id) ?? 0) : 0;
                const spent = headSpentFor(r.head_of_expense);
                if (amt === 0 && spent === 0) return null;
                return amt - spent;
              }
              return null;
            },
            format: (v) => v === null || v === undefined ? "—" : fmtINR(Number(v)),
          };
        }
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
            // TOTAL rows show their group's live sum in the Amount column
            // (the standalone "Group wise Total" column is gone in v2).
            if (r.row_type === "TOTAL") {
              const total = r.group_id
                ? (liveGroupTotals.get(r.group_id) ?? 0)
                : null;
              return total === 0 ? null : total;
            }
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
  }, [visibleCols, readOnly, groups, summaryComputed, liveGroupTotals, spentByHead, spentByHeadSub, locationSpent, locationName]);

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

  /** Insert a DATA row into a group. `head`/`sub` wire the row into the
   *  taxonomy so SPENT matches it; both null for plain (custom) sections. */
  const insertRow = useCallback((gid: string | null, head: string | null, sub: string | null) => {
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
      acct_number: autoAcct,
      head_of_expense: head, sub_head_of_expense: sub,
      description: sub ?? "", unit: null,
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
  }, [pushUndo]);

  const handleAddRow = useCallback((targetGroupId?: string | null) => {
    // Default target: last group in the section.
    const gid = targetGroupId === undefined
      ? (groups[groups.length - 1]?.id ?? null)
      : targetGroupId;

    // Taxonomy-wired block (its GROUP_HEADER carries a head): adding a row =
    // adding a custom sub-head — go through the dialog so the sub-head is
    // registered project-wide first.
    if (gid && taxonomy) {
      const header = rowsRef.current.find(
        (r) => r.id === gid && r.row_type === "GROUP_HEADER",
      );
      if (header?.head_of_expense) {
        setAddSubheadFor({ groupId: gid, head: header.head_of_expense });
        return;
      }
    }
    insertRow(gid, null, null);
  }, [groups, taxonomy, insertRow]);

  const handleAddGroup = useCallback((g: NewGroup) => {
    const headerId = tempId();
    const headerRow: MBRow = {
      _key: _localSeq++, id: headerId, row_order: 0,
      row_type: "GROUP_HEADER", group_id: null,
      acct_number: g.acct_number,
      head_of_expense: null, sub_head_of_expense: null,
      description: g.display_name, unit: null,
      no_of_units: null, qty_per_units: null, rate: null,
      amount: null, group_wise_total: null, remarks: null,
      is_locked: false, color_class: g.color_class, note: null, extras: {},
    };
    const newRows: MBRow[] = [headerRow];
    for (let i = 0; i < g.row_count; i++) {
      newRows.push({
        _key: _localSeq++, id: tempId(), row_order: 0,
        row_type: "DATA", group_id: headerId,
        acct_number: null,
        head_of_expense: null, sub_head_of_expense: null,
        description: "", unit: null,
        no_of_units: null, qty_per_units: null, rate: null,
        amount: null, group_wise_total: null, remarks: null,
        is_locked: false, color_class: null, note: null, extras: {},
      });
    }
    newRows.push({
      _key: _localSeq++, id: tempId(), row_order: 0,
      row_type: "TOTAL", group_id: headerId,
      acct_number: "",
      head_of_expense: null, sub_head_of_expense: null,
      description: `Total (${g.acct_number || g.display_name})`,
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

  /** v2 — add a taxonomy HEAD block: the head was just registered in the
   *  custom taxonomy (so it propagates project-wide); insert the local
   *  GROUP_HEADER + TOTAL skeleton wired to it. */
  const handleAddHeadBlock = useCallback((headName: string) => {
    const headerId = tempId();
    const headerRow: MBRow = {
      _key: _localSeq++, id: headerId, row_order: 0,
      row_type: "GROUP_HEADER", group_id: null,
      acct_number: null,
      head_of_expense: headName, sub_head_of_expense: null,
      description: headName.toUpperCase(), unit: null,
      no_of_units: null, qty_per_units: null, rate: null,
      amount: null, group_wise_total: null, remarks: null,
      is_locked: true, color_class: "yellow", note: null, extras: {},
    };
    const totalRow: MBRow = {
      _key: _localSeq++, id: tempId(), row_order: 0,
      row_type: "TOTAL", group_id: headerId,
      acct_number: null,
      head_of_expense: headName, sub_head_of_expense: null,
      description: `Total (${headName})`, unit: null,
      no_of_units: null, qty_per_units: null, rate: null,
      amount: null, group_wise_total: null, remarks: null,
      is_locked: true, color_class: "green", note: null, extras: {},
    };
    setRows((prev) => [...prev, headerRow, totalRow]);
    markDirty();
    pushUndo?.({
      label: "Add head block",
      revert: () => setRows((prev) =>
        prev.filter((r) => r._key !== headerRow._key && r._key !== totalRow._key)),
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

  // Location blocks: the heading is the typable location name — renamable
  // inline (pencil) and the whole block is deletable (trash).
  const isLocationBlock = section.section_type === "LOCATION_BLOCK";
  const [renamingBlock, setRenamingBlock] = useState(false);
  const [blockNameDraft, setBlockNameDraft] = useState("");
  const commitBlockRename = useCallback(async () => {
    setRenamingBlock(false);
    const name = blockNameDraft.trim();
    if (!name || name === section.display_name || !onRenameSection) return;
    await onRenameSection(section.id, name);
  }, [blockNameDraft, section.display_name, section.id, onRenameSection]);

  return (
    // No `overflow-hidden` on <section> so the sticky header below sticks to
    // the TabsContent scroll container (the workbook-level scroll), not to
    // this section's own bounds.
    <section className="bg-card border border-border rounded-lg flex flex-col">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-card rounded-t-lg shadow-sm">
        <div className="flex items-center gap-1.5 min-w-0">
          {renamingBlock ? (
            <input
              autoFocus
              value={blockNameDraft}
              onChange={(e) => setBlockNameDraft(e.target.value)}
              onBlur={() => void commitBlockRename()}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); void commitBlockRename(); }
                if (e.key === "Escape") setRenamingBlock(false);
              }}
              className="bg-transparent border-b border-primary outline-none px-1 text-[12px] font-semibold uppercase tracking-wide w-48"
            />
          ) : (
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-foreground truncate">
              {section.display_name}
            </h3>
          )}
          {!readOnly && isLocationBlock && !renamingBlock && (
            <>
              {onRenameSection && (
                <button
                  onClick={() => { setBlockNameDraft(section.display_name); setRenamingBlock(true); }}
                  title="Rename this location block"
                  className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground"
                >
                  <Pencil size={11} />
                </button>
              )}
              {onDeleteSection && (
                <button
                  onClick={() => onDeleteSection(section)}
                  title="Delete this location block"
                  className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-destructive"
                >
                  <Trash2 size={11} />
                </button>
              )}
            </>
          )}
        </div>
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
            {section.section_type !== "LOCATION_BLOCK" && (
              groupName && taxonomy ? (
                <Button variant="outline" size="sm" onClick={() => setShowAddHeadBlock(true)}
                  title={`Add a new head of expense under ${groupName} — propagates project-wide`}>
                  <FolderPlus size={12} /> Head of Expense
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setShowAddGroup(true)} title="Add group">
                  <FolderPlus size={12} /> Group
                </Button>
              )
            )}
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

      {/* v2 — adding a row in a taxonomy block registers a custom sub-head. */}
      <AddSubheadRowDialog
        open={!!addSubheadFor}
        onClose={() => setAddSubheadFor(null)}
        head={addSubheadFor?.head ?? ""}
        onCreate={async (name) => {
          if (!addSubheadFor || !taxonomy) return;
          await taxonomy.addSubhead(addSubheadFor.head, name);
          insertRow(addSubheadFor.groupId, addSubheadFor.head, name);
        }}
      />

      {/* v2 — adding a block registers a custom head under this tab's group. */}
      <AddHeadBlockDialog
        open={showAddHeadBlock}
        onClose={() => setShowAddHeadBlock(false)}
        group={groupName ?? ""}
        onCreate={async (name) => {
          if (!taxonomy || !groupName) return;
          await taxonomy.addHead(name, undefined, groupName);
          handleAddHeadBlock(name);
        }}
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

