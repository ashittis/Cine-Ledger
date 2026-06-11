"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { Button } from "@/app/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/app/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/app/components/ui/dropdown-menu";
import { Switch } from "@/app/components/ui/switch";
import { toast } from "sonner";
import {
  Plus, CalendarPlus, Save, Undo2, Lock, Unlock, MoreHorizontal, Trash2,
  ExternalLink, Wand2, Download,
} from "lucide-react";
import { useUndoStack } from "@/app/components/shared/movie-budget/useUndoStack";
import { api } from "@/app/lib/api";
import { formatINROrDash as fmtINR } from "@/app/lib/formatters";
import { BudgetAllocationWizard } from "./BudgetAllocationWizard";

// ── Types matching backend ShootScheduleDetailOut ───────────────────────

export type ShootType =
  | "SHOOTING" | "SETWORK" | "TRAVEL_DAY" | "HOLIDAY" | "DUBBING" | "OTHER";

export interface ShootDay {
  id: string;
  schedule_id: string;
  project_id: string;
  day_number: number;
  shoot_date: string;            // ISO date
  day_of_week: string | null;
  location: string | null;
  call_sheet_time: string | null;
  no_of_call_sheets: number;
  shoot_type: ShootType;
  allocated_budget: number | null;
  actual_total: number;
  remarks: string | null;
  is_locked: boolean;
  total_cs_cumulative: number;
  remaining_budget: number | null;
  burn_pct: number;
}

export interface ScheduleDetail {
  schedule: { id: string; project_id: string; schedule_name: string };
  days: ShootDay[];
  project_allocated_total: number;
  project_actual_total: number;
  project_remaining: number;
  project_burn_pct: number;
  days_completed: number;
  days_total: number;
  call_sheets_used: number;
  call_sheets_total: number;
}

// ── Local row shape — EditableSheet needs a numeric _key ────────────────

interface Row extends ShootDay {
  _key: number;
}

let _seq = 1;
const tempId = () => `tmp_${Math.random().toString(36).slice(2, 10)}`;
const toRow = (d: ShootDay): Row => ({ ...d, _key: _seq++ });

const SHOOT_TYPES: ShootType[] = [
  "SHOOTING", "SETWORK", "TRAVEL_DAY", "HOLIDAY", "DUBBING", "OTHER",
];


const todayISO = () => new Date().toISOString().slice(0, 10);

interface Props {
  projectId: string;
  scheduleId: string;
  days: ShootDay[];
  readOnly: boolean;
  /** Called after any server-side change so the parent can refetch + update the burn bar. */
  onRefresh: () => Promise<void>;
  /** Switch the workbook tab to the Daily Sheet and focus this day. */
  onOpenDailySheet?: (dayId: string) => void;
}

export function ShootScheduleGrid({
  projectId, scheduleId, days, readOnly, onRefresh, onOpenDailySheet,
}: Props) {
  const [rows, setRows] = useState<Row[]>(() => days.map(toRow));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addRangeOpen, setAddRangeOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Row | null>(null);
  const undo = useUndoStack();
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // Re-hydrate when parent refetches.
  useEffect(() => { setRows(days.map(toRow)); setDirty(false); }, [days]);

  // ── Mutations ──────────────────────────────────────────────────────────

  const markDirty = () => setDirty(true);

  const handleCellChange = useCallback(
    (rowKey: string | number, field: string, value: unknown) => {
      const key = typeof rowKey === "number" ? rowKey : Number(rowKey);
      setRows((prev) => prev.map((r) => r._key === key ? ({
        ...r, [field]: value,
      } as Row) : r));
      markDirty();
    },
    [],
  );

  const handleAddDay = useCallback(() => {
    const last = rowsRef.current[rowsRef.current.length - 1];
    const next = last ? new Date(last.shoot_date) : new Date();
    if (last) next.setDate(next.getDate() + 1);
    const newRow: Row = {
      _key: _seq++,
      id: tempId(),
      schedule_id: scheduleId,
      project_id: projectId,
      day_number: rowsRef.current.length + 1,
      shoot_date: next.toISOString().slice(0, 10),
      day_of_week: null,
      location: null,
      call_sheet_time: null,
      no_of_call_sheets: 1,
      shoot_type: "SHOOTING",
      allocated_budget: null,
      actual_total: 0,
      remarks: null,
      is_locked: false,
      total_cs_cumulative: 0,
      remaining_budget: null,
      burn_pct: 0,
    };
    setRows((prev) => [...prev, newRow]);
    markDirty();
    undo.push({
      label: "Add day",
      revert: () => setRows((prev) => prev.filter((r) => r._key !== newRow._key)),
    });
  }, [scheduleId, projectId, undo]);

  // ── Server-side row ops ────────────────────────────────────────────────

  const handleDeleteDay = useCallback(async (r: Row) => {
    if (r.id.startsWith("tmp_")) {
      // Unsaved row — just drop locally.
      setRows((prev) => prev.filter((x) => x._key !== r._key));
      markDirty();
      setPendingDelete(null);
      return;
    }
    try {
      await api.delete(`/projects/${projectId}/shoot-days/${r.id}`);
      await onRefresh();
      toast.success("Day deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setPendingDelete(null);
    }
  }, [projectId, onRefresh]);

  const handleLockToggle = useCallback(async (r: Row) => {
    try {
      const path = r.is_locked ? "unlock" : "lock";
      await api.patch(`/projects/${projectId}/shoot-days/${r.id}/${path}`, {});
      await onRefresh();
      toast.success(r.is_locked ? "Day unlocked" : "Day locked");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lock toggle failed");
    }
  }, [projectId, onRefresh]);

  // ── Save All — bulk upsert ─────────────────────────────────────────────

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const payload = {
        days: rowsRef.current.map((r) => ({
          id: r.id.startsWith("tmp_") ? null : r.id,
          shoot_date: r.shoot_date,
          location: r.location,
          call_sheet_time: r.call_sheet_time,
          no_of_call_sheets: r.no_of_call_sheets,
          shoot_type: r.shoot_type,
          allocated_budget: r.allocated_budget,
          remarks: r.remarks,
        })),
      };
      await api.post(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/days/bulk-save`,
        payload,
      );
      await onRefresh();
      undo.clear();
      setDirty(false);
      toast.success("Schedule saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }, [projectId, scheduleId, onRefresh, undo]);

  // ── Columns ────────────────────────────────────────────────────────────

  const columns = useMemo<SheetColumn<Row>[]>(() => {
    const cols: SheetColumn<Row>[] = [
      {
        key: "day_number", header: "Day", type: "computed", width: 60,
        compute: (r) => r.day_number,
        format: (v) => (v === null || v === undefined ? "—" : String(v)),
        cellClass: "text-center font-mono tabular-nums text-muted-foreground",
      },
      {
        key: "shoot_date", header: "Date", type: "date", width: 130,
        locked: (r) => readOnly || r.is_locked,
        cellClass: "font-mono tabular-nums",
      },
      {
        key: "day_of_week", header: "Day Name", type: "text", width: 110,
        locked: () => true,
        cellClass: "text-muted-foreground text-[11px]",
      },
      {
        key: "location", header: "Location", type: "text", width: 200,
        locked: (r) => readOnly || r.is_locked,
      },
      {
        key: "call_sheet_time", header: "Call Sheet", type: "text", width: 130,
        locked: (r) => readOnly || r.is_locked,
        placeholder: "6AM TO 6PM",
      },
      {
        key: "no_of_call_sheets", header: "No of CS", type: "number", width: 90,
        locked: (r) => readOnly || r.is_locked,
        cellClass: "text-right font-mono tabular-nums",
      },
      {
        key: "total_cs_cumulative", header: "Total CS", type: "computed", width: 90,
        compute: (r) => r.total_cs_cumulative,
        format: (v) => (v === null || v === undefined ? "—" :
          Number(v) % 1 ? Number(v).toFixed(1) : String(Number(v))),
        cellClass: "text-right font-mono tabular-nums text-muted-foreground",
      },
      // TYPE column removed — every shoot day is treated as SHOOTING.
      // Backend default keeps shoot_type=SHOOTING; the column stays in the
      // DB for historical data + the Allocate Budget Wizard (Phase C).
      {
        key: "allocated_budget", header: "Budget Allocated", type: "number", money: true, width: 150,
        locked: (r) => readOnly || r.is_locked,
        cellClass: "text-right font-mono tabular-nums",
        placeholder: "0",
      },
      {
        key: "actual_total", header: "Actual Spent", type: "computed", width: 140,
        compute: (r) => r.actual_total,
        format: (v) => fmtINR(typeof v === "number" ? v : null),
        cellClass: "text-right font-mono tabular-nums bg-secondary/30",
      },
      {
        key: "_remaining", header: "Remaining", type: "computed", width: 140,
        compute: (r) =>
          r.allocated_budget !== null && r.allocated_budget !== undefined
            ? Number(r.allocated_budget) - Number(r.actual_total || 0)
            : null,
        format: (v) => fmtINR(typeof v === "number" ? v : null),
        cellClass: (r) => {
          const rem = r.allocated_budget !== null && r.allocated_budget !== undefined
            ? Number(r.allocated_budget) - Number(r.actual_total || 0)
            : null;
          return `text-right font-mono tabular-nums font-semibold ${
            rem !== null && rem < 0 ? "text-red-600 bg-red-50" : ""
          }`;
        },
      },
      {
        key: "_burn_pct", header: "% Burned", type: "computed", width: 110,
        compute: (r) => r.burn_pct,
        format: (v) => {
          if (v === null || v === undefined) return "—";
          const p = Math.min(100, Math.max(0, Number(v)));
          return `${p.toFixed(0)}%`;
        },
        cellClass: (r) => {
          const p = Number(r.burn_pct || 0);
          return `text-right font-mono tabular-nums text-[11px] ${
            p >= 90 ? "text-red-700" :
            p >= 70 ? "text-amber-700" :
                      "text-muted-foreground"
          }`;
        },
      },
      {
        key: "remarks", header: "Remarks", type: "text", width: 200,
        locked: (r) => readOnly || r.is_locked,
      },
    ];

    // Always render the actions column (read-only users still get
    // "Open Daily Sheet"; edit-only items are guarded individually).
    {
      cols.push({
        key: "_actions", header: "", type: "action", width: 56,
        render: (r) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground"
                aria-label="Day actions"
              >
                <MoreHorizontal size={13} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem
                disabled={r.id.startsWith("tmp_")}
                onSelect={() => onOpenDailySheet?.(r.id)}
                className="text-[12px]"
              >
                <ExternalLink size={12} /> Open Daily Sheet
              </DropdownMenuItem>
              {!readOnly && (
                <DropdownMenuItem
                  onSelect={() => handleLockToggle(r)}
                  disabled={r.id.startsWith("tmp_")}
                  className="text-[12px]"
                >
                  {r.is_locked ? <Unlock size={12} /> : <Lock size={12} />}
                  {r.is_locked ? "Unlock day" : "Lock day"}
                </DropdownMenuItem>
              )}
              {!readOnly && (
                <DropdownMenuItem
                  onSelect={() => setPendingDelete(r)}
                  disabled={r.is_locked}
                  variant="destructive"
                  className="text-[12px]"
                >
                  <Trash2 size={12} /> Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      });
    }

    return cols;
  }, [readOnly, handleLockToggle, onOpenDailySheet]);

  // ── Row-class overlay: today's row blue, past unfilled amber, locked green. ─

  const today = todayISO();
  const wrappedColumns = useMemo<SheetColumn<Row>[]>(() => columns.map((col) => {
    const orig = col.cellClass;
    const next: SheetColumn<Row>["cellClass"] = (r: Row) => {
      const base = typeof orig === "function" ? orig(r) : (orig ?? "");
      let bg = "";
      if (r.is_locked) bg = "bg-emerald-50/60";
      else if (r.shoot_date === today) bg = "bg-blue-50/60";
      else if (r.shoot_date < today) bg = "bg-amber-50/40";
      return [base, bg].filter(Boolean).join(" ");
    };
    return { ...col, cellClass: next };
  }), [columns, today]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-1 py-2 flex-shrink-0">
        {!readOnly && (
          <>
            <Button variant="outline" size="sm" onClick={handleAddDay} title="Add one shoot day">
              <Plus size={12} /> Add Day
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAddRangeOpen(true)}
              title="Add multiple days from a date range">
              <CalendarPlus size={12} /> Add Multiple Days
            </Button>
            <Button variant="outline" size="sm" onClick={() => setWizardOpen(true)}
              disabled={rows.length === 0}
              title="Distribute a total budget across the schedule">
              <Wand2 size={12} /> Allocate Budget
            </Button>
            {undo.canUndo && (
              <Button variant="outline" size="sm" onClick={() => undo.undo()} title="Undo (Ctrl+Z)">
                <Undo2 size={12} /> Undo ({undo.size})
              </Button>
            )}
          </>
        )}
        <Button variant="outline" size="sm"
          onClick={() => api.download(
            `/projects/${projectId}/daily-budget.xlsx`,
            `daily-budget.xlsx`,
          ).catch((e) => toast.error(e instanceof Error ? e.message : "Download failed"))}
          title="Export schedule + per-day sheets as .xlsx">
          <Download size={12} /> Export
        </Button>
        {!readOnly && (
          <div className="ml-auto">
            <Button
              size="sm" variant={dirty ? "default" : "outline"}
              disabled={saving || !dirty}
              onClick={handleSave}
            >
              <Save size={12} /> {saving ? "Saving…" : dirty ? "Save All" : "Saved"}
            </Button>
          </div>
        )}
      </div>

      {/* Grid */}
      <div className="flex-1 min-h-[50vh]">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-2 text-muted-foreground text-[12px]">
            <p>No shoot days yet.</p>
            {!readOnly && (
              <p>Click <strong>Add Day</strong> or <strong>Add Multiple Days</strong> to populate the schedule.</p>
            )}
          </div>
        ) : (
          <EditableSheet<Row>
            columns={wrappedColumns}
            rows={rows}
            rowKey={(r) => r._key}
            onCellChange={handleCellChange}
            storageKey={`shoot-schedule-${scheduleId}`}
          />
        )}
      </div>

      <AddRangeDialog
        open={addRangeOpen}
        onClose={() => setAddRangeOpen(false)}
        projectId={projectId}
        scheduleId={scheduleId}
        onAdded={onRefresh}
      />

      <BudgetAllocationWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        projectId={projectId}
        scheduleId={scheduleId}
        days={days}
        onAllocated={onRefresh}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Day {pendingDelete?.day_number}?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.shoot_date} · {pendingDelete?.location || "no location"}.
              {pendingDelete && !pendingDelete.id.startsWith("tmp_") &&
                " The day is soft-deleted — audit history is preserved."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => pendingDelete && handleDeleteDay(pendingDelete)}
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


// ── Add Multiple Days dialog ─────────────────────────────────────────────

function AddRangeDialog({
  open, onClose, projectId, scheduleId, onAdded,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  scheduleId: string;
  onAdded: () => Promise<void>;
}) {
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(todayISO());
  const [excludeSundays, setExcludeSundays] = useState(true);
  // TYPE always SHOOTING — UI dropdown removed; backend default applies.
  const defaultType: ShootType = "SHOOTING";
  const [defaultCS, setDefaultCS] = useState(1);
  const [busy, setBusy] = useState(false);

  const handle = async () => {
    setBusy(true);
    try {
      await api.post(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/days/add-range`,
        {
          start_date: start, end_date: end,
          exclude_sundays: excludeSundays,
          default_shoot_type: defaultType,
          default_no_of_call_sheets: defaultCS,
        },
      );
      await onAdded();
      toast.success("Days added");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Add days failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add Multiple Days</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Start Date</Label>
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">End Date</Label>
              <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          <div className="flex items-center justify-between border border-border rounded-md px-3 py-2">
            <Label className="text-[12px]">Exclude Sundays</Label>
            <Switch checked={excludeSundays} onCheckedChange={setExcludeSundays} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Default No of CS</Label>
            <Input
              type="number" min={0} step={0.5}
              value={defaultCS}
              onChange={(e) => setDefaultCS(Number(e.target.value) || 1)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={handle} disabled={busy}>
            {busy ? "Adding…" : "Add days"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
