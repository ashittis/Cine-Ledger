"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { getGroupForHead } from "@/app/lib/expenseTaxonomy";
import { useAutoSave } from "@/app/hooks/useAutoSave";
import { useConfirm } from "@/app/context/ConfirmDialog";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { DocumentViewer } from "@/app/components/shared/DocumentViewer";
import { Dialog, DialogContent, DialogTitle } from "@/app/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs";
import { Button } from "@/app/components/ui/button";
import { toast } from "sonner";
import { Plus, Save, Trash2, Upload, Loader2, FileText, X, PackagePlus, Clock } from "lucide-react";

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const round2 = (n: number) => Math.round(n * 100) / 100;
const fmtPlain = (v: number | null) => (v === null || v === undefined ? "" : String(round2(Number(v))));
// Money cells: Indian (lakh/crore) comma grouping, up to 2 decimals. Used for
// price/amount columns only — counts and percentages keep fmtPlain.
const fmtMoney = (v: number | null) =>
  v === null || v === undefined ? "" : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(round2(Number(v)));

// Same GST slabs as the PR sheet.
const CGST_OPTS = [0, 2.5, 6, 9, 14];
const IGST_OPTS = [0, 5, 12, 18, 28];

interface VendorDoc { id: string; doc_type: string; file_name: string }

interface BudgetLineApi {
  id: string;
  code?: string | null;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  budgeted_amount: number | string;
  unit?: string | null;
  no_of_units?: number | string | null;
  rate?: number | string | null;
  cgst_rate?: number | string;
  sgst_rate?: number | string;
  igst_rate?: number | string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_number: string;
  aadhar_number?: string;
  note?: string | null;
  documents?: VendorDoc[];
}

interface InvRow {
  _key: number;
  id?: string;
  code: string;
  expense_group: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;     // = vendor name
  budgeted_amount: number | null;
  unit: string;                // Unit / Description
  no_of_units: number | null;
  rate: number | null;
  cgst_rate: number;
  sgst_rate: number;
  igst_rate: number;
  note: string;                // Remarks
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_number: string;
  aadhar_number: string;
  documents: VendorDoc[];
}

// One merged row per unique Unit / Description for the read-only Item List tab.
interface ItemAgg {
  _key: number;
  code: string;        // first registration's code for this item
  unit: string;
  units: number;
  rate: number;        // blended: price / units
  price: number;
  cgst_rate: number;   // blended: cgst_amount / price * 100
  cgst_amount: number;
  sgst_rate: number;
  sgst_amount: number;
  igst_rate: number;
  igst_amount: number;
  total_price: number;
  note: string;        // joined remarks across the item's purchases
}

let _seq = 1;

const fromLine = (l: BudgetLineApi): InvRow => ({
  _key: _seq++,
  id: l.id,
  code: l.code || "",
  expense_group: getGroupForHead(l.head_of_expense),
  head_of_expense: l.head_of_expense,
  sub_head_of_expense: l.sub_head_of_expense,
  particular_name: l.particular_name,
  budgeted_amount: Number(l.budgeted_amount),
  unit: l.unit || "",
  no_of_units: l.no_of_units !== null && l.no_of_units !== undefined ? Number(l.no_of_units) : null,
  rate: l.rate !== null && l.rate !== undefined ? Number(l.rate) : null,
  cgst_rate: Number(l.cgst_rate ?? 0),
  sgst_rate: Number(l.sgst_rate ?? 0),
  igst_rate: Number(l.igst_rate ?? 0),
  note: l.note || "",
  bank_account_name: l.bank_account_name || "",
  bank_account_number: l.bank_account_number || "",
  ifsc_code: l.ifsc_code || "",
  pan_number: l.pan_number || "",
  aadhar_number: l.aadhar_number || "",
  documents: Array.isArray(l.documents) ? l.documents : [],
});

const blankRow = (): InvRow => ({
  _key: _seq++,
  code: "",
  expense_group: "", head_of_expense: "", sub_head_of_expense: "", particular_name: "",
  budgeted_amount: null, unit: "", no_of_units: null, rate: null,
  cgst_rate: 0, sgst_rate: 0, igst_rate: 0, note: "",
  bank_account_name: "", bank_account_number: "", ifsc_code: "",
  pan_number: "", aadhar_number: "", documents: [],
});

const priceOf = (r: InvRow) => round2(num(r.no_of_units) * num(r.rate));
const cgstAmtOf = (r: InvRow) => round2(priceOf(r) * num(r.cgst_rate) / 100);
const sgstAmtOf = (r: InvRow) => round2(priceOf(r) * num(r.sgst_rate) / 100);
const igstAmtOf = (r: InvRow) => round2(priceOf(r) * num(r.igst_rate) / 100);
const totalPriceOf = (r: InvRow) => {
  const p = priceOf(r);
  return round2(p + p * (num(r.cgst_rate) + num(r.sgst_rate) + num(r.igst_rate)) / 100);
};

// Item identity for unit aggregation: trimmed, case-insensitive Unit / Description.
const unitKey = (s: string) => s.trim().toLowerCase();

// Document slots an inventory row can hold. Files chosen on a draft row (no id
// yet) are queued by `${rowKey}:${docType}` and flushed once the row is saved.
const INVENTORY_DOC_TYPES = ["pan_card", "aadhar_gst_copy"] as const;

const buildBody = (r: InvRow): Record<string, unknown> => ({
  kind: "inventory",
  head_of_expense: r.head_of_expense,
  sub_head_of_expense: r.sub_head_of_expense,
  particular_name: r.particular_name.trim(),
  vendor_name: r.particular_name.trim(),
  budgeted_amount: num(r.budgeted_amount),
  unit: r.unit,
  no_of_units: r.no_of_units,
  rate: r.rate,
  cgst_rate: num(r.cgst_rate),
  sgst_rate: num(r.sgst_rate),
  igst_rate: num(r.igst_rate),
  note: r.note,
  bank_account_name: r.bank_account_name,
  bank_account_number: r.bank_account_number,
  ifsc_code: r.ifsc_code,
  pan_number: r.pan_number,
  aadhar_number: r.aadhar_number,
});

const canCreate = (r: InvRow) =>
  !!r.head_of_expense && !!r.sub_head_of_expense && !!r.particular_name.trim();

// Roles allowed to register/edit inventory. Everyone else (CEO, Financial
// Controller, producer, EP, audit) gets a read-only view of the registry.
const INVENTORY_EDIT_ROLES = new Set(["accountant", "accounts_team", "admin"]);

export function InventoryView() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { projectId } = useParams() as { projectId: string };
  const canEdit = !!user && INVENTORY_EDIT_ROLES.has(user.role);
  const backHref =
    user?.role === "accounts_team" ? "/accounts-team"
    : user?.role === "ceo" ? "/ceo"
    : user?.role === "finance_controller" ? "/finance-controller"
    : "/accountant";
  const taxonomy = useProjectTaxonomy(projectId);

  // Viewers have no draft/register tab — open straight on the registered list.
  const [tab, setTab] = useState<string>(canEdit ? "register" : "list");
  const [savedRows, setSavedRows] = useState<InvRow[]>([]);
  const [draftRows, setDraftRows] = useState<InvRow[]>(() => Array.from({ length: 5 }, blankRow));
  const [loading, setLoading] = useState(true);
  const [savingList, setSavingList] = useState(false);
  const [viewDocId, setViewDocId] = useState<string | null>(null);
  const [busyDoc, setBusyDoc] = useState<Set<string>>(new Set());
  // Files chosen on an unsaved draft row — held (keyed `${rowKey}:${docType}`)
  // until the row auto-creates (gets an id), then flushed to the upload endpoint.
  const queuedDocs = useRef<Map<string, File>>(new Map());
  const [queuedTick, setQueuedTick] = useState(0);

  const draftRef = useRef<InvRow[]>(draftRows);
  const savedRef = useRef<InvRow[]>(savedRows);
  useEffect(() => { draftRef.current = draftRows; }, [draftRows]);
  useEffect(() => { savedRef.current = savedRows; }, [savedRows]);
  const creating = useRef<Set<number>>(new Set());
  // Keys of rows edited since the last save. Nothing is persisted until the
  // user clicks "Save all" — typing never auto-creates a registered item.
  const dirty = useRef<Set<number>>(new Set());
  const autosave = useAutoSave({ debounceMs: 600 });

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const lines = await api.get<BudgetLineApi[]>(`/projects/${projectId}/budget-lines?kind=inventory`);
      setSavedRows(lines.map(fromLine));
    } catch {
      setSavedRows([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  // Sum of No. of Units per item (keyed by Unit / Description) across all
  // registered rows — drives the "Total Units" column.
  const unitTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of savedRows) {
      const k = unitKey(r.unit);
      if (!k) continue;
      m.set(k, (m.get(k) ?? 0) + num(r.no_of_units));
    }
    return m;
  }, [savedRows]);

  // Merge all purchases of the same item into one read-only row for the Item List.
  const itemAggRows = useMemo<ItemAgg[]>(() => {
    const groups = new Map<string, ItemAgg>();
    const notes = new Map<string, Set<string>>(); // distinct remarks per item
    let key = 1;
    for (const r of savedRows) {
      const k = unitKey(r.unit);
      if (!k) continue;
      let g = groups.get(k);
      if (!g) {
        g = {
          _key: key++, code: r.code || "", unit: r.unit.trim(), units: 0, rate: 0, price: 0,
          cgst_rate: 0, cgst_amount: 0, sgst_rate: 0, sgst_amount: 0,
          igst_rate: 0, igst_amount: 0, total_price: 0, note: "",
        };
        groups.set(k, g);
        notes.set(k, new Set());
      }
      g.units += num(r.no_of_units);
      g.price = round2(g.price + priceOf(r));
      g.cgst_amount = round2(g.cgst_amount + cgstAmtOf(r));
      g.sgst_amount = round2(g.sgst_amount + sgstAmtOf(r));
      g.igst_amount = round2(g.igst_amount + igstAmtOf(r));
      g.total_price = round2(g.total_price + totalPriceOf(r));
      if (r.note.trim()) notes.get(k)!.add(r.note.trim());
    }
    // Derive blended rate / percentages so each row stays internally consistent.
    for (const [k, g] of groups) {
      g.rate = g.units ? round2(g.price / g.units) : 0;
      g.cgst_rate = g.price ? round2(g.cgst_amount / g.price * 100) : 0;
      g.sgst_rate = g.price ? round2(g.sgst_amount / g.price * 100) : 0;
      g.igst_rate = g.price ? round2(g.igst_amount / g.price * 100) : 0;
      g.note = Array.from(notes.get(k) ?? []).join("; ");
    }
    return Array.from(groups.values());
  }, [savedRows]);

  const patchRow = (key: number, mut: (r: InvRow) => InvRow) => {
    setDraftRows((p) => p.map((r) => (r._key === key ? mut(r) : r)));
    setSavedRows((p) => p.map((r) => (r._key === key ? mut(r) : r)));
  };

  const scheduleSave = useCallback((rowKey: number) => {
    autosave.schedule(rowKey, async () => {
      const r = draftRef.current.find((x) => x._key === rowKey) ?? savedRef.current.find((x) => x._key === rowKey);
      if (!r) return;
      if (r.id) {
        await api.patch(`/budget-lines/${r.id}`, buildBody(r));
        return;
      }
      if (creating.current.has(rowKey) || !canCreate(r)) return;
      creating.current.add(rowKey);
      try {
        const out = await api.post<BudgetLineApi>(`/projects/${projectId}/budget-lines`, buildBody(r));
        setDraftRows((prev) => prev.map((x) => (x._key === rowKey ? { ...x, id: out.id } : x)));
        // Flush any documents the user queued before the row had an id.
        for (const docType of INVENTORY_DOC_TYPES) {
          const qkey = `${rowKey}:${docType}`;
          const queued = queuedDocs.current.get(qkey);
          if (!queued) continue;
          queuedDocs.current.delete(qkey);
          setQueuedTick((t) => t + 1);
          setBusyDoc((s) => new Set(s).add(qkey));
          try {
            const fd = new FormData();
            fd.append("file", queued);
            fd.append("doc_type", docType);
            const created = await api.upload<VendorDoc>(`/budget-lines/${out.id}/documents`, fd);
            patchRow(rowKey, (x) => ({ ...x, documents: [...x.documents.filter((d) => d.doc_type !== docType), created] }));
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Document upload failed");
          } finally {
            setBusyDoc((s) => { const n = new Set(s); n.delete(qkey); return n; });
          }
        }
      } finally {
        creating.current.delete(rowKey);
      }
    });
  }, [autosave, projectId]);

  const onCellChange = useCallback((rowKey: number | string, field: string, value: unknown) => {
    const key = typeof rowKey === "number" ? rowKey : Number(rowKey);
    patchRow(key, (r) => {
      if (field === "expense_group") return { ...r, expense_group: String(value ?? ""), head_of_expense: "", sub_head_of_expense: "" };
      if (field === "head_of_expense" && value !== r.head_of_expense) return { ...r, head_of_expense: String(value ?? ""), sub_head_of_expense: "", expense_group: getGroupForHead(String(value ?? "")) };
      return { ...r, [field]: value } as InvRow;
    });
    // Local edit only — mark the row dirty; it persists when the user clicks "Save all".
    dirty.current.add(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addDraftRows = () => setDraftRows((p) => [...p, ...Array.from({ length: 5 }, blankRow)]);

  const onDeleteRow = useCallback(async (r: InvRow) => {
    const ok = await confirm({
      title: "Delete this inventory item?",
      description: r.id ? `"${r.particular_name || "Item"}" will be removed.` : "This unsaved row will be discarded.",
      confirmLabel: "Delete", tone: "destructive",
    });
    if (!ok) return;
    if (r.id) {
      try {
        await api.delete(`/budget-lines/${r.id}`);
        toast.success("Inventory item deleted");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Delete failed (item may have linked entries)");
        return;
      }
    }
    setDraftRows((p) => p.filter((x) => x._key !== r._key));
    setSavedRows((p) => p.filter((x) => x._key !== r._key));
  }, [confirm]);

  const flushAndSave = async () => {
    setSavingList(true);
    try {
      const keys = new Set<number>();
      // New draft rows that are complete enough to create.
      for (const r of draftRef.current) {
        if (!r.id && canCreate(r)) keys.add(r._key);
      }
      // Existing saved rows that were edited (e.g. in the Registered items tab).
      for (const k of dirty.current) {
        const r = savedRef.current.find((x) => x._key === k);
        if (r?.id) keys.add(k);
      }
      for (const k of keys) {
        if (!creating.current.has(k)) scheduleSave(k);
      }
      await autosave.flushAll();
      dirty.current.clear();
      toast.success("All changes saved");
      // Reset the register form to a clean set of empty rows and reload the
      // saved list so the new items show up there (and only there).
      setDraftRows(Array.from({ length: 5 }, blankRow));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSavingList(false);
    }
  };

  // ── Document upload/view/delete (needs a saved row id) ────────────────────
  const uploadDoc = useCallback(async (row: InvRow, docType: string, file: File) => {
    if (!row.id) {
      toast.message("Fill Vendor Name, Head and Sub Head, then click Save all — the copy uploads with the item.");
      return;
    }
    const busyKey = `${row._key}:${docType}`;
    setBusyDoc((s) => new Set(s).add(busyKey));
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("doc_type", docType);
      const created = await api.upload<VendorDoc>(`/budget-lines/${row.id}/documents`, fd);
      patchRow(row._key, (r) => ({ ...r, documents: [...r.documents.filter((d) => d.doc_type !== docType), created] }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusyDoc((s) => { const n = new Set(s); n.delete(busyKey); return n; });
    }
  }, []);

  const deleteDoc = useCallback(async (row: InvRow, doc: VendorDoc) => {
    try {
      await api.delete(`/documents/${doc.id}`);
      patchRow(row._key, (r) => ({ ...r, documents: r.documents.filter((d) => d.id !== doc.id) }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete document");
    }
  }, []);

  const renderDocCell = useCallback((row: InvRow, docType: string) => {
    const doc = row.documents.find((d) => d.doc_type === docType);
    const busyKey = `${row._key}:${docType}`;
    if (busyDoc.has(busyKey)) {
      return <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground"><Loader2 size={12} className="animate-spin" /> Uploading…</span>;
    }
    if (doc) {
      return (
        <span className="inline-flex items-center gap-1.5">
          <button type="button" onClick={() => setViewDocId(doc.id)}
            className="text-emerald-700 hover:underline text-[12px] font-medium inline-flex items-center gap-1">
            <FileText size={12} /> View
          </button>
          {canEdit && (
            <button type="button" onClick={() => deleteDoc(row, doc)} title="Remove"
              className="text-muted-foreground hover:text-destructive">
              <X size={12} />
            </button>
          )}
        </span>
      );
    }
    // View-only: nothing to upload, just show a placeholder for the empty slot.
    if (!canEdit) return <span className="text-muted-foreground/40">—</span>;
    // Draft row without an id yet: let the user pick a file now; it is queued
    // and uploaded once the row is saved (via "Save all") and gets an id.
    if (!row.id) {
      const queued = queuedDocs.current.get(busyKey);
      if (queued) {
        return (
          <span className="inline-flex items-center gap-1.5 max-w-[190px]">
            <span className="truncate text-[12px] text-amber-700" title={`${queued.name} — uploads when the row saves`}>
              <Clock size={11} className="inline mr-1 -mt-0.5" />{queued.name}
            </span>
            <button type="button" title="Remove"
              onClick={() => { queuedDocs.current.delete(busyKey); setQueuedTick((t) => t + 1); }}
              className="text-muted-foreground hover:text-destructive">
              <X size={12} />
            </button>
          </span>
        );
      }
      return (
        <label className="inline-flex items-center gap-1 text-[12px] text-primary cursor-pointer hover:underline">
          <Upload size={12} /> Upload
          <input type="file" accept="image/*,.pdf,.doc,.docx" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) { queuedDocs.current.set(busyKey, f); setQueuedTick((t) => t + 1); } e.target.value = ""; }} />
        </label>
      );
    }
    return (
      <label className="inline-flex items-center gap-1 text-[12px] text-primary cursor-pointer hover:underline">
        <Upload size={12} /> Upload
        <input type="file" accept="image/*,.pdf,.doc,.docx" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadDoc(row, docType, f); e.target.value = ""; }} />
      </label>
    );
  }, [busyDoc, deleteDoc, uploadDoc, queuedTick, canEdit]);

  const columns = useMemo<SheetColumn<InvRow>[]>(() => ([
    { key: "code", header: "Code", type: "text", width: 100, locked: () => true, cellClass: "font-mono text-[12px] text-muted-foreground" },
    { key: "particular_name", header: "Vendor Name", type: "text", width: 200, placeholder: "Vendor name…", cellClass: "font-semibold" },
    { key: "expense_group", header: "Group", type: "select", width: 220, placeholder: "Select group…", options: () => taxonomy.groups,
      renderEdit: (_row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""} options={taxonomy.groups}
          onChange={(next) => onChange(next)} placeholder="Select group…" />
      ) },
    { key: "head_of_expense", header: "Head of Expenses", type: "select", width: 190, placeholder: "Select head…", options: (r) => r.expense_group ? taxonomy.getHeadsForGroup(r.expense_group) : taxonomy.heads,
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""} options={row.expense_group ? taxonomy.getHeadsForGroup(row.expense_group) : taxonomy.heads}
          onChange={(next) => onChange(next)} onAdd={async (name, phase) => { await taxonomy.addHead(name, phase); }}
          placeholder="Select head…" addLabel="head of expense" requirePhaseOnAdd />
      ) },
    { key: "sub_head_of_expense", header: "Sub Head of Expenses", type: "select", width: 200, placeholder: "Select sub-head…", options: (r) => taxonomy.getSubheads(r.head_of_expense),
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""} options={taxonomy.getSubheads(row.head_of_expense)}
          onChange={(next) => onChange(next)} onAdd={row.head_of_expense ? async (name) => { await taxonomy.addSubhead(row.head_of_expense, name); } : undefined}
          placeholder={row.head_of_expense ? "Select sub-head…" : "Pick head first"} addLabel="sub head" disabled={!row.head_of_expense} />
      ) },
    { key: "budgeted_amount", header: "Budget", type: "number", money: true, width: 130, placeholder: "0" },
    { key: "unit", header: "Unit / Description", type: "text", width: 440, placeholder: "e.g. pieces / metres" },
    { key: "no_of_units", header: "No. of Units", type: "number", width: 120, placeholder: "0" },
    { key: "total_units", header: "Total Units", type: "computed", width: 110, format: fmtPlain, compute: (r) => unitTotals.get(unitKey(r.unit)) ?? 0, cellClass: "font-semibold" },
    { key: "rate", header: "Rate of Unit", type: "number", money: true, width: 130, placeholder: "0" },
    { key: "price", header: "Price", type: "computed", width: 130, format: fmtMoney, compute: (r) => priceOf(r) },
    { key: "cgst_rate", header: "CGST %", type: "select", width: 90, numeric: true, placeholder: "0", options: () => CGST_OPTS },
    { key: "cgst_amount", header: "CGST Amount", type: "computed", width: 120, format: fmtMoney, compute: cgstAmtOf },
    { key: "sgst_rate", header: "SGST %", type: "select", width: 90, numeric: true, placeholder: "0", options: () => CGST_OPTS },
    { key: "sgst_amount", header: "SGST Amount", type: "computed", width: 120, format: fmtMoney, compute: sgstAmtOf },
    { key: "igst_rate", header: "IGST %", type: "select", width: 90, numeric: true, placeholder: "0", options: () => IGST_OPTS },
    { key: "igst_amount", header: "IGST Amount", type: "computed", width: 120, format: fmtMoney, compute: igstAmtOf },
    { key: "total_price", header: "Total Price", type: "computed", width: 140, format: fmtMoney, compute: (r) => totalPriceOf(r), cellClass: "font-semibold" },
    { key: "note", header: "Remarks", type: "text", width: 200, placeholder: "Remarks…" },
    { key: "bank_account_name", header: "Beneficiary Account Name", type: "text", width: 210 },
    { key: "bank_account_number", header: "Beneficiary Account Number", type: "text", width: 220 },
    { key: "ifsc_code", header: "Beneficiary IFSC Code", type: "text", width: 180 },
    { key: "pan_number", header: "PAN Number", type: "text", width: 150 },
    { key: "_pan_card", header: "PAN Card Upload", type: "action", width: 170, render: (r) => renderDocCell(r, "pan_card") },
    { key: "_aadhar_gst_copy", header: "GST Certificate Copy", type: "action", width: 200, render: (r) => renderDocCell(r, "aadhar_gst_copy") },
    { key: "_actions", header: "", type: "action", width: 48,
      render: (r) => (
        <button onClick={() => onDeleteRow(r)} title="Delete item"
          className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-destructive">
          <Trash2 size={14} />
        </button>
      ) },
  ] as SheetColumn<InvRow>[]).filter((c) => canEdit || c.key !== "_actions"), [taxonomy, renderDocCell, onDeleteRow, unitTotals, canEdit]);

  // Register tab omits "Total Units" — that running per-item total is only
  // meaningful once items are saved (Registered items / Item list tabs).
  const registerColumns = useMemo<SheetColumn<InvRow>[]>(
    // Drop "total_units" (only meaningful once saved) and "code" (auto-assigned
    // on save — shown on the Registered items / Item list tabs only).
    () => columns.filter((c) => c.key !== "total_units" && c.key !== "code"),
    [columns],
  );

  // Read-only column set for the Item List tab (merged, item-centric view).
  const itemColumns = useMemo<SheetColumn<ItemAgg>[]>(() => [
    { key: "code", header: "Code", type: "text", width: 100, locked: () => true, cellClass: "font-mono text-[12px] text-muted-foreground" },
    { key: "unit", header: "Unit / Description", type: "text", width: 440, locked: () => true, cellClass: "font-semibold" },
    { key: "total_units", header: "Total Units", type: "computed", width: 110, format: fmtPlain, compute: (r) => r.units, cellClass: "font-semibold" },
    { key: "rate", header: "Rate of Unit", type: "computed", width: 130, format: fmtMoney, compute: (r) => r.rate },
    { key: "price", header: "Price", type: "computed", width: 130, format: fmtMoney, compute: (r) => r.price },
    { key: "cgst_rate", header: "CGST %", type: "computed", width: 90, format: fmtPlain, compute: (r) => r.cgst_rate },
    { key: "cgst_amount", header: "CGST Amount", type: "computed", width: 120, format: fmtMoney, compute: (r) => r.cgst_amount },
    { key: "sgst_rate", header: "SGST %", type: "computed", width: 90, format: fmtPlain, compute: (r) => r.sgst_rate },
    { key: "sgst_amount", header: "SGST Amount", type: "computed", width: 120, format: fmtMoney, compute: (r) => r.sgst_amount },
    { key: "igst_rate", header: "IGST %", type: "computed", width: 90, format: fmtPlain, compute: (r) => r.igst_rate },
    { key: "igst_amount", header: "IGST Amount", type: "computed", width: 120, format: fmtMoney, compute: (r) => r.igst_amount },
    { key: "total_price", header: "Total Price", type: "computed", width: 140, format: fmtMoney, compute: (r) => r.total_price, cellClass: "font-semibold" },
    { key: "note", header: "Remarks", type: "text", width: 240, locked: () => true },
  ], []);

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref={backHref}
        actions={
          canEdit ? (
            <Button size="sm" disabled={savingList} onClick={flushAndSave}>
              <Save size={14} strokeWidth={1.5} /> {savingList ? "Saving…" : "Save all"}
            </Button>
          ) : null
        }
      />

      <Tabs value={tab} onValueChange={(v) => { setTab(v); if (v === "list" || v === "items") load(); }} className="flex-1 min-h-0 flex flex-col">
        <div className="px-6 pt-3 border-b bg-card flex-shrink-0">
          <TabsList className="bg-transparent gap-1">
            {canEdit && (
              <TabsTrigger value="register" className="text-[13px]"><PackagePlus size={14} className="mr-1.5" /> Register item</TabsTrigger>
            )}
            <TabsTrigger value="list" className="text-[13px]">
              Registered items
              <span className="ml-1.5 text-[11px] text-muted-foreground font-mono tabular-nums">{savedRows.length}</span>
            </TabsTrigger>
            <TabsTrigger value="items" className="text-[13px]">
              Item list
              <span className="ml-1.5 text-[11px] text-muted-foreground font-mono tabular-nums">{itemAggRows.length}</span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="register" className="flex-1 min-h-0 m-0 flex flex-col">
          <div className="px-6 py-2 border-b bg-card flex items-center gap-3 flex-shrink-0">
            <span className="text-[12px] text-muted-foreground">
              Fill a row to register an inventory vendor/item — click <strong>Save all</strong> to register it (requires Vendor Name, Head and Sub Head); Price &amp; Total Price compute automatically. Saved items become selectable in New Payment Requisition.
            </span>
            <Button variant="outline" size="sm" className="ml-auto" onClick={addDraftRows}>
              <Plus size={14} /> Add rows
            </Button>
          </div>
          <div className="flex-1 min-h-0">
            <EditableSheet<InvRow> columns={registerColumns} rows={draftRows} rowKey={(r) => r._key} onCellChange={onCellChange} readOnly={!canEdit} storageKey="inventory-register-v6" />
          </div>
        </TabsContent>

        <TabsContent value="list" className="flex-1 min-h-0 m-0">
          {loading ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground text-[13px]">Loading…</div>
          ) : savedRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-2 text-muted-foreground">
              <p className="text-sm">No inventory items registered yet.</p>
              <Button variant="outline" size="sm" onClick={() => setTab("register")}>
                <PackagePlus size={14} /> Register your first item
              </Button>
            </div>
          ) : (
            <EditableSheet<InvRow> columns={columns} rows={savedRows} rowKey={(r) => r._key} onCellChange={onCellChange} readOnly={!canEdit} storageKey="inventory-list-v5" />
          )}
        </TabsContent>

        <TabsContent value="items" className="flex-1 min-h-0 m-0">
          {loading ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground text-[13px]">Loading…</div>
          ) : itemAggRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-2 text-muted-foreground">
              <p className="text-sm">No items yet — register an item with a Unit / Description to see it here.</p>
              <Button variant="outline" size="sm" onClick={() => setTab("register")}>
                <PackagePlus size={14} /> Register your first item
              </Button>
            </div>
          ) : (
            <EditableSheet<ItemAgg> columns={itemColumns} rows={itemAggRows} rowKey={(r) => r._key} onCellChange={() => {}} storageKey="inventory-items-v3" />
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={!!viewDocId} onOpenChange={(v) => !v && setViewDocId(null)}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-[820px] h-[80vh] p-0 gap-0 flex flex-col overflow-hidden">
          <DialogTitle className="sr-only">Document preview</DialogTitle>
          {viewDocId && <DocumentViewer docId={viewDocId} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
