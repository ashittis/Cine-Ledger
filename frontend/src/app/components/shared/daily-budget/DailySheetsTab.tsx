"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { useConfirm } from "@/app/context/ConfirmDialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  DialogDescription,
} from "@/app/components/ui/dialog";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { toast } from "sonner";
import {
  Save, Send, Lock, Trash2, Plus, CheckCircle2, Circle, AlertCircle,
  Link2, Unlink, Ban, Wrench, Download, ChevronDown,
} from "lucide-react";
import { api } from "@/app/lib/api";
import { formatINROrDash as fmtINR } from "@/app/lib/formatters";
import { SHEET_EDIT_ROLES, CORRECTION_ROLES } from "@/app/lib/roles";
import { useAuth } from "@/app/context/AuthContext";
import type { ShootDay } from "./ShootScheduleGrid";

// ── Types matching backend DailyBudgetSheetOut ──────────────────────────

export type DailyRowType = "DATA" | "SUB_HEADER" | "TOTAL" | "SPACER";

export interface DBSRow {
  id: string;
  section_id: string;
  sheet_id: string;
  row_order: number;
  row_type: DailyRowType;
  s_no: number | null;
  description: string;
  nos: number | null;
  call_sheets: number | null;
  call_sheet_amount: number | null;
  total_amount: number | null;
  is_manual_total: boolean;
  is_locked: boolean;
  notes: string | null;
  // Phase 2 linkage fields.
  estimated_row_id: string | null;
  cs_linked_to_day: boolean;
  is_not_applicable: boolean;
}

export interface DBSSection {
  id: string;
  sheet_id: string;
  section_name: string;
  section_order: number;
  color_class: string | null;
  is_locked: boolean;
  rows: DBSRow[];
}

export interface DBSSheet {
  id: string;
  shoot_day_id: string;
  project_id: string;
  shoot_date: string;
  shoot_start_time: string | null;
  pack_up_time: string | null;
  notes: string | null;
  is_submitted: boolean;
  submitted_at: string | null;
  submitted_by: string | null;
  sections: DBSSection[];
  grand_total: number;
}

interface LocalRow extends DBSRow {
  _key: number;
  /** carried for sectionOf clustering */
  section_name: string;
}

let _seq = 1;


const num = (v: unknown) =>
  v === null || v === undefined || v === "" ? 0 : Number(v) || 0;

const todayISO = () => new Date().toISOString().slice(0, 10);


// ── Day pill ────────────────────────────────────────────────────────────

interface PillProps {
  day: ShootDay;
  active: boolean;
  onClick: () => void;
}

function DayPill({ day, active, onClick }: PillProps) {
  const t = todayISO();
  const Icon =
    day.is_locked ? Lock :
    day.shoot_date === t ? Circle :
    day.shoot_date < t ? AlertCircle :
                        Circle;
  const tone =
    day.is_locked ? "text-emerald-600" :
    day.shoot_date === t ? "text-blue-600" :
    day.shoot_date < t ? "text-amber-600" :
                        "text-muted-foreground";
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-full border text-[11px] flex-shrink-0 transition-colors ${
        active
          ? "border-primary bg-primary/10 font-semibold text-foreground"
          : "border-border hover:bg-secondary/40 text-muted-foreground"
      }`}
    >
      <Icon size={11} className={tone} />
      <span>Day {day.day_number}</span>
      <span className="text-muted-foreground/70">
        · {new Date(day.shoot_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
      </span>
    </button>
  );
}

// ── Component ───────────────────────────────────────────────────────────

interface Props {
  days: ShootDay[];
  projectId: string;
  scheduleId: string;
  /** Called after a new day is created so the parent refetches `days`. */
  onDayAdded?: () => void | Promise<void>;
  /** Notify parent when local dirty state flips. Lets the parent's tab
   * router show a "discard unsaved changes?" guard before swapping us out. */
  onDirtyChange?: (dirty: boolean) => void;
}

export function DailySheetsTab({ days, projectId, scheduleId, onDayAdded, onDirtyChange }: Props) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const canEdit = !!user && SHEET_EDIT_ROLES.has(user.role);
  const canCorrect = !!user && CORRECTION_ROLES.has(user.role);

  const [activeDayId, setActiveDayId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<DBSSheet | null>(null);
  const [rows, setRows] = useState<LocalRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<LocalRow | null>(null);
  // Phase 4 — accountant correction dialog state.
  const [correctRow, setCorrectRow] = useState<LocalRow | null>(null);
  const [correctAmount, setCorrectAmount] = useState<string>("");
  const [correctReason, setCorrectReason] = useState<string>("");
  const [correctBusy, setCorrectBusy] = useState(false);
  // Day Details card local state — persists with the rest of the sheet on
  // Save / Submit. Always mirrors server state immediately after a fresh load.
  const [dayLocation, setDayLocation] = useState<string>("");
  const [shootDate, setShootDate] = useState<string>("");
  const [shootStart, setShootStart] = useState<string>("");
  const [packUp, setPackUp] = useState<string>("");
  // Dirty-guard: when the user clicks a different day pill (or any action
  // that would discard local edits) we stash the intended action here and
  // open a confirm dialog. `pendingAction` runs after the user picks
  // Save & Switch / Discard & Switch.
  const [pendingAction, setPendingAction] = useState<{
    label: string;
    run: () => void | Promise<void>;
  } | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  // Refs so handleSave can read latest values without re-binding on every keystroke.
  const dayLocationRef = useRef(dayLocation); dayLocationRef.current = dayLocation;
  const shootDateRef = useRef(shootDate); shootDateRef.current = shootDate;
  const shootStartRef = useRef(shootStart); shootStartRef.current = shootStart;
  const packUpRef = useRef(packUp); packUpRef.current = packUp;
  const dirtyRef = useRef(dirty); dirtyRef.current = dirty;
  // Bubble dirty state up so the parent ShootSchedulePage can guard tab
  // swaps. Fire only on edge transitions to avoid render-storming the
  // parent on every keystroke.
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  // Auto-pick the first day on first mount / when days appear.
  useEffect(() => {
    if (!activeDayId && days.length) setActiveDayId(days[0].id);
  }, [days, activeDayId]);

  const activeDay = useMemo(
    () => days.find((d) => d.id === activeDayId) ?? null,
    [days, activeDayId],
  );

  // ── Load sheet for the active day ────────────────────────────────────
  const loadSheet = useCallback(async () => {
    if (!activeDayId || !projectId) { setSheet(null); setRows([]); return; }
    setLoading(true);
    try {
      const s = await api.get<DBSSheet>(
        `/projects/${projectId}/shoot-days/${activeDayId}/daily-budget`,
        { fresh: true },
      );
      setSheet(s);
      const flat: LocalRow[] = [];
      for (const sec of s.sections.sort((a, b) => a.section_order - b.section_order)) {
        for (const r of sec.rows.sort((a, b) => a.row_order - b.row_order)) {
          flat.push({ ...r, _key: _seq++, section_name: sec.section_name });
        }
      }
      setRows(flat);
      // Seed Day Details from the freshly-loaded sheet + day.
      const matchingDay = days.find((d) => d.id === activeDayId);
      setDayLocation(matchingDay?.location ?? "");
      setShootDate(matchingDay?.shoot_date ?? "");
      setShootStart(s.shoot_start_time ?? "");
      setPackUp(s.pack_up_time ?? "");
      setDirty(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load sheet");
    } finally {
      setLoading(false);
    }
  }, [projectId, activeDayId, days]);

  useEffect(() => { loadSheet(); }, [loadSheet]);

  // ── Cell change — recompute total_amount + honour CS-link / N/A locally ─
  const handleCellChange = useCallback(
    (rowKey: string | number, field: string, value: unknown) => {
      const key = typeof rowKey === "number" ? rowKey : Number(rowKey);
      setRows((prev) => prev.map((r) => {
        if (r._key !== key) return r;
        const patched = { ...r, [field]: value } as LocalRow;
        if (r.row_type !== "DATA") return patched;
        if (patched.is_not_applicable) {
          patched.total_amount = 0;
          return patched;
        }
        if (
          !r.is_manual_total &&
          (field === "nos" || field === "call_sheets" || field === "call_sheet_amount")
        ) {
          const n = num(field === "nos" ? value : patched.nos) || 1;
          // CS-linked rows mirror the shoot_day's no_of_call_sheets — the
          // server enforces this on save; preview the same locally.
          const c = patched.cs_linked_to_day
            ? num(activeDay?.no_of_call_sheets) || 1
            : num(field === "call_sheets" ? value : patched.call_sheets) || 1;
          const csa = num(field === "call_sheet_amount" ? value : patched.call_sheet_amount);
          patched.total_amount = csa > 0 ? Number((n * c * csa).toFixed(2)) : null;
        }
        return patched;
      }));
      setDirty(true);
    },
    [activeDay],
  );

  // Toggle CS-link on a single row. When linking, the call_sheets cell
  // immediately mirrors the shoot_day's CS count.
  const toggleCSLink = useCallback((row: LocalRow) => {
    setRows((prev) => prev.map((r) => {
      if (r._key !== row._key) return r;
      const next = !r.cs_linked_to_day;
      const patched = { ...r, cs_linked_to_day: next } as LocalRow;
      if (next && activeDay) {
        patched.call_sheets = Number(activeDay.no_of_call_sheets) || 1;
      }
      // Recompute total if not manual.
      if (!r.is_manual_total && !patched.is_not_applicable) {
        const n = num(patched.nos) || 1;
        const c = num(patched.call_sheets) || 1;
        const csa = num(patched.call_sheet_amount);
        patched.total_amount = csa > 0 ? Number((n * c * csa).toFixed(2)) : null;
      }
      return patched;
    }));
    setDirty(true);
  }, [activeDay]);

  // Toggle N/A on a single row. When N/A, total_amount is forced to 0 and
  // contributes 0 to the linked estimated row's GIVEN.
  const toggleNotApplicable = useCallback((row: LocalRow) => {
    setRows((prev) => prev.map((r) => {
      if (r._key !== row._key) return r;
      const next = !r.is_not_applicable;
      const patched = { ...r, is_not_applicable: next } as LocalRow;
      if (next) patched.total_amount = 0;
      return patched;
    }));
    setDirty(true);
  }, []);

  // Save helpers must be declared BEFORE handleAddRow / handleDeleteRow,
  // which call them. Hoisting here keeps the dependency arrows clean.
  const buildSavePayload = useCallback(() => ({
    rows: rowsRef.current
      .filter((r) => r.row_type === "DATA")
      .map((r) => ({
        id: r.id,
        description: r.description,
        nos: r.nos,
        call_sheets: r.call_sheets,
        call_sheet_amount: r.call_sheet_amount,
        total_amount: r.is_manual_total ? r.total_amount : null,
        is_manual_total: r.is_manual_total,
        notes: r.notes,
        estimated_row_id: r.estimated_row_id,
        cs_linked_to_day: r.cs_linked_to_day,
        is_not_applicable: r.is_not_applicable,
      })),
    shoot_start_time: shootStartRef.current || null,
    pack_up_time: packUpRef.current || null,
    notes: sheet?.notes ?? null,
    shoot_day_location: dayLocationRef.current ?? "",
    shoot_date: shootDateRef.current || null,
  }), [sheet]);

  const hydrateFromSheet = useCallback((updated: DBSSheet) => {
    setSheet(updated);
    const flat: LocalRow[] = [];
    for (const sec of updated.sections.sort((a, b) => a.section_order - b.section_order)) {
      for (const r of sec.rows.sort((a, b) => a.row_order - b.row_order)) {
        flat.push({ ...r, _key: _seq++, section_name: sec.section_name });
      }
    }
    setRows(flat);
    setShootStart(updated.shoot_start_time ?? "");
    setPackUp(updated.pack_up_time ?? "");
  }, []);

  // ── Add custom row to a section ───────────────────────────────────────
  // CRITICAL: the add-row endpoint returns the full sheet, and we replace
  // local state with the response — which would silently drop the user's
  // unsaved edits on other rows. Auto-save first when dirty so all current
  // values reach the server before the response overwrites local state.
  const handleAddRow = useCallback(async (sectionId: string, afterRowId?: string) => {
    if (!activeDayId) return;
    try {
      if (dirtyRef.current) {
        await api.post<DBSSheet>(
          `/projects/${projectId}/shoot-days/${activeDayId}/daily-budget/bulk-save`,
          buildSavePayload(),
        );
      }
      const qs = afterRowId ? `?after_row_id=${encodeURIComponent(afterRowId)}` : "";
      const s = await api.post<DBSSheet>(
        `/projects/${projectId}/shoot-days/${activeDayId}/daily-budget/sections/${sectionId}/add-row${qs}`,
        {},
      );
      hydrateFromSheet(s);
      setDirty(false);
      toast.success("Row added");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Add row failed");
    }
  }, [projectId, activeDayId, buildSavePayload, hydrateFromSheet]);

  const handleDeleteRow = useCallback(async (row: LocalRow) => {
    if (!activeDayId) return;
    try {
      await api.delete(
        `/projects/${projectId}/shoot-days/${activeDayId}/daily-budget/rows/${row.id}`,
      );
      await loadSheet();
      toast.success("Row deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setPendingDelete(null);
    }
  }, [projectId, activeDayId, loadSheet]);

  // ── Accountant correction (Phase 4) ─────────────────────────────────
  const openCorrection = useCallback((row: LocalRow) => {
    setCorrectRow(row);
    setCorrectAmount(String(row.total_amount ?? 0));
    setCorrectReason("");
  }, []);

  const submitCorrection = useCallback(async () => {
    if (!correctRow || !activeDayId) return;
    const amt = Number(correctAmount);
    const reason = correctReason.trim();
    if (Number.isNaN(amt) || amt < 0) {
      toast.error("Enter a non-negative amount");
      return;
    }
    if (!reason) {
      toast.error("Correction reason is required");
      return;
    }
    setCorrectBusy(true);
    try {
      const updated = await api.post<DBSSheet>(
        `/projects/${projectId}/shoot-days/${activeDayId}/daily-budget/rows/${correctRow.id}/correct`,
        { new_total_amount: amt, reason },
      );
      setSheet(updated);
      const flat: LocalRow[] = [];
      for (const sec of updated.sections.sort((a, b) => a.section_order - b.section_order)) {
        for (const r of sec.rows.sort((a, b) => a.row_order - b.row_order)) {
          flat.push({ ...r, _key: _seq++, section_name: sec.section_name });
        }
      }
      setRows(flat);
      toast.success(
        `Corrected '${correctRow.description}' to ${fmtINR(amt)}. Reason saved to audit log.`,
      );
      setCorrectRow(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Correction failed");
    } finally {
      setCorrectBusy(false);
    }
  }, [correctRow, correctAmount, correctReason, projectId, activeDayId]);

  // ── Save / Submit ────────────────────────────────────────────────────
  // `buildSavePayload` + `hydrateFromSheet` are hoisted above
  // `handleAddRow` (they're consumed there too).

  const handleSave = useCallback(async () => {
    if (!activeDayId) return;
    setSaving(true);
    try {
      const updated = await api.post<DBSSheet>(
        `/projects/${projectId}/shoot-days/${activeDayId}/daily-budget/bulk-save`,
        buildSavePayload(),
      );
      hydrateFromSheet(updated);
      setDirty(false);
      toast.success(`Saved — total ${fmtINR(updated.grand_total)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }, [projectId, activeDayId, buildSavePayload, hydrateFromSheet]);

  const handleSubmit = useCallback(async () => {
    if (!activeDayId) return;
    setSaving(true);
    // Track whether the save half succeeded so the error toast can be
    // specific: if save persisted but submit failed (e.g. day got locked
    // by a collaborator mid-flight), the user MUST know their rows are
    // safe — otherwise they retry the submit and panic when it fails again.
    let saveSucceeded = false;
    let savedSheet: DBSSheet | null = null;
    try {
      savedSheet = await api.post<DBSSheet>(
        `/projects/${projectId}/shoot-days/${activeDayId}/daily-budget/bulk-save`,
        buildSavePayload(),
      );
      saveSucceeded = true;
      const updated = await api.post<DBSSheet>(
        `/projects/${projectId}/shoot-days/${activeDayId}/daily-budget/submit`,
        {},
      );
      hydrateFromSheet(updated);
      setDirty(false);
      toast.success(`Day submitted — total ${fmtINR(updated.grand_total)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      if (saveSucceeded && savedSheet) {
        // Rows ARE persisted; hydrate from the save response so the user
        // sees their work + dirty clears. Submit can be retried later.
        hydrateFromSheet(savedSheet);
        setDirty(false);
        toast.error(`Saved, but couldn't submit: ${msg}`);
      } else {
        toast.error(`Save failed — nothing submitted: ${msg}`);
      }
    } finally {
      setSaving(false);
    }
  }, [projectId, activeDayId, buildSavePayload, hydrateFromSheet]);

  // ── Dirty-guard wrapper ──────────────────────────────────────────────
  // Any action that would replace local state (switch day, add server-side
  // row, switch tab) routes through here. If the editor is clean we run
  // immediately; if it's dirty we open a confirm dialog with three
  // outcomes: Save & Continue / Discard & Continue / Cancel.
  const guardedRun = useCallback(
    (label: string, run: () => void | Promise<void>) => {
      if (!dirty) {
        void run();
        return;
      }
      setPendingAction({ label, run });
    },
    [dirty],
  );

  // Create one shoot day (auto-dated on the server) + seed its sheet, then open
  // it. The day's date/details are filled right here on the daily sheet.
  const handleAddDay = useCallback(() => {
    guardedRun("add a new day", async () => {
      try {
        const newDay = await api.post<{ id: string }>(
          `/projects/${projectId}/shoot-schedules/${scheduleId}/days/add-single`,
          {},
        );
        await onDayAdded?.();
        setActiveDayId(newDay.id);
        toast.success("Day added — fill in its details and sheet below");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Add day failed");
      }
    });
  }, [guardedRun, projectId, scheduleId, onDayAdded]);

  // Delete the active shoot day (and its daily sheet). Discards any unsaved
  // edits on it (the day is going away anyway), so it skips the dirty-guard.
  const handleDeleteDay = useCallback(async () => {
    if (!activeDay) return;
    const ok = await confirm({
      title: `Delete Day ${activeDay.day_number}?`,
      description: `Day ${activeDay.day_number} (${activeDay.shoot_date}) and its daily sheet will be removed.`,
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    try {
      await api.delete(`/projects/${projectId}/shoot-days/${activeDay.id}`);
      setDirty(false);
      setActiveDayId(null); // auto-picks the first remaining day after refresh
      await onDayAdded?.();
      toast.success("Day deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  }, [activeDay, confirm, projectId, onDayAdded]);

  // Sections + their sub-headings (SUB_HEADER rows) — drives the hierarchical
  // "+ Add" dropdown so a row can be added under a specific sub-heading.
  const sectionTree = useMemo(() => {
    return (sheet?.sections ?? [])
      .slice()
      .sort((a, b) => a.section_order - b.section_order)
      .map((sec) => ({
        id: sec.id,
        name: sec.section_name,
        subHeaders: rows
          .filter((r) => r.section_name === sec.section_name && r.row_type === "SUB_HEADER")
          .map((r) => ({ id: r.id, label: (r.description || "").trim() || "(unnamed)" }))
          .filter((sh) => sh.label.toUpperCase() !== sec.section_name.toUpperCase()),
      }));
  }, [sheet, rows]);

  // ── Computed write-lock state ─────────────────────────────────────────
  const sheetLocked = !!activeDay?.is_locked;
  const sheetSubmitted = !!sheet?.is_submitted;
  const cellsLocked = !canEdit || sheetLocked;

  // ── Columns ───────────────────────────────────────────────────────────
  const columns = useMemo<SheetColumn<LocalRow>[]>(() => {
    const cols: SheetColumn<LocalRow>[] = [
      {
        key: "s_no", header: "#", type: "computed", width: 50,
        compute: (r) => r.s_no,
        format: (v) => v === null || v === undefined ? "" : String(v),
        cellClass: "text-center font-mono tabular-nums text-muted-foreground text-[11px]",
      },
      {
        key: "description", header: "Description", type: "text", width: 440,
        locked: (r) => cellsLocked || r.row_type !== "DATA" || r.is_locked,
        cellClass: (r) =>
          r.row_type === "SUB_HEADER" ? "font-semibold uppercase tracking-wide text-foreground" :
          r.row_type === "TOTAL" ? "font-bold uppercase tracking-wide text-foreground" :
          r.is_not_applicable ? "text-muted-foreground line-through" :
                                    "",
      },
      // Inline linkage indicator: a small chip whose presence signals the row
      // is wired into an estimated row (and so its total bubbles into GIVEN).
      {
        key: "_link", header: "Linked", type: "action", width: 64,
        render: (r) => {
          if (r.row_type !== "DATA") return null;
          if (!r.estimated_row_id) {
            return (
              <span
                className="text-[10px] text-muted-foreground/60 italic"
                title="Not linked to an estimated row — contributes 0 to GIVEN"
              >
                —
              </span>
            );
          }
          return (
            <span
              className="inline-flex items-center gap-0.5 text-[10px] text-emerald-700"
              title="Linked to an estimated row — total feeds GIVEN"
            >
              <Link2 size={10} /> est
            </span>
          );
        },
      },
      {
        key: "nos", header: "No's", type: "number", width: 70,
        locked: (r) => cellsLocked || r.row_type !== "DATA" || r.is_not_applicable,
        cellClass: "text-right font-mono tabular-nums",
        placeholder: "0",
      },
      {
        key: "call_sheets", header: "Call Sheets", type: "number", width: 100,
        locked: (r) => cellsLocked || r.row_type !== "DATA" || r.is_not_applicable || r.cs_linked_to_day,
        cellClass: (r) =>
          r.cs_linked_to_day
            ? "text-right font-mono tabular-nums text-blue-700 bg-blue-50/40"
            : "text-right font-mono tabular-nums",
        placeholder: "0",
      },
      {
        key: "call_sheet_amount", header: "Call Sheet Amount", type: "number", width: 140,
        locked: (r) => cellsLocked || r.row_type !== "DATA" || r.is_not_applicable,
        cellClass: "text-right font-mono tabular-nums",
        placeholder: "0.00",
      },
      {
        key: "total_amount", header: "Total Amount", type: "computed", width: 140,
        compute: (r) => r.total_amount,
        format: (v) => fmtINR(typeof v === "number" ? v : null),
        cellClass: (r) =>
          r.row_type === "TOTAL"
            ? "text-right font-mono tabular-nums font-bold bg-blue-100 text-blue-900"
            : r.is_not_applicable
              ? "text-right font-mono tabular-nums text-muted-foreground"
              : "text-right font-mono tabular-nums",
      },
    ];

    // The actions column has two distinct render modes:
    //   - Editable mode (sheet writable for this user): CS link toggle,
    //     Mark N/A, Delete (custom rows only).
    //   - Correction mode (accountant + locked / submitted): just the
    //     "Correct" wrench button.
    // We always include the column when EITHER mode is active, then choose
    // per row what to render based on state.
    const showActions = !cellsLocked || canCorrect;
    if (showActions) {
      cols.push({
        key: "_actions", header: "", type: "action", width: 96,
        render: (r) => {
          if (r.row_type !== "DATA") return null;
          // Correction-only mode: sheet is locked/submitted for the user,
          // but they have correction rights.
          if (cellsLocked) {
            if (!canCorrect) return null;
            return (
              <button
                onClick={() => openCorrection(r)}
                className="h-6 inline-flex items-center gap-1 px-1.5 rounded text-amber-700 hover:bg-amber-50"
                title="Override this row's Total with a reason"
              >
                <Wrench size={11} /> <span className="text-[10px]">Correct</span>
              </button>
            );
          }
          // Full editable mode.
          return (
            <div className="inline-flex items-center gap-0.5">
              {r.estimated_row_id && (
                <button
                  onClick={() => toggleCSLink(r)}
                  className={`h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary ${
                    r.cs_linked_to_day ? "text-blue-700" : "text-muted-foreground"
                  }`}
                  title={r.cs_linked_to_day
                    ? "CS linked to shoot day — click to unlink"
                    : "CS manual — click to mirror shoot day's CS count"}
                >
                  {r.cs_linked_to_day ? <Link2 size={11} /> : <Unlink size={11} />}
                </button>
              )}
              <button
                onClick={() => toggleNotApplicable(r)}
                className={`h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary ${
                  r.is_not_applicable ? "text-amber-700" : "text-muted-foreground"
                }`}
                title={r.is_not_applicable
                  ? "Marked N/A — click to re-enable"
                  : "Mark Not Applicable for this day"}
              >
                <Ban size={11} />
              </button>
              {canCorrect && (
                <button
                  onClick={() => openCorrection(r)}
                  className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-amber-700"
                  title="Override this row's Total with a reason (audit-logged)"
                >
                  <Wrench size={11} />
                </button>
              )}
              {!r.is_locked && (
                <button
                  onClick={() => setPendingDelete(r)}
                  className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                  title="Delete custom row"
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          );
        },
      });
    }

    return cols;
  }, [cellsLocked, canCorrect, toggleCSLink, toggleNotApplicable, openCorrection]);

  // SUB_HEADER / TOTAL / SPACER background overlay
  const wrappedColumns = useMemo<SheetColumn<LocalRow>[]>(() => columns.map((col) => {
    const orig = col.cellClass;
    const next: SheetColumn<LocalRow>["cellClass"] = (r: LocalRow) => {
      const base = typeof orig === "function" ? orig(r) : (orig ?? "");
      let bg = "";
      if (r.row_type === "TOTAL") bg = "bg-blue-100";
      else if (r.row_type === "SUB_HEADER") bg = "bg-gray-200/70";
      else if (r.row_type === "SPACER") bg = "bg-transparent";
      else if (r.is_not_applicable) bg = "bg-amber-50/30";
      return [base, bg].filter(Boolean).join(" ");
    };
    return { ...col, cellClass: next };
  }), [columns]);

  // ── Render ────────────────────────────────────────────────────────────
  if (days.length === 0) {
    return (
      <div className="p-10 max-w-2xl mx-auto text-center text-muted-foreground text-[12px] flex flex-col items-center gap-3">
        <span>No shoot days yet.</span>
        {canEdit && (
          <Button size="sm" onClick={handleAddDay}>
            <Plus size={13} /> Add day
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Day pills */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-card flex-shrink-0 overflow-x-auto">
        {days.map((d) => (
          <DayPill
            key={d.id}
            day={d}
            active={d.id === activeDayId}
            onClick={() =>
              guardedRun(`switch to Day ${d.day_number}`, () => setActiveDayId(d.id))
            }
          />
        ))}
        {canEdit && (
          <Button size="sm" variant="outline" onClick={handleAddDay}
            className="flex-shrink-0 ml-1" title="Add a new shoot day and open its sheet">
            <Plus size={12} /> Add day
          </Button>
        )}
      </div>

      {/* Day Details card — matches the paper-form fields the user knows.
          All three persist as part of the next Save / Submit (no separate
          round-trip). Read-only for cashier once the day is locked. */}
      {activeDay && (
        <div className="px-4 py-3 border-b border-border bg-card flex-shrink-0">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 max-w-4xl">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Date</Label>
              <Input
                type="date"
                value={shootDate}
                onChange={(e) => { setShootDate(e.target.value); setDirty(true); }}
                disabled={cellsLocked}
                className="h-8 text-[12px]"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Location</Label>
              <Input
                value={dayLocation}
                onChange={(e) => { setDayLocation(e.target.value); setDirty(true); }}
                placeholder="e.g. Ramoji Film City — Floor 3"
                disabled={cellsLocked}
                className="h-8 text-[12px]"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Shoot Start Time</Label>
              <Input
                type="time"
                value={shootStart}
                onChange={(e) => { setShootStart(e.target.value); setDirty(true); }}
                disabled={cellsLocked}
                className="h-8 text-[12px]"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Pack Up Time</Label>
              <Input
                type="time"
                value={packUp}
                onChange={(e) => { setPackUp(e.target.value); setDirty(true); }}
                disabled={cellsLocked}
                className="h-8 text-[12px]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Day header strip */}
      {activeDay && (
        <div className="px-4 py-2 border-b border-border bg-secondary/30 flex flex-wrap items-center gap-x-6 gap-y-1 text-[11px] flex-shrink-0">
          <span className="font-semibold text-foreground">
            Day {activeDay.day_number}
          </span>
          <span className="text-muted-foreground">
            {new Date(activeDay.shoot_date).toLocaleDateString("en-IN", {
              weekday: "long", day: "numeric", month: "long", year: "numeric",
            })}
          </span>
          <span className="text-muted-foreground">
            Call sheets: <span className="font-mono tabular-nums">{Number(activeDay.no_of_call_sheets)}</span>
          </span>
          {sheetSubmitted && (
            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
              <CheckCircle2 size={12} /> Submitted
            </span>
          )}
          {sheetLocked && (
            <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
              <Lock size={11} /> Day locked
            </span>
          )}
          <div className="ml-auto inline-flex items-center gap-2">
            {!cellsLocked && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-7" title="Add a row to a section or sub-heading">
                    <Plus size={11} /> Add row <ChevronDown size={10} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 max-h-[60vh] overflow-y-auto">
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Add row to section / sub-heading
                  </DropdownMenuLabel>
                  {sectionTree.map((sec) => (
                    <Fragment key={sec.id}>
                      <DropdownMenuItem className="text-[12px]" onSelect={() => handleAddRow(sec.id)}>
                        <Plus size={11} /> <span className="truncate font-medium">{sec.name}</span>
                      </DropdownMenuItem>
                      {sec.subHeaders.map((sh) => (
                        <DropdownMenuItem
                          key={sh.id}
                          className="text-[12px] pl-7"
                          onSelect={() => handleAddRow(sec.id, sh.id)}
                        >
                          <Plus size={11} />
                          <span className="truncate text-muted-foreground">↳ {sh.label}</span>
                        </DropdownMenuItem>
                      ))}
                    </Fragment>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canEdit && !sheetLocked && (
              <Button
                size="sm" variant="outline"
                className="h-7 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                onClick={handleDeleteDay}
                title="Delete this shoot day and its daily sheet"
              >
                <Trash2 size={11} /> Delete day
              </Button>
            )}
            <Button
              size="sm" variant="outline" className="h-7"
              onClick={() => api.download(
                `/projects/${projectId}/daily-budget.xlsx`,
                `daily-budget.xlsx`,
              ).catch((e) => toast.error(e instanceof Error ? e.message : "Download failed"))}
              title="Export Schedule + every day's Daily Budget Sheet as one .xlsx"
            >
              <Download size={11} /> Export Workbook
            </Button>
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded bg-amber-100 border border-amber-200">
              <span className="text-[10px] uppercase tracking-wide text-amber-900">Total Amount</span>
              <span className="text-[14px] font-mono tabular-nums font-bold text-amber-900">
                {fmtINR(sheet?.grand_total ?? 0)}
              </span>
            </span>
          </div>
        </div>
      )}

      {/* Body */}
      {loading ? (
        <div className="flex items-center justify-center flex-1 text-muted-foreground text-[12px]">
          Loading sheet…
        </div>
      ) : !sheet ? (
        <div className="flex items-center justify-center flex-1 text-muted-foreground text-[12px]">
          No sheet for this day.
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-0">
            <EditableSheet<LocalRow>
              columns={wrappedColumns}
              rows={rows}
              rowKey={(r) => r._key}
              onCellChange={handleCellChange}
              sectionOf={(r) => r.section_name}
              storageKey={`daily-budget-sheet`}
            />
          </div>

          {!cellsLocked && (
            <div className="px-4 py-2 border-t border-border bg-card flex items-center gap-2 flex-wrap flex-shrink-0">
              <div className="ml-auto flex items-center gap-2">
                <Button
                  size="sm"
                  variant={dirty ? "default" : "outline"}
                  disabled={saving || !dirty}
                  onClick={handleSave}
                >
                  <Save size={12} /> {saving && !sheetSubmitted ? "Saving…" : dirty ? "Save Draft" : "Saved"}
                </Button>
                {!sheetSubmitted && (
                  <Button size="sm" disabled={saving} onClick={handleSubmit}>
                    <Send size={12} /> Submit Day
                  </Button>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Accountant correction dialog (Phase 4). Bypasses the normal write
          lock so an accountant can override a submitted/locked day's row,
          with a mandatory reason that's persisted on the row + echoed in
          the audit log + notified back to the original cashier. */}
      <Dialog open={!!correctRow} onOpenChange={(o) => !o && setCorrectRow(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Accountant Correction</DialogTitle>
            <DialogDescription>
              Overrides this row's <strong>Total Amount</strong>. The
              row is flipped to manual override so future saves won't
              auto-recompute over your correction. A descriptive audit log
              entry + cashier notification is written.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2 space-y-3">
            <div className="space-y-1">
              <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">Row</Label>
              <p className="text-[12px] font-semibold">
                {correctRow?.description || "(blank)"}
              </p>
              <p className="text-[10px] text-muted-foreground">
                Current: {fmtINR(correctRow?.total_amount ?? null)}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">New Total Amount (₹)</Label>
              <Input
                type="number" min={0} step="0.01"
                value={correctAmount}
                onChange={(e) => setCorrectAmount(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Reason (required)</Label>
              <Textarea
                rows={3}
                value={correctReason}
                onChange={(e) => setCorrectReason(e.target.value)}
                placeholder="e.g. Vendor refunded ₹500 after bill review"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCorrectRow(null)} disabled={correctBusy}>
              Cancel
            </Button>
            <Button
              onClick={submitCorrection}
              disabled={correctBusy || !correctReason.trim() || correctAmount === ""}
            >
              {correctBusy ? "Saving…" : "Apply correction"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete row?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{pendingDelete?.description || "(blank)"}&quot; will be removed
              from this sheet. Standard format rows cannot be deleted.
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

      {/* Dirty-guard: shown when the user tries to navigate (day-pill,
          parent tab change) with unsaved Daily Sheet edits. Three
          outcomes ensure zero data loss: persist + go / discard + go /
          stay where you are. */}
      <AlertDialog
        open={!!pendingAction}
        onOpenChange={(o) => !o && setPendingAction(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>You have unsaved changes</AlertDialogTitle>
            <AlertDialogDescription>
              About to {pendingAction?.label}. Save your edits first, discard
              them, or stay on this day?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay here</AlertDialogCancel>
            <Button
              variant="outline"
              onClick={async () => {
                const next = pendingAction;
                setPendingAction(null);
                if (next) await next.run();
              }}
              className="text-amber-700 hover:bg-amber-50"
            >
              Discard & continue
            </Button>
            <AlertDialogAction
              onClick={async () => {
                const next = pendingAction;
                setPendingAction(null);
                if (!next) return;
                try {
                  await handleSave();
                  await next.run();
                } catch {
                  // handleSave already toasted; abort the navigation so
                  // the user can retry on the same day.
                }
              }}
            >
              Save & continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
