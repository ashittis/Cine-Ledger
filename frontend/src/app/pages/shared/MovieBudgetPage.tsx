"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { useAutoSave } from "@/app/hooks/useAutoSave";
import { useProjectStream, type StreamEvent } from "@/app/hooks/useProjectStream";
import { useConfirm } from "@/app/context/ConfirmDialog";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { BudgetSummaryView } from "@/app/components/shared/BudgetSummaryView";
import { AddColumnDialog, extraColumnsToSheetCols, type ExtraColumnDef } from "@/app/components/shared/AddColumnDialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs";
import { Button } from "@/app/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent,
} from "@/app/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { toast } from "sonner";
import {
  Plus, Save, Columns3, Download, Layers, Trash2, ChevronDown, MoreHorizontal,
  Copy, Palette, StickyNote, Upload, Undo2, ChevronsUpDown, ChevronsDownUp,
} from "lucide-react";
import { useUndoStack } from "@/app/components/shared/movie-budget/useUndoStack";
import { COLOR_SWATCHES } from "@/app/components/shared/movie-budget/AddGroupDialog";
import {
  ImportPreviewDialog, type ImportDiff,
} from "@/app/components/shared/movie-budget/ImportPreviewDialog";

const ROW_COLOR_BG: Record<string, string> = {
  salmon: "bg-orange-100",
  yellow: "bg-yellow-100",
  green:  "bg-emerald-100",
  blue:   "bg-blue-50",
  gray:   "bg-gray-100",
};

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

const inr = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(n) || 0);

interface BudgetLineApi {
  id: string;
  project_id: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  location: string | null;
  unit: string | null;
  no_of_units: number | string | null;
  qty_per_units: number | string | null;
  rate: number | string | null;
  budgeted_amount: number | string;
  vendor_name: string;
  description: string;
  pan_number: string;
  gst_number: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  paid_amount: number | string;
  balance: number | string;
  entry_count?: number;
  extra?: Record<string, unknown>;
  color_class?: string | null;
  note?: string | null;
}

interface BudgetRow {
  _key: number;
  id?: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  location: string | null;
  unit: string | null;
  no_of_units: number | null;
  qty_per_units: number | null;
  rate: number | null;
  budgeted_amount: number | null;
  vendor_name: string;
  description: string;
  pan_number: string;
  gst_number: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  paid_amount: number | null;
  balance: number | null;
  entry_count: number;
  extra: Record<string, unknown>;
  color_class: string | null;
  note: string | null;
}

let _seq = 1;

const fromLine = (l: BudgetLineApi): BudgetRow => ({
  _key: _seq++,
  id: l.id,
  head_of_expense: l.head_of_expense,
  sub_head_of_expense: l.sub_head_of_expense,
  particular_name: l.particular_name,
  location: l.location ?? null,
  unit: l.unit ?? null,
  no_of_units: l.no_of_units !== null && l.no_of_units !== undefined ? Number(l.no_of_units) : null,
  qty_per_units: l.qty_per_units !== null && l.qty_per_units !== undefined ? Number(l.qty_per_units) : null,
  rate: l.rate !== null && l.rate !== undefined ? Number(l.rate) : null,
  budgeted_amount: Number(l.budgeted_amount),
  vendor_name: l.vendor_name || "",
  description: l.description || "",
  pan_number: l.pan_number || "",
  gst_number: l.gst_number || "",
  bank_account_name: l.bank_account_name || "",
  bank_account_number: l.bank_account_number || "",
  ifsc_code: l.ifsc_code || "",
  paid_amount: Number(l.paid_amount),
  balance: Number(l.balance),
  entry_count: Number(l.entry_count ?? 0),
  extra: (l.extra && typeof l.extra === "object") ? l.extra : {},
  color_class: l.color_class ?? null,
  note: l.note ?? null,
});

const blankRow = (head: string = ""): BudgetRow => ({
  _key: _seq++,
  head_of_expense: head,
  sub_head_of_expense: "",
  particular_name: "",
  location: null,
  unit: null,
  no_of_units: null,
  qty_per_units: null,
  rate: null,
  budgeted_amount: null,
  vendor_name: "", description: "",
  pan_number: "", gst_number: "",
  bank_account_name: "", bank_account_number: "", ifsc_code: "",
  paid_amount: null, balance: null,
  entry_count: 0, extra: {},
  color_class: null, note: null,
});

// Cluster rows by Head → Sub-Head → Particular (draft rows with no head sink to
// the bottom). Applied only on an explicit "Save all" so editing never reorders
// rows live.
function sortRows(rows: BudgetRow[]): BudgetRow[] {
  return rows.slice().sort((a, b) => {
    const aDraft = !a.id && !a.head_of_expense;
    const bDraft = !b.id && !b.head_of_expense;
    if (aDraft !== bDraft) return aDraft ? 1 : -1;
    return (
      a.head_of_expense.localeCompare(b.head_of_expense) ||
      a.sub_head_of_expense.localeCompare(b.sub_head_of_expense) ||
      a.particular_name.localeCompare(b.particular_name)
    );
  });
}

export function MovieBudgetPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { projectId } = useParams() as { projectId: string };
  const backHref =
    user?.role === "accounts_team" ? "/accounts-team"
    : user?.role === "ceo" ? "/ceo"
    : user?.role === "finance_controller" ? "/finance-controller"
    : "/accountant";
  const taxonomy = useProjectTaxonomy(projectId);
  const canEditCols = user?.role === "accountant" || user?.role === "accounts_team" || user?.role === "admin";

  const [allRows, setAllRows] = useState<BudgetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [extraCols, setExtraCols] = useState<ExtraColumnDef[]>([]);
  const [showColumnsDialog, setShowColumnsDialog] = useState(false);
  const [activeTab, setActiveTab] = useState<string>("Sheet");
  const [deleteRow, setDeleteRow] = useState<BudgetRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [summaryRefresh, setSummaryRefresh] = useState(0);

  // Phase: parity with Movie Budget Workbook.
  const [collapsedHeads, setCollapsedHeads] = useState<Set<string>>(new Set());
  const [notePopFor, setNotePopFor] = useState<BudgetRow | null>(null);
  const [noteText, setNoteText] = useState("");
  const [importDiff, setImportDiff] = useState<ImportDiff | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const undo = useUndoStack();

  // ── Load all budget lines + project extra-column defs ────────────────────
  const loadLines = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const lines = await api.get<BudgetLineApi[]>(`/projects/${projectId}/budget-lines`);
      setAllRows(lines.map(fromLine));
    } catch {
      setAllRows([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { loadLines(); }, [loadLines]);

  useEffect(() => {
    if (!projectId) return;
    api.get<{ extra_columns?: ExtraColumnDef[] }>(`/projects/${projectId}`)
      .then((p) => setExtraCols(p.extra_columns ?? []))
      .catch(() => setExtraCols([]));
  }, [projectId]);

  // ── Autosave plumbing (unchanged from previous design) ───────────────────
  const dirtyFields = useRef<Map<string, Set<string>>>(new Map());
  const creating = useRef<Set<number>>(new Set());
  const rowsRef = useRef<BudgetRow[]>(allRows);
  useEffect(() => { rowsRef.current = allRows; }, [allRows]);

  const autosave = useAutoSave({ debounceMs: 600 });

  const buildPatchBody = (r: BudgetRow, touched: Set<string>): Record<string, unknown> => {
    const body: Record<string, unknown> = {
      vendor_name: r.vendor_name, description: r.description,
      pan_number: r.pan_number, gst_number: r.gst_number,
      bank_account_name: r.bank_account_name,
      bank_account_number: r.bank_account_number, ifsc_code: r.ifsc_code,
      extra: r.extra || {},
      color_class: r.color_class,
      note: r.note,
    };
    if (touched.has("budgeted_amount")) {
      body.budgeted_amount = num(r.budgeted_amount);
    }
    // Identity fields (Head / Sub-Head / Party Name) are editable on saved rows,
    // but only persist them as a COMPLETE set so auto-save never writes a
    // transient blank mid-edit (Head change clears Sub before it's re-picked).
    if (r.head_of_expense && r.sub_head_of_expense && r.particular_name.trim()) {
      body.head_of_expense = r.head_of_expense;
      body.sub_head_of_expense = r.sub_head_of_expense;
      body.particular_name = r.particular_name.trim();
    }
    return body;
  };

  const buildCreateBody = (r: BudgetRow): Record<string, unknown> => {
    const body: Record<string, unknown> = {
      head_of_expense: r.head_of_expense,
      sub_head_of_expense: r.sub_head_of_expense,
      particular_name: r.particular_name.trim(),
      location: r.location,
      vendor_name: r.vendor_name, description: r.description,
      pan_number: r.pan_number, gst_number: r.gst_number,
      bank_account_name: r.bank_account_name,
      bank_account_number: r.bank_account_number, ifsc_code: r.ifsc_code,
      extra: r.extra || {},
      color_class: r.color_class,
      note: r.note,
    };
    if (r.budgeted_amount !== null && r.budgeted_amount !== undefined) {
      body.budgeted_amount = num(r.budgeted_amount);
    }
    return body;
  };

  const canCreate = (r: BudgetRow) =>
    !!r.head_of_expense && !!r.sub_head_of_expense && !!r.particular_name.trim();

  const scheduleSave = useCallback((rowKey: number) => {
    autosave.schedule(rowKey, async () => {
      const r = rowsRef.current.find((x) => x._key === rowKey);
      if (!r) return;
      if (r.id) {
        const touched = dirtyFields.current.get(r.id) ?? new Set<string>();
        await api.patch(`/budget-lines/${r.id}`, buildPatchBody(r, touched));
        dirtyFields.current.delete(r.id);
        setSummaryRefresh((k) => k + 1);
        return;
      }
      if (creating.current.has(rowKey)) return;
      if (!canCreate(r)) return;
      creating.current.add(rowKey);
      try {
        const out = await api.post<BudgetLineApi>(`/projects/${projectId}/budget-lines`, buildCreateBody(r));
        setAllRows((prev) => prev.map((x) => x._key === rowKey ? {
          ...x,
          id: out.id,
          budgeted_amount: Number(out.budgeted_amount),
          paid_amount: Number(out.paid_amount),
          balance: Number(out.balance),
        } : x));
        setSummaryRefresh((k) => k + 1);
      } finally {
        creating.current.delete(rowKey);
      }
    });
  }, [autosave, projectId]);

  const onCellChange = useCallback((rowKey: number | string, field: string, value: unknown) => {
    const key = typeof rowKey === "number" ? rowKey : Number(rowKey);
    setAllRows((prev) => prev.map((r) => {
      if (r._key !== key) return r;
      if (field.startsWith("extra:")) {
        const k = field.slice(6);
        return { ...r, extra: { ...(r.extra || {}), [k]: value } };
      }
      // When Head changes, clear Sub-Head (it's tied to Head's option list).
      if (field === "head_of_expense" && value !== r.head_of_expense) {
        return { ...r, head_of_expense: String(value ?? ""), sub_head_of_expense: "" };
      }
      return { ...r, [field]: value } as BudgetRow;
    }));
    queueMicrotask(() => {
      const r = rowsRef.current.find((x) => x._key === key);
      if (r?.id) {
        const set = dirtyFields.current.get(r.id) ?? new Set<string>();
        set.add(field);
        dirtyFields.current.set(r.id, set);
      }
      scheduleSave(key);
    });
  }, [scheduleSave]);

  const onDeleteRow = useCallback(async (r: BudgetRow) => {
    if (r.id) { setDeleteRow(r); return; }
    const hasContent = !!(
      r.head_of_expense || r.sub_head_of_expense || r.particular_name.trim() ||
      r.budgeted_amount || r.vendor_name || r.description
    );
    if (hasContent) {
      const ok = await confirm({
        title: "Discard this row?",
        description: "Any values typed on this draft row will be lost.",
        confirmLabel: "Discard",
      });
      if (!ok) return;
    }
    setAllRows((prev) => prev.filter((x) => x._key !== r._key));
  }, [confirm]);

  const confirmDelete = async () => {
    if (!deleteRow?.id) return;
    try {
      await api.delete(`/budget-lines/${deleteRow.id}`);
      toast.success("Budget line deleted");
      setAllRows((prev) => prev.filter((x) => x._key !== deleteRow._key));
      setSummaryRefresh((k) => k + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Delete failed";
      toast.error(msg);
    } finally {
      setDeleteRow(null);
    }
  };

  // ── SSE: keep all loaded rows fresh from other users' edits ──────────────
  useProjectStream(projectId, "budget-lines", (ev: StreamEvent) => {
    if (ev.type === "deleted" && ev.id) {
      const remoteId = ev.id;
      setAllRows((prev) => prev.filter((r) => r.id !== remoteId));
      return;
    }
    if (!ev.row || !ev.row.id) return;
    const remoteRow = fromLine(ev.row as unknown as BudgetLineApi);
    setAllRows((prev) => {
      const idx = prev.findIndex((r) => r.id === remoteRow.id);
      if (idx < 0) return [...prev, remoteRow];
      const dirty = dirtyFields.current.get(String(remoteRow.id)) ?? new Set<string>();
      const merged: BudgetRow = { ...prev[idx], ...remoteRow, _key: prev[idx]._key };
      dirty.forEach((f) => { (merged as unknown as Record<string, unknown>)[f] = (prev[idx] as unknown as Record<string, unknown>)[f]; });
      const next = [...prev]; next[idx] = merged; return next;
    });
  });

  // ── Add a single blank row, optionally pre-filled with a Head ────────────
  const handleAddRow = useCallback((head: string = "") => {
    const row = blankRow(head);
    setAllRows((prev) => [...prev, row]);
    undo.push({
      label: "Add row",
      revert: () => setAllRows((prev) => prev.filter((r) => r._key !== row._key)),
    });
  }, [undo]);

  // ── Highlight a row (color_class) — autosave picks it up ─────────────────
  const handleHighlight = useCallback((row: BudgetRow, color: string | null) => {
    const prev = row.color_class;
    setAllRows((rows) => rows.map((r) => r._key === row._key ? { ...r, color_class: color } : r));
    // Mark field touched so PATCH includes it.
    if (row.id) {
      const set = dirtyFields.current.get(row.id) ?? new Set<string>();
      set.add("color_class");
      dirtyFields.current.set(row.id, set);
      scheduleSave(row._key);
    }
    undo.push({
      label: "Highlight row",
      revert: () => setAllRows((rows) => rows.map((r) =>
        r._key === row._key ? { ...r, color_class: prev } : r)),
    });
  }, [scheduleSave, undo]);

  // ── Edit note ───────────────────────────────────────────────────────────
  const openNotePopover = useCallback((row: BudgetRow) => {
    setNoteText(row.note ?? "");
    setNotePopFor(row);
  }, []);

  const handleSaveNote = useCallback(() => {
    if (!notePopFor) return;
    const prev = notePopFor.note;
    const next = noteText.trim() || null;
    setAllRows((rows) => rows.map((r) => r._key === notePopFor._key ? { ...r, note: next } : r));
    if (notePopFor.id) {
      const set = dirtyFields.current.get(notePopFor.id) ?? new Set<string>();
      set.add("note");
      dirtyFields.current.set(notePopFor.id, set);
      scheduleSave(notePopFor._key);
    }
    undo.push({
      label: "Edit note",
      revert: () => setAllRows((rows) => rows.map((r) =>
        r._key === notePopFor._key ? { ...r, note: prev } : r)),
    });
    setNotePopFor(null);
  }, [notePopFor, noteText, scheduleSave, undo]);

  // ── Duplicate a row (client-side: insert as draft; user re-types particular
  //    if the auto " (copy)" suffix collides with another row) ────────────
  const handleDuplicateRow = useCallback((row: BudgetRow) => {
    const clone: BudgetRow = {
      ...row,
      _key: _seq++,
      id: undefined,
      particular_name: row.particular_name
        ? `${row.particular_name} (copy)`
        : "",
      // Reset numeric/computed fields so the duplicate starts clean.
      no_of_units: null, qty_per_units: null, rate: null,
      budgeted_amount: null, paid_amount: null, balance: null,
      entry_count: 0,
    };
    setAllRows((prev) => [...prev, clone]);
    undo.push({
      label: "Duplicate row",
      revert: () => setAllRows((prev) => prev.filter((r) => r._key !== clone._key)),
    });
    // Schedule create on next tick if the user accepts the auto " (copy)" name.
    queueMicrotask(() => scheduleSave(clone._key));
  }, [scheduleSave, undo]);

  // ── Collapse / Expand groups (by Head) ──────────────────────────────────
  const distinctHeads = useMemo(
    () => Array.from(new Set(allRows.map((r) => r.head_of_expense).filter(Boolean))).sort(),
    [allRows],
  );
  const allCollapsed = collapsedHeads.size > 0 && collapsedHeads.size === distinctHeads.length;
  const toggleAllCollapse = useCallback(() => {
    setCollapsedHeads(allCollapsed ? new Set() : new Set(distinctHeads));
  }, [allCollapsed, distinctHeads]);

  const flushAndSave = async () => {
    setSaving(true);
    try {
      for (const r of rowsRef.current) {
        if (!r.id && canCreate(r) && !creating.current.has(r._key)) {
          scheduleSave(r._key);
        }
      }
      await autosave.flushAll();
      // Regroup into departments now that everything is persisted (deferred from
      // edit time so rows don't jump while typing).
      setAllRows((prev) => sortRows(prev));
      toast.success("All changes saved");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Save failed";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // Rows are displayed in their CURRENT order (no live re-sort) so editing a
  // Head/Sub-Head never makes the row jump into its department group mid-typing.
  // Regrouping happens only on an explicit "Save all" (see flushAndSave) and on
  // reload (the API returns lines pre-sorted by head→sub→particular). Here we
  // only drop rows whose head is collapsed.
  const displayRows = useMemo(() => {
    if (collapsedHeads.size === 0) return allRows;
    return allRows.filter((r) => !collapsedHeads.has(r.head_of_expense));
  }, [allRows, collapsedHeads]);

  // ── Excel import: pick file → preview → commit ──────────────────────────
  const triggerImport = useCallback(() => {
    importFileRef.current?.click();
  }, []);

  const onImportFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportFile(file);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const diff = await api.upload<ImportDiff>(
        `/projects/${projectId}/budget-lines/import?preview=true`, fd,
      );
      setImportDiff(diff);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import preview failed");
      setImportFile(null);
    }
  }, [projectId]);

  const confirmImport = useCallback(async () => {
    if (!importFile) return;
    const fd = new FormData();
    fd.append("file", importFile);
    try {
      await api.upload(`/projects/${projectId}/budget-lines/import?commit=true`, fd);
      await loadLines();
      toast.success("Import applied");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import commit failed");
      throw err;
    } finally {
      setImportFile(null);
      setImportDiff(null);
    }
  }, [projectId, importFile, loadLines]);

  // ── Global Ctrl+Z for undo ──────────────────────────────────────────────
  useEffect(() => {
    if (!canEditCols) return;
    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() !== "z" || e.shiftKey) return;
      const op = undo.undo();
      if (op) {
        e.preventDefault();
        toast(`Undid: ${op.label}`);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, canEditCols]);

  // ── Sheet columns ────────────────────────────────────────────────────────
  const extraSheetCols = useMemo(
    () => extraColumnsToSheetCols<BudgetRow>(extraCols.filter((c) => c.target === "budget_lines")),
    [extraCols],
  );

  const columns = useMemo<SheetColumn<BudgetRow>[]>(() => ([
    {
      key: "head_of_expense", header: "Head of Expense", type: "select", width: 200,
      placeholder: "Select head…",
      options: () => taxonomy.heads,      cellClass: "font-semibold",
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown
          bare
          value={typeof value === "string" ? value : ""}
          options={taxonomy.heads}
          onChange={(next) => onChange(next)}
          onAdd={async (name, phase) => { await taxonomy.addHead(name, phase); }}
          placeholder="Select head…"
          addLabel="head of expense"
          requirePhaseOnAdd
        />
      ),
    },
    {
      key: "sub_head_of_expense", header: "Sub Head of Expense", type: "select", width: 200,
      placeholder: "Select sub-head…",
      options: (r) => taxonomy.getSubheads(r.head_of_expense),      cellClass: "font-medium",
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown
          bare
          value={typeof value === "string" ? value : ""}
          options={taxonomy.getSubheads(row.head_of_expense)}
          onChange={(next) => onChange(next)}
          onAdd={
            row.head_of_expense
              ? async (name) => { await taxonomy.addSubhead(row.head_of_expense, name); }
              : undefined
          }
          placeholder={row.head_of_expense ? "Select sub-head…" : "Pick head first"}
          addLabel="sub head"
          disabled={!row.head_of_expense}
        />
      ),
    },
    {
      key: "particular_name", header: "Particular", type: "text", width: 220,
      placeholder: "e.g. artist / vendor name",      cellClass: "font-semibold",
    },
    {
      key: "vendor_name", header: "Vendor / Party", type: "text", width: 180,
      placeholder: "Type…",
    },
    {
      key: "budgeted_amount", header: "Budgeted", type: "number", width: 150,
      placeholder: "0.00",
      cellClass: "font-semibold",
    },
    {
      key: "paid", header: "Paid", type: "computed", width: 140,
      format: (v) => v === null || v === undefined ? "—" : inr(v),
      compute: (r) => r.paid_amount,
    },
    {
      key: "balance", header: "Balance", type: "computed", width: 150,
      cellClass: "bg-[#eef2ff] font-semibold",
      format: (v) => v === null || v === undefined ? "—" : inr(v),
      compute: (r) => (r.id ? num(r.budgeted_amount) - num(r.paid_amount) : null),
    },
    {
      key: "entry_count", header: "Entries", type: "computed", width: 90,
      format: (v) => (v === null || v === undefined ? "—" : String(v)),
      compute: (r) => r.entry_count,
    },
    { key: "pan_number", header: "PAN", type: "text", width: 130 },
    { key: "gst_number", header: "GST No.", type: "text", width: 170 },
    { key: "bank_account_name", header: "Beneficiary", type: "text", width: 170 },
    { key: "bank_account_number", header: "Account No.", type: "text", width: 160 },
    { key: "ifsc_code", header: "IFSC", type: "text", width: 140 },
    { key: "description", header: "Description / Notes", type: "text", width: 440, placeholder: "Remarks…" },
    ...extraSheetCols,
    {
      key: "_actions", header: "", type: "action", width: 64,
      render: (r) => (
        <div className="flex items-center gap-1 justify-center">
          {r.note && (
            <button
              onClick={() => openNotePopover(r)}
              title={r.note}
              className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-amber-600"
            >
              <StickyNote size={11} />
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground"
                aria-label="Row actions"
              >
                <MoreHorizontal size={13} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onSelect={() => handleDuplicateRow(r)} className="text-[12px]">
                <Copy size={12} /> Duplicate
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="text-[12px]">
                  <Palette size={12} /> Highlight
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {COLOR_SWATCHES.map((sw) => (
                    <DropdownMenuItem
                      key={sw.value}
                      onSelect={() => handleHighlight(r, sw.value === "none" ? null : sw.value)}
                      className="text-[12px]"
                    >
                      <span className={`inline-block h-3 w-3 rounded ${sw.bg} mr-2`} /> {sw.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem onSelect={() => openNotePopover(r)} className="text-[12px]">
                <StickyNote size={12} /> {r.note ? "Edit note" : "Add note"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => onDeleteRow(r)}
                variant="destructive"
                className="text-[12px]"
              >
                <Trash2 size={12} /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ] as SheetColumn<BudgetRow>[]).filter((c) => canEditCols || c.key !== "_actions"),
    [taxonomy, onDeleteRow, extraSheetCols, handleDuplicateRow, handleHighlight, openNotePopover, canEditCols]);

  // Wrap every column's cellClass to overlay the row's color_class swatch
  // (mirrors the Movie Budget Workbook).
  const wrappedColumns = useMemo<SheetColumn<BudgetRow>[]>(
    () => columns.map((col) => {
      const orig = col.cellClass;
      const next: SheetColumn<BudgetRow>["cellClass"] = (r: BudgetRow) => {
        const base = typeof orig === "function" ? orig(r) : (orig ?? "");
        const bg = r.color_class ? ROW_COLOR_BG[r.color_class] ?? "" : "";
        return [base, bg].filter(Boolean).join(" ");
      };
      return { ...col, cellClass: next };
    }),
    [columns],
  );

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref={backHref}
        actions={
          <div className="flex items-center gap-2">
            {canEditCols && (
              <Button variant="outline" size="sm" onClick={() => setShowColumnsDialog(true)}>
                <Columns3 size={13} strokeWidth={1.5} /> Columns
              </Button>
            )}
            {canEditCols && distinctHeads.length > 0 && (
              <Button variant="outline" size="sm" onClick={toggleAllCollapse}
                title={allCollapsed ? "Expand all heads" : "Collapse all heads"}>
                {allCollapsed
                  ? <><ChevronsUpDown size={12} /> Expand all</>
                  : <><ChevronsDownUp size={12} /> Collapse all</>}
              </Button>
            )}
            {canEditCols && (
              <Button variant="outline" size="sm" onClick={triggerImport}
                title="Import rows from an .xlsx file">
                <Upload size={13} strokeWidth={1.5} /> Import
              </Button>
            )}
            <Button
              variant="outline" size="sm"
              onClick={async () => {
                try {
                  await api.download(`/projects/${projectId}/budget-lines.xlsx`, "total-movie-budget.xlsx");
                } catch (err) {
                  const msg = err instanceof Error ? err.message : "Download failed";
                  toast.error(msg);
                }
              }}
            >
              <Download size={13} strokeWidth={1.5} /> Excel
            </Button>
            {canEditCols && undo.canUndo && (
              <Button variant="outline" size="sm" onClick={() => undo.undo()} title="Undo (Ctrl+Z)">
                <Undo2 size={12} /> Undo ({undo.size})
              </Button>
            )}
            <Button size="sm" disabled={saving} onClick={flushAndSave}>
              <Save size={13} strokeWidth={1.5} /> {saving ? "Saving…" : "Save all"}
            </Button>
          </div>
        }
      />

      <div className="sticky top-0 z-30 border-b border-border bg-card flex-shrink-0">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="px-6 h-10 bg-card rounded-none border-b border-transparent gap-1">
            <TabsTrigger value="Sheet" className="text-[12px]">Sheet</TabsTrigger>
            <TabsTrigger value="Summary" className="text-[12px]">
              <Layers size={12} strokeWidth={1.5} className="mr-1" /> Summary
            </TabsTrigger>
          </TabsList>

          <TabsContent value="Sheet" className="m-0">
            {loading ? (
              <div className="flex items-center justify-center h-40 text-muted-foreground text-[12px]">
                Loading…
              </div>
            ) : (
              <div className="flex-1 min-h-[60vh]">
                <EditableSheet<BudgetRow>
                  columns={wrappedColumns}
                  rows={displayRows}
                  rowKey={(r) => r._key}
                  onCellChange={onCellChange}
                  readOnly={!canEditCols}
                  sectionOf={(r) => r.head_of_expense || "—"}
                  storageKey="tmb-flat-v2"
                />
              </div>
            )}
          </TabsContent>

          <TabsContent value="Summary" className="m-0">
            <BudgetSummaryView projectId={projectId} refreshKey={summaryRefresh} />
          </TabsContent>
        </Tabs>
      </div>

      {activeTab === "Sheet" && (
        <div className="px-6 py-2 border-t border-border bg-card flex items-center gap-3 flex-shrink-0">
          {distinctHeads.length <= 1 ? (
            <Button variant="outline" size="sm" onClick={() => handleAddRow(distinctHeads[0] ?? "")}>
              <Plus size={13} strokeWidth={1.5} /> Add row
            </Button>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" title="Add a row under a Head of Expense">
                  <Plus size={13} strokeWidth={1.5} /> Add row <ChevronDown size={10} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56 max-h-80 overflow-y-auto">
                <DropdownMenuItem onSelect={() => handleAddRow("")} className="text-[12px] italic text-muted-foreground">
                  (pick head later)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {distinctHeads.map((h) => (
                  <DropdownMenuItem
                    key={h}
                    onSelect={() => handleAddRow(h)}
                    className="text-[12px]"
                  >
                    {h}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="text-[11px] text-muted-foreground">
            {allRows.length} row{allRows.length !== 1 ? "s" : ""}
            {" · "}
            {allRows.filter((r) => !!r.id).length} saved
            {collapsedHeads.size > 0 && (
              <> · {collapsedHeads.size} head{collapsedHeads.size !== 1 ? "s" : ""} collapsed</>
            )}
          </span>
        </div>
      )}

      <AddColumnDialog
        open={showColumnsDialog}
        onClose={() => setShowColumnsDialog(false)}
        projectId={projectId}
        target="budget_lines"
        current={extraCols}
        onSaved={setExtraCols}
      />

      <ImportPreviewDialog
        open={!!importDiff}
        onClose={() => { setImportDiff(null); setImportFile(null); }}
        diff={importDiff}
        onConfirm={confirmImport}
      />

      <input
        ref={importFileRef}
        type="file"
        accept=".xlsx"
        className="hidden"
        onChange={onImportFile}
      />

      {/* Note popover — anchored to a hidden trigger so we can open it from
          either the row's note icon or the row context menu. */}
      <Popover open={!!notePopFor} onOpenChange={(o) => !o && setNotePopFor(null)}>
        <PopoverTrigger asChild><span className="sr-only" /></PopoverTrigger>
        <PopoverContent className="w-72">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">
            Note · {notePopFor?.particular_name || notePopFor?.head_of_expense || "row"}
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

      <AlertDialog open={!!deleteRow} onOpenChange={() => setDeleteRow(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete budget line?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>&quot;{deleteRow?.particular_name}&quot; will be removed from the budget.</p>
                {deleteRow && (deleteRow.entry_count ?? 0) > 0 ? (
                  <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                    This particular has <strong>{deleteRow.entry_count}</strong> linked
                    {(deleteRow.entry_count ?? 0) === 1 ? " entry" : " entries"}.
                    Delete is blocked until those entries are removed or unlinked.
                  </p>
                ) : (
                  <p className="text-xs text-gray-500">Soft-deleted — audit history retained.</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={!!deleteRow && (deleteRow.entry_count ?? 0) > 0}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50 disabled:pointer-events-none"
            >Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
