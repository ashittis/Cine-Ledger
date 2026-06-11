"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { Button } from "@/app/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/app/components/ui/popover";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuLabel,
} from "@/app/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  DialogDescription,
} from "@/app/components/ui/dialog";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { toast } from "sonner";
import {
  Save, Undo2, Plus, Trash2, Download, Receipt, CheckCircle2, Lock, Clock,
  BookOpen, FileDown, Eye, EyeOff, Calculator, ChevronDown, FolderPlus,
  MoreHorizontal,
} from "lucide-react";
import { api } from "@/app/lib/api";
import { formatINROrDash as fmtINR, formatINRZero as fmtINRZero } from "@/app/lib/formatters";
import { ESTIMATED_EDIT_ROLES } from "@/app/lib/roles";
import { useUndoStack } from "@/app/components/shared/movie-budget/useUndoStack";
import { useAuth } from "@/app/context/AuthContext";
import { useProjectStream } from "@/app/hooks/useProjectStream";
import {
  SaveAsTemplateDialog, ApplyTemplateDialog,
} from "./TemplateMenu";

export type DailyRowType = "DATA" | "SUB_HEADER" | "TOTAL" | "SPACER";

interface EstimatedRow {
  id: string;
  schedule_id: string;
  section_name: string;
  row_order: number;
  row_type: DailyRowType;
  s_no: string | null;
  description: string | null;
  nos: number | null;
  call_sheets: number | null;
  call_sheet_amount: number | null;
  estimated_total: number;
  is_manual_total: boolean;
  given_total: number;
  is_hidden: boolean;
  is_locked: boolean;
  remaining_total: number;
}

interface EstimatedBudgetOut {
  schedule_id: string;
  rows: EstimatedRow[];
  grand_estimated: number;
  grand_given: number;
  grand_remaining: number;
  /** Daily rows in this schedule with no estimated_row_id link AND a
   * non-zero total_amount. Their spend doesn't bubble into any estimated
   * row's GIVEN — we surface a badge so the user notices "invisible" spend. */
  unlinked_daily_count?: number;
}

interface LocalRow extends EstimatedRow {
  _key: number;
}

let _seq = 1;
const tempId = () => `tmp_${Math.random().toString(36).slice(2, 10)}`;


const num = (v: unknown) =>
  v === null || v === undefined || v === "" ? 0 : Number(v) || 0;


interface DayContribution {
  shoot_day_id: string;
  day_number: number;
  shoot_date: string;
  amount: number;
  is_submitted: boolean;
  is_locked: boolean;
}
interface EstimatedRowHistory {
  estimated_row_id: string;
  contributions: DayContribution[];
  total_given: number;
}

interface Props {
  projectId: string;
  scheduleId: string;
  /** Initial value for the schedule's Location field (column on shoot_schedules). */
  initialLocation?: string;
  /** Bubble the saved location back to the parent so the page header /
   * other tabs see the new value without a refetch. */
  onLocationSaved?: (location: string) => void;
  /** Bubble dirty state so the parent's tab router can warn on swap. */
  onDirtyChange?: (dirty: boolean) => void;
}

export function EstimatedBudgetTab({
  projectId, scheduleId, initialLocation = "", onLocationSaved, onDirtyChange,
}: Props) {
  const { user } = useAuth();
  const canEdit = !!user && ESTIMATED_EDIT_ROLES.has(user.role);

  const [out, setOut] = useState<EstimatedBudgetOut | null>(null);
  const [rows, setRows] = useState<LocalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<LocalRow | null>(null);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [applyTemplateOpen, setApplyTemplateOpen] = useState(false);
  // Phase 4: state for the custom-section dialog (creates a SUB_HEADER
  // row + one editable DATA row in a brand-new section).
  const [newSectionOpen, setNewSectionOpen] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");
  // Schedule-level location (new column on shoot_schedules). Saves on blur
  // via the existing PATCH /shoot-schedules/{sid} endpoint. Surfaces on the
  // Excel header block too.
  const [scheduleLocation, setScheduleLocation] = useState<string>(initialLocation);
  const [locationSaving, setLocationSaving] = useState(false);
  const locationLoadedRef = useRef(initialLocation);
  // Resync when parent passes a new initial value (e.g. after a refresh).
  useEffect(() => {
    setScheduleLocation(initialLocation);
    locationLoadedRef.current = initialLocation;
  }, [initialLocation]);
  const undo = useUndoStack();
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  // Track dirtiness so SSE auto-refetch doesn't overwrite unsaved edits.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // Bubble dirty up so ShootSchedulePage's tab router can guard swaps.
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<EstimatedBudgetOut>(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/estimated-budget`,
        { fresh: true },
      );
      setOut(data);
      setRows(data.rows
        .sort((a, b) => a.row_order - b.row_order)
        .map((r) => ({ ...r, _key: _seq++ })));
      setDirty(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load estimated budget");
    } finally {
      setLoading(false);
    }
  }, [projectId, scheduleId]);

  useEffect(() => { load(); }, [load]);

  // SSE: refetch when a Daily Sheet save in another tab shifts GIVEN totals
  // for THIS schedule. We never auto-overwrite local unsaved edits — instead
  // patch only the given_total / remaining_total fields on rows so the live
  // GIVEN column updates without nuking the user's in-progress estimate cells.
  useProjectStream(
    projectId, "estimated-budget",
    useCallback(async (ev) => {
      const evScheduleId = (ev as unknown as { schedule_id?: string }).schedule_id;
      if (evScheduleId && evScheduleId !== scheduleId) return;
      try {
        const fresh = await api.get<EstimatedBudgetOut>(
          `/projects/${projectId}/shoot-schedules/${scheduleId}/estimated-budget`,
          { fresh: true },
        );
        // Always refresh the grand totals.
        setOut(fresh);
        if (dirtyRef.current) {
          // Patch only GIVEN/REMAINING on each row by id; leave the user's
          // unsaved estimate cells alone.
          const givens = new Map(fresh.rows.map((r) => [r.id, r] as const));
          setRows((prev) => prev.map((r) => {
            const g = givens.get(r.id);
            if (!g) return r;
            return {
              ...r,
              given_total: g.given_total,
              remaining_total: g.remaining_total,
            };
          }));
        } else {
          // Full re-hydrate keeps row_order changes from collaborators in sync.
          setRows(fresh.rows
            .sort((a, b) => a.row_order - b.row_order)
            .map((r) => ({ ...r, _key: _seq++ })));
        }
      } catch {
        // soft-fail; next user action retries
      }
    }, [projectId, scheduleId]),
  );

  // ── Cell change — recompute estimated_total locally for instant feedback ─
  const handleCellChange = useCallback(
    (rowKey: string | number, field: string, value: unknown) => {
      const key = typeof rowKey === "number" ? rowKey : Number(rowKey);
      setRows((prev) => prev.map((r) => {
        if (r._key !== key) return r;
        const patched = { ...r, [field]: value } as LocalRow;
        // Only DATA rows compute. Manual override skips the recompute.
        if (
          r.row_type === "DATA" && !r.is_manual_total &&
          (field === "nos" || field === "call_sheets" || field === "call_sheet_amount")
        ) {
          const n = num(field === "nos" ? value : patched.nos) || 1;
          const c = num(field === "call_sheets" ? value : patched.call_sheets) || 1;
          const csa = num(field === "call_sheet_amount" ? value : patched.call_sheet_amount);
          patched.estimated_total = csa > 0 ? Number((n * c * csa).toFixed(2)) : 0;
          patched.remaining_total = patched.estimated_total - (patched.given_total || 0);
        }
        return patched;
      }));
      setDirty(true);
    },
    [],
  );

  // ── Add row helpers (Phase 4 — 3-way dropdown) ───────────────────────
  // Common factory used by every "add" path.
  const _makeRow = useCallback((sectionName: string, rowType: LocalRow["row_type"]): LocalRow => {
    // Insert at the END of the section's row range so cashiers don't have
    // to scroll back up to find their new row.
    const sectionRows = rowsRef.current.filter((r) => r.section_name === sectionName);
    const lastInSection = sectionRows[sectionRows.length - 1];
    return {
      _key: _seq++,
      id: tempId(),
      schedule_id: scheduleId,
      section_name: sectionName,
      row_order: (lastInSection?.row_order ?? rowsRef.current[rowsRef.current.length - 1]?.row_order ?? 0) + 1,
      row_type: rowType,
      s_no: null,
      description: "",
      nos: null,
      call_sheets: null,
      call_sheet_amount: null,
      estimated_total: 0,
      is_manual_total: false,
      given_total: 0,
      is_hidden: false,
      is_locked: false,
      remaining_total: 0,
    };
  }, [scheduleId]);

  // Add a DATA row to a section. When `afterSubHeaderKey` is given, the row is
  // inserted at the END of that sub-heading's group (after its last DATA row,
  // before the next SUB_HEADER / TOTAL / SPACER) — i.e. hierarchical adding.
  const addRowToSection = useCallback((sectionName: string, afterSubHeaderKey?: number) => {
    const newRow = _makeRow(sectionName, "DATA");
    setRows((prev) => {
      const next = [...prev];
      let insertIdx: number;
      if (afterSubHeaderKey != null) {
        const shIdx = prev.findIndex((r) => r._key === afterSubHeaderKey);
        if (shIdx === -1) {
          const lastIdx = prev.findLastIndex((r) => r.section_name === sectionName);
          insertIdx = lastIdx === -1 ? prev.length : lastIdx + 1;
        } else {
          // Walk past this sub-heading's own DATA rows; stop at the next
          // SUB_HEADER / TOTAL / SPACER or when the section changes.
          let j = shIdx + 1;
          while (
            j < prev.length &&
            prev[j].section_name === sectionName &&
            prev[j].row_type === "DATA"
          ) j++;
          insertIdx = j;
        }
      } else {
        const lastIdx = prev.findLastIndex((r) => r.section_name === sectionName);
        insertIdx = lastIdx === -1 ? prev.length : lastIdx + 1;
      }
      next.splice(insertIdx, 0, newRow);
      return next;
    });
    setDirty(true);
    undo.push({
      label: `Add row to ${sectionName}`,
      revert: () => setRows((prev) => prev.filter((x) => x._key !== newRow._key)),
    });
  }, [_makeRow, undo]);

  const addNewSection = useCallback((name: string) => {
    const trimmed = name.trim().toUpperCase();
    if (!trimmed) return;
    // Append a SUB_HEADER + one empty DATA row at the bottom of the grid.
    const header = _makeRow(trimmed, "SUB_HEADER");
    header.description = trimmed;
    const first = _makeRow(trimmed, "DATA");
    first.row_order = header.row_order + 1;
    setRows((prev) => [...prev, header, first]);
    setDirty(true);
    undo.push({
      label: `Add section "${trimmed}"`,
      revert: () => setRows((prev) =>
        prev.filter((x) => x._key !== header._key && x._key !== first._key),
      ),
    });
  }, [_makeRow, undo]);

  // Toggle a boolean property (`is_hidden` / `is_manual_total`) on a single
  // row. Dirty so the user has to Save to persist; matches the rest of the
  // grid's deferred-save behaviour.
  const togglePropertyOnRow = useCallback(
    (row: LocalRow, field: "is_hidden" | "is_manual_total") => {
      setRows((prev) => prev.map((r) =>
        r._key === row._key ? ({ ...r, [field]: !r[field] }) : r,
      ));
      setDirty(true);
    },
    [],
  );

  // Legacy keep — toolbar's "Add Row" default behaviour calls this. Now
  // delegates to addRowToSection picking the last section the user edited.
  const handleAddRow = useCallback(() => {
    const last = rowsRef.current[rowsRef.current.length - 1];
    addRowToSection(last?.section_name || "CUSTOM");
  }, [addRowToSection]);

  // Section → its sub-headings (SUB_HEADER rows within the section, e.g.
  // "MAKE-UP & HAIR DRESSER" inside BATTAS), so the Add menu can offer adding a
  // row under a specific sub-heading. Skips a section's self-named header.
  const sectionTree = useMemo(() => {
    const out: { name: string; subHeaders: { key: number; label: string }[] }[] = [];
    const byName = new Map<string, { name: string; subHeaders: { key: number; label: string }[] }>();
    for (const r of rows) {
      let sec = byName.get(r.section_name);
      if (!sec) { sec = { name: r.section_name, subHeaders: [] }; byName.set(r.section_name, sec); out.push(sec); }
      if (r.row_type === "SUB_HEADER") {
        const label = (r.description || "").trim();
        if (label && label.toUpperCase() !== r.section_name.toUpperCase()) {
          sec.subHeaders.push({ key: r._key, label });
        }
      }
    }
    return out;
  }, [rows]);

  const handleDeleteRow = useCallback(async (r: LocalRow) => {
    if (r.id.startsWith("tmp_")) {
      setRows((prev) => prev.filter((x) => x._key !== r._key));
      setDirty(true);
      setPendingDelete(null);
      return;
    }
    try {
      await api.delete(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/estimated-budget/${r.id}`,
      );
      await load();
      toast.success("Row deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setPendingDelete(null);
    }
  }, [projectId, scheduleId, load]);

  // Save Schedule Location to the existing PATCH endpoint on blur.
  // No-op if the value hasn't changed since the last successful load/save.
  const handleSaveLocation = useCallback(async () => {
    const trimmed = scheduleLocation.trim();
    if (trimmed === (locationLoadedRef.current ?? "").trim()) return;
    setLocationSaving(true);
    try {
      await api.patch(
        `/projects/${projectId}/shoot-schedules/${scheduleId}`,
        { location: trimmed },
      );
      locationLoadedRef.current = trimmed;
      onLocationSaved?.(trimmed);
      toast.success("Location saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save location failed");
    } finally {
      setLocationSaving(false);
    }
  }, [projectId, scheduleId, scheduleLocation, onLocationSaved]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const payload = {
        // Re-sequence row_order from the current array order so rows inserted
        // mid-section (e.g. under a sub-heading) persist in their visible spot.
        rows: rowsRef.current.map((r, i) => ({
          id: r.id.startsWith("tmp_") ? null : r.id,
          section_name: r.section_name,
          row_order: i,
          row_type: r.row_type,
          s_no: r.s_no,
          description: r.description,
          nos: r.nos,
          call_sheets: r.call_sheets,
          call_sheet_amount: r.call_sheet_amount,
          estimated_total: r.is_manual_total ? r.estimated_total : null,
          is_manual_total: r.is_manual_total,
          is_hidden: r.is_hidden,
          is_locked: r.is_locked,
        })),
      };
      const updated = await api.post<EstimatedBudgetOut>(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/estimated-budget/bulk-save`,
        payload,
      );
      setOut(updated);
      setRows(updated.rows
        .sort((a, b) => a.row_order - b.row_order)
        .map((r) => ({ ...r, _key: _seq++ })));
      undo.clear();
      setDirty(false);
      toast.success(`Saved — total ${fmtINR(updated.grand_estimated)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }, [projectId, scheduleId, undo]);

  // ── Columns ────────────────────────────────────────────────────────────
  const columns = useMemo<SheetColumn<LocalRow>[]>(() => {
    const cellLocked = (r: LocalRow) => !canEdit || r.row_type !== "DATA";
    const cols: SheetColumn<LocalRow>[] = [
      {
        key: "s_no", header: "S.NO", type: "text", width: 60,
        locked: (r) => !canEdit || r.row_type !== "DATA",
        cellClass: "text-center font-mono tabular-nums text-muted-foreground text-[11px]",
      },
      {
        key: "description", header: "DETAILS", type: "text", width: 360,
        // Seeded rows can't be renamed (preserves the standard format). Custom
        // rows (is_locked=false) can.
        locked: (r) => !canEdit || (r.row_type === "DATA" && r.is_locked) || r.row_type === "SPACER",
        cellClass: (r) =>
          r.row_type === "SUB_HEADER" ? "font-semibold uppercase tracking-wide text-foreground" :
          r.row_type === "TOTAL" ? "font-bold uppercase tracking-wide text-foreground" :
                                    "",
      },
      {
        key: "nos", header: "NO'S", type: "number", width: 80,
        locked: cellLocked,
        cellClass: "text-right font-mono tabular-nums",
        placeholder: "0",
      },
      {
        key: "call_sheets", header: "CALL SHEETS", type: "number", width: 100,
        locked: cellLocked,
        cellClass: "text-right font-mono tabular-nums",
        placeholder: "0",
      },
      {
        key: "call_sheet_amount", header: "CALL SHEET AMOUNT", type: "number", money: true, width: 140,
        locked: cellLocked,
        cellClass: "text-right font-mono tabular-nums",
        placeholder: "0.00",
      },
      {
        // When is_manual_total flag is on, switch this from a computed
        // display to a free-form number input so the user can type any value.
        key: "estimated_total",
        header: "ESTIMATED TOTAL",
        type: "number",
        money: true,
        width: 150,
        locked: (r) => !canEdit || r.row_type !== "DATA" || !r.is_manual_total,
        cellClass: (r) =>
          r.row_type === "TOTAL"
            ? "text-right font-mono tabular-nums font-bold bg-blue-100 text-blue-900"
            : r.is_manual_total
              ? "text-right font-mono tabular-nums font-semibold bg-amber-50/40"
              : "text-right font-mono tabular-nums font-semibold",
        // For non-manual rows we still want a formatted INR display rather
        // than the raw number — render path picks `format` over `placeholder`.
        format: (v) => fmtINR(typeof v === "number" ? v : null),
      },
      {
        key: "given_total", header: "SPENT", type: "action", width: 130,
        render: (r) => {
          if (r.row_type !== "DATA") {
            return null;
          }
          const display = fmtINR(r.given_total);
          if (!r.given_total || r.given_total === 0) {
            return (
              <span className="block text-right font-mono tabular-nums text-muted-foreground/70 pr-2">
                {display}
              </span>
            );
          }
          return (
            <GivenHistoryPopover
              projectId={projectId}
              scheduleId={scheduleId}
              estimatedRowId={r.id}
              description={r.description || ""}
            >
              <button
                type="button"
                className="block w-full text-right font-mono tabular-nums text-blue-700 hover:underline pr-2"
                title="Click to see which days contributed"
              >
                {display}
              </button>
            </GivenHistoryPopover>
          );
        },
        cellClass: "bg-secondary/30 p-0",
      },
      {
        key: "remaining_total", header: "REMAINING", type: "computed", width: 140,
        compute: (r) => {
          if (r.row_type !== "DATA") return null;
          return (r.estimated_total || 0) - (r.given_total || 0);
        },
        format: (v) => fmtINR(typeof v === "number" ? v : null),
        cellClass: (r) => {
          const rem = (r.estimated_total || 0) - (r.given_total || 0);
          return `text-right font-mono tabular-nums font-semibold ${
            rem < 0 ? "text-red-600 bg-red-50" : "text-emerald-700"
          }`;
        },
      },
    ];

    if (canEdit) {
      cols.push({
        key: "_actions", header: "", type: "action", width: 44,
        render: (r) => {
          if (r.row_type !== "DATA") return null;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground"
                  aria-label="Row actions"
                >
                  <MoreHorizontal size={12} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  className="text-[12px]"
                  onSelect={() => togglePropertyOnRow(r, "is_hidden")}
                >
                  {r.is_hidden ? <Eye size={11} /> : <EyeOff size={11} />}
                  {r.is_hidden ? "Show row" : "Hide row"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-[12px]"
                  onSelect={() => togglePropertyOnRow(r, "is_manual_total")}
                  title="When on, ESTIMATED TOTAL accepts a typed value instead of auto-computing from NO'S × CS × CSA"
                >
                  <Calculator size={11} />
                  {r.is_manual_total ? "Auto-compute total" : "Manual override total"}
                </DropdownMenuItem>
                {!r.is_locked && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-[12px]"
                      variant="destructive"
                      onSelect={() => setPendingDelete(r)}
                    >
                      <Trash2 size={11} /> Delete row
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      });
    }

    return cols;
  }, [canEdit, togglePropertyOnRow]);

  // Row-class overlay for SUB_HEADER (gray) / TOTAL (blue) / SPACER (blank) /
  // hidden rows (muted strikethrough so the user can still see + un-hide).
  const wrappedColumns = useMemo<SheetColumn<LocalRow>[]>(() => columns.map((col) => {
    const orig = col.cellClass;
    const next: SheetColumn<LocalRow>["cellClass"] = (r: LocalRow) => {
      const base = typeof orig === "function" ? orig(r) : (orig ?? "");
      let bg = "";
      if (r.row_type === "TOTAL") bg = "bg-blue-100";
      else if (r.row_type === "SUB_HEADER") bg = "bg-gray-200/70";
      else if (r.row_type === "SPACER") bg = "bg-transparent";
      if (r.is_hidden) bg = `${bg} opacity-50`;
      return [base, bg].filter(Boolean).join(" ");
    };
    return { ...col, cellClass: next };
  }), [columns]);

  if (loading) {
    return (
      <div className="flex items-center justify-center flex-1 text-muted-foreground text-[12px]">
        Loading estimated budget…
      </div>
    );
  }

  if (!out) return null;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-border bg-card flex-shrink-0">
        <Receipt size={13} className="text-muted-foreground" />
        <span className="text-[12px] font-medium">Estimated Budget</span>
        {/* Schedule-level Location. Saved via PATCH on blur. */}
        <div className="ml-3 flex items-center gap-1.5">
          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Location</Label>
          <Input
            value={scheduleLocation}
            onChange={(e) => setScheduleLocation(e.target.value)}
            onBlur={handleSaveLocation}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
            }}
            placeholder="Hyderabad Schedule"
            disabled={!canEdit || locationSaving}
            className="h-7 text-[12px] w-56"
          />
        </div>
        {(out.unlinked_daily_count ?? 0) > 0 && (
          <button
            type="button"
            onClick={() => toast(
              `${out.unlinked_daily_count} daily row(s) have no estimated link. Their amounts contribute to each day's TOTAL AMOUNT but NOT to any SPENT/REMAINING here. Open a Daily Sheet → use the row's Link dropdown to attach an estimated row.`,
              { duration: 8000 },
            )}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-800 text-[10px] uppercase tracking-wide hover:bg-amber-100"
            title="Click for details"
          >
            <span>⚠</span>
            <span>{out.unlinked_daily_count} unlinked daily row{out.unlinked_daily_count === 1 ? "" : "s"}</span>
          </button>
        )}
        <span className="text-[11px] text-muted-foreground ml-2">
          NO'S × CALL SHEETS × CALL SHEET AMOUNT = ESTIMATED TOTAL.
        </span>
        <div className="ml-auto flex items-center gap-2">
          {canEdit && (
            <>
              {/* 3-way Add Row dropdown (spec §18). */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" title="Add a row or section">
                    <Plus size={12} /> Add <ChevronDown size={10} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 max-h-[60vh] overflow-y-auto">
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Add row to section / sub-heading
                  </DropdownMenuLabel>
                  {sectionTree.length === 0 && (
                    <DropdownMenuItem disabled className="text-[11px] text-muted-foreground">
                      No sections yet
                    </DropdownMenuItem>
                  )}
                  {sectionTree.map((sec) => (
                    <Fragment key={sec.name}>
                      <DropdownMenuItem
                        className="text-[12px]"
                        onSelect={() => addRowToSection(sec.name)}
                      >
                        <Plus size={11} /> <span className="truncate font-medium">{sec.name}</span>
                      </DropdownMenuItem>
                      {sec.subHeaders.map((sh) => (
                        <DropdownMenuItem
                          key={sh.key}
                          className="text-[12px] pl-7"
                          onSelect={() => addRowToSection(sec.name, sh.key)}
                        >
                          <Plus size={11} />
                          <span className="truncate text-muted-foreground">↳ {sh.label}</span>
                        </DropdownMenuItem>
                      ))}
                    </Fragment>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-[12px]"
                    onSelect={() => { setNewSectionName(""); setNewSectionOpen(true); }}
                  >
                    <FolderPlus size={11} /> New section…
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-[12px]"
                    onSelect={() => setApplyTemplateOpen(true)}
                  >
                    <BookOpen size={11} /> Rows from template…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {undo.canUndo && (
                <Button size="sm" variant="outline" onClick={() => undo.undo()}>
                  <Undo2 size={12} /> Undo ({undo.size})
                </Button>
              )}
              <Button
                size="sm" variant="outline"
                onClick={() => setSaveTemplateOpen(true)}
                disabled={dirty}
                title={dirty ? "Save your changes first" : "Snapshot this row structure for reuse"}
              >
                <FileDown size={12} /> Save as Template
              </Button>
            </>
          )}
          <Button
            size="sm" variant="outline"
            onClick={() => api.download(
              `/projects/${projectId}/shoot-schedules/${scheduleId}/estimated-budget.xlsx`,
              `estimated-budget.xlsx`,
            ).catch((e) => toast.error(e instanceof Error ? e.message : "Download failed"))}
            title="Export this Estimated Budget as .xlsx"
          >
            <Download size={12} /> Export
          </Button>
          {canEdit && (
            <Button
              size="sm"
              variant={dirty ? "default" : "outline"}
              disabled={saving || !dirty}
              onClick={handleSave}
            >
              <Save size={12} /> {saving ? "Saving…" : dirty ? "Save All" : "Saved"}
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0">
        <EditableSheet<LocalRow>
          columns={wrappedColumns}
          rows={rows}
          rowKey={(r) => r._key}
          onCellChange={handleCellChange}
          sectionOf={(r) => r.section_name}
          storageKey={`estimated-budget-${scheduleId}`}
        />
      </div>

      {/* Sticky footer grand totals */}
      <div className="border-t-2 border-border bg-secondary/40 flex-shrink-0 px-4 py-2 grid grid-cols-3 gap-3 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="uppercase tracking-wide text-muted-foreground">Estimated</span>
          <span className="font-mono tabular-nums font-bold text-foreground">
            {fmtINRZero(out.grand_estimated)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="uppercase tracking-wide text-muted-foreground">Spent</span>
          <span className="font-mono tabular-nums text-muted-foreground">
            {fmtINRZero(out.grand_given)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="uppercase tracking-wide text-muted-foreground">Remaining</span>
          <span className={`font-mono tabular-nums font-bold ${
            out.grand_remaining < 0 ? "text-red-700" : "text-emerald-700"
          }`}>
            {fmtINRZero(out.grand_remaining)}
          </span>
        </div>
      </div>

      <Dialog open={newSectionOpen} onOpenChange={(o) => !o && setNewSectionOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New Section</DialogTitle>
            <DialogDescription>
              Starts a new section with one editable row. You can add more rows
              to the section from the <strong>Add</strong> dropdown after saving.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2 space-y-2">
            <Label className="text-xs">Section Name</Label>
            <Input
              autoFocus value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newSectionName.trim()) {
                  addNewSection(newSectionName);
                  setNewSectionOpen(false);
                }
              }}
              placeholder="POST PRODUCTION"
            />
            <p className="text-[11px] text-muted-foreground">
              Section name is uppercased automatically to match the standard
              template style.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewSectionOpen(false)}>Cancel</Button>
            <Button
              onClick={() => { addNewSection(newSectionName); setNewSectionOpen(false); }}
              disabled={!newSectionName.trim()}
            >
              Add Section
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SaveAsTemplateDialog
        open={saveTemplateOpen}
        onClose={() => setSaveTemplateOpen(false)}
        scheduleId={scheduleId}
      />
      <ApplyTemplateDialog
        open={applyTemplateOpen}
        onClose={() => setApplyTemplateOpen(false)}
        applyMode="overwrite"
        projectId={projectId}
        scheduleId={scheduleId}
        onApplied={load}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete row?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{pendingDelete?.description || "(blank)"}&quot; will be
              removed from the Estimated Budget. Standard template rows are
              protected and cannot be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => pendingDelete && handleDeleteRow(pendingDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}


// ── Day-history popover for the GIVEN cell ───────────────────────────────
//
// Opens on click. Fetches once per open via the per-row /history endpoint.
// Shows each contributing day with date + amount + submit/lock status.

interface PopoverProps {
  projectId: string;
  scheduleId: string;
  estimatedRowId: string;
  description: string;
  children: React.ReactNode;
}

function GivenHistoryPopover({
  projectId, scheduleId, estimatedRowId, description, children,
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<EstimatedRowHistory | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBusy(true);
    api
      .get<EstimatedRowHistory>(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/estimated-budget/${estimatedRowId}/history`,
        { fresh: true },
      )
      .then(setHistory)
      .catch((err) =>
        toast.error(err instanceof Error ? err.message : "Failed to load history"),
      )
      .finally(() => setBusy(false));
  }, [open, projectId, scheduleId, estimatedRowId]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="px-3 py-2 border-b border-border">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
            Day contributions
          </p>
          <p className="text-[12px] font-semibold truncate">{description}</p>
        </div>
        {busy ? (
          <div className="text-center text-[11px] text-muted-foreground py-4">
            Loading…
          </div>
        ) : !history || history.contributions.length === 0 ? (
          <div className="text-center text-[11px] text-muted-foreground py-4">
            No day has contributed yet.
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-[12px]">
              <thead className="bg-secondary/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5 text-left">Day</th>
                  <th className="px-3 py-1.5 text-left">Date</th>
                  <th className="px-3 py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {history.contributions.map((c) => (
                  <tr key={c.shoot_day_id} className="border-t border-border">
                    <td className="px-3 py-1.5">
                      <span className="font-mono tabular-nums">{c.day_number}</span>
                      {c.is_locked && (
                        <Lock size={9} className="inline ml-1 text-emerald-600" />
                      )}
                      {c.is_submitted && !c.is_locked && (
                        <CheckCircle2 size={9} className="inline ml-1 text-blue-600" />
                      )}
                      {!c.is_submitted && !c.is_locked && (
                        <Clock size={9} className="inline ml-1 text-muted-foreground" />
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-muted-foreground">
                      {c.shoot_date}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                      {new Intl.NumberFormat("en-IN", {
                        style: "currency", currency: "INR", maximumFractionDigits: 0,
                      }).format(c.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-secondary/30 border-t-2 border-border">
                <tr>
                  <td colSpan={2} className="px-3 py-1.5 uppercase text-[10px] font-bold tracking-wide">
                    Total Spent
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums font-bold">
                    {new Intl.NumberFormat("en-IN", {
                      style: "currency", currency: "INR", maximumFractionDigits: 0,
                    }).format(history.total_given)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
