"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { useAutoSave } from "@/app/hooks/useAutoSave";
import { useConfirm } from "@/app/context/ConfirmDialog";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { DocumentViewer } from "@/app/components/shared/DocumentViewer";
import { Dialog, DialogContent, DialogTitle } from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { toast } from "sonner";
import { Plus, Save, Trash2, Upload, Loader2, FileText, X } from "lucide-react";

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

interface VendorDoc { id: string; doc_type: string; file_name: string }

interface BudgetLineApi {
  id: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  budgeted_amount: number | string;
  vendor_name: string;
  pan_number: string;
  gst_number: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_aadhar_link_status?: string;
  documents?: VendorDoc[];
}

interface VendorRow {
  _key: number;
  id?: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;   // = vendor name
  budgeted_amount: number | null;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_number: string;
  gst_number: string;
  pan_aadhar_link_status: string;
  documents: VendorDoc[];
}

let _seq = 1;

const fromLine = (l: BudgetLineApi): VendorRow => ({
  _key: _seq++,
  id: l.id,
  head_of_expense: l.head_of_expense,
  sub_head_of_expense: l.sub_head_of_expense,
  particular_name: l.particular_name,
  budgeted_amount: Number(l.budgeted_amount),
  bank_account_name: l.bank_account_name || "",
  bank_account_number: l.bank_account_number || "",
  ifsc_code: l.ifsc_code || "",
  pan_number: l.pan_number || "",
  gst_number: l.gst_number || "",
  pan_aadhar_link_status: l.pan_aadhar_link_status || "",
  documents: Array.isArray(l.documents) ? l.documents : [],
});

const blankRow = (): VendorRow => ({
  _key: _seq++,
  head_of_expense: "", sub_head_of_expense: "", particular_name: "",
  budgeted_amount: null,
  bank_account_name: "", bank_account_number: "", ifsc_code: "",
  pan_number: "", gst_number: "", pan_aadhar_link_status: "",
  documents: [],
});

const DOC_COLS: { docType: string; label: string }[] = [
  { docType: "aadhar_gst_copy", label: "Aadhar/GST Copy" },
  { docType: "agreement_copy", label: "Agreement Copy" },
];

export function VendorRegistrationPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { projectId } = useParams() as { projectId: string };
  const backHref = user?.role === "accounts_team" ? "/accounts-team" : "/accountant";
  const taxonomy = useProjectTaxonomy(projectId);

  const [rows, setRows] = useState<VendorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [viewDocId, setViewDocId] = useState<string | null>(null);
  const [busyDoc, setBusyDoc] = useState<Set<string>>(new Set()); // `${rowKey}:${docType}`

  const rowsRef = useRef<VendorRow[]>(rows);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const dirtyFields = useRef<Map<string, Set<string>>>(new Map());
  const creating = useRef<Set<number>>(new Set());
  const autosave = useAutoSave({ debounceMs: 600 });

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const lines = await api.get<BudgetLineApi[]>(`/projects/${projectId}/budget-lines`);
      setRows(lines.map(fromLine));
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  const canCreate = (r: VendorRow) =>
    !!r.head_of_expense && !!r.sub_head_of_expense && !!r.particular_name.trim();

  const buildBody = (r: VendorRow): Record<string, unknown> => ({
    head_of_expense: r.head_of_expense,
    sub_head_of_expense: r.sub_head_of_expense,
    particular_name: r.particular_name.trim(),
    // Keep the legacy vendor_name field in sync with the vendor (particular) name.
    vendor_name: r.particular_name.trim(),
    budgeted_amount: num(r.budgeted_amount),
    bank_account_name: r.bank_account_name,
    bank_account_number: r.bank_account_number,
    ifsc_code: r.ifsc_code,
    pan_number: r.pan_number,
    gst_number: r.gst_number,
    pan_aadhar_link_status: r.pan_aadhar_link_status,
  });

  const scheduleSave = useCallback((rowKey: number) => {
    autosave.schedule(rowKey, async () => {
      const r = rowsRef.current.find((x) => x._key === rowKey);
      if (!r) return;
      if (r.id) {
        await api.patch(`/budget-lines/${r.id}`, buildBody(r));
        dirtyFields.current.delete(r.id);
        return;
      }
      if (creating.current.has(rowKey) || !canCreate(r)) return;
      creating.current.add(rowKey);
      try {
        const out = await api.post<BudgetLineApi>(`/projects/${projectId}/budget-lines`, buildBody(r));
        setRows((prev) => prev.map((x) => x._key === rowKey ? { ...x, id: out.id } : x));
      } finally {
        creating.current.delete(rowKey);
      }
    });
  }, [autosave, projectId]);

  const onCellChange = useCallback((rowKey: number | string, field: string, value: unknown) => {
    const key = typeof rowKey === "number" ? rowKey : Number(rowKey);
    setRows((prev) => prev.map((r) => {
      if (r._key !== key) return r;
      if (field === "head_of_expense" && value !== r.head_of_expense) {
        return { ...r, head_of_expense: String(value ?? ""), sub_head_of_expense: "" };
      }
      return { ...r, [field]: value } as VendorRow;
    }));
    queueMicrotask(() => scheduleSave(key));
  }, [scheduleSave]);

  const handleAddRow = () => setRows((prev) => [...prev, blankRow()]);

  const onDeleteRow = useCallback(async (r: VendorRow) => {
    const ok = await confirm({
      title: "Delete this vendor?",
      description: r.id
        ? `"${r.particular_name || "Vendor"}" will be removed from the registry.`
        : "This unsaved row will be discarded.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    if (r.id) {
      try {
        await api.delete(`/budget-lines/${r.id}`);
        toast.success("Vendor deleted");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Delete failed (vendor may have linked entries)");
        return;
      }
    }
    setRows((prev) => prev.filter((x) => x._key !== r._key));
  }, [confirm]);

  const flushAndSave = async () => {
    setSaving(true);
    try {
      for (const r of rowsRef.current) {
        if (!r.id && canCreate(r) && !creating.current.has(r._key)) scheduleSave(r._key);
      }
      await autosave.flushAll();
      toast.success("All changes saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  // ── Vendor document upload / view / delete ───────────────────────────────
  const uploadDoc = useCallback(async (row: VendorRow, docType: string, file: File) => {
    if (!row.id) {
      toast.message("Fill Vendor Name, Head and Sub Head first — the vendor saves automatically, then you can upload.");
      return;
    }
    const busyKey = `${row._key}:${docType}`;
    setBusyDoc((s) => new Set(s).add(busyKey));
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("doc_type", docType);
      const created = await api.upload<VendorDoc>(`/budget-lines/${row.id}/documents`, fd);
      setRows((prev) => prev.map((r) => r._key === row._key ? {
        ...r,
        documents: [...r.documents.filter((d) => d.doc_type !== docType), created],
      } : r));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusyDoc((s) => { const n = new Set(s); n.delete(busyKey); return n; });
    }
  }, []);

  const deleteDoc = useCallback(async (row: VendorRow, doc: VendorDoc) => {
    try {
      await api.delete(`/documents/${doc.id}`);
      setRows((prev) => prev.map((r) => r._key === row._key ? {
        ...r, documents: r.documents.filter((d) => d.id !== doc.id),
      } : r));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete document");
    }
  }, []);

  const renderDocCell = useCallback((row: VendorRow, docType: string) => {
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
          <button type="button" onClick={() => deleteDoc(row, doc)} title="Remove"
            className="text-muted-foreground hover:text-destructive">
            <X size={12} />
          </button>
        </span>
      );
    }
    if (!row.id) {
      return <span className="text-[11px] text-muted-foreground/60">Save row first</span>;
    }
    return (
      <label className="inline-flex items-center gap-1 text-[12px] text-primary cursor-pointer hover:underline">
        <Upload size={12} /> Upload
        <input
          type="file"
          accept="image/*,.pdf,.doc,.docx"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadDoc(row, docType, f); e.target.value = ""; }}
        />
      </label>
    );
  }, [busyDoc, deleteDoc, uploadDoc]);

  const columns = useMemo<SheetColumn<VendorRow>[]>(() => [
    { key: "particular_name", header: "Vendor Name", type: "text", width: 200,
      placeholder: "Vendor name…", cellClass: "font-semibold" },
    { key: "head_of_expense", header: "Head of Expenses", type: "select", width: 190,
      placeholder: "Select head…", options: () => taxonomy.heads,
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""}
          options={taxonomy.heads} onChange={(next) => onChange(next)}
          onAdd={async (name, phase) => { await taxonomy.addHead(name, phase); }}
          placeholder="Select head…" addLabel="head of expense" requirePhaseOnAdd />
      ) },
    { key: "sub_head_of_expense", header: "Sub Head", type: "select", width: 190,
      placeholder: "Select sub-head…", options: (r) => taxonomy.getSubheads(r.head_of_expense),
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""}
          options={taxonomy.getSubheads(row.head_of_expense)} onChange={(next) => onChange(next)}
          onAdd={row.head_of_expense ? async (name) => { await taxonomy.addSubhead(row.head_of_expense, name); } : undefined}
          placeholder={row.head_of_expense ? "Select sub-head…" : "Pick head first"}
          addLabel="sub head" disabled={!row.head_of_expense} />
      ) },
    { key: "budgeted_amount", header: "Budget", type: "number", width: 130, placeholder: "0" },
    { key: "bank_account_name", header: "Beneficiary Account Name", type: "text", width: 190 },
    { key: "bank_account_number", header: "Beneficiary Account Number", type: "text", width: 200 },
    { key: "ifsc_code", header: "Beneficiary IFSC Code", type: "text", width: 160 },
    { key: "pan_number", header: "PAN Number", type: "text", width: 140 },
    { key: "gst_number", header: "GST Number", type: "text", width: 170 },
    { key: "_aadhar_gst_copy", header: "Aadhar/GST Copy", type: "action", width: 150,
      render: (r) => renderDocCell(r, "aadhar_gst_copy") },
    { key: "_agreement_copy", header: "Agreement Copy", type: "action", width: 150,
      render: (r) => renderDocCell(r, "agreement_copy") },
    { key: "pan_aadhar_link_status", header: "PAN/Aadhar Link Status", type: "text", width: 180,
      placeholder: "e.g. Linked" },
    { key: "_actions", header: "", type: "action", width: 48,
      render: (r) => (
        <button onClick={() => onDeleteRow(r)} title="Delete vendor"
          className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-destructive">
          <Trash2 size={13} />
        </button>
      ) },
  ], [taxonomy, renderDocCell, onDeleteRow]);

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref={backHref}
        actions={
          <Button size="sm" disabled={saving} onClick={flushAndSave}>
            <Save size={13} strokeWidth={1.5} /> {saving ? "Saving…" : "Save all"}
          </Button>
        }
      />

      <div className="px-6 py-3 border-b bg-card flex items-center gap-3 flex-shrink-0">
        <span className="text-sm font-semibold text-foreground">Vendor Registration</span>
        <span className="text-[11px] text-muted-foreground">
          Register vendors once — their details auto-fill when you raise a PR with that vendor.
        </span>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40 text-muted-foreground text-[12px]">Loading…</div>
      ) : (
        <div className="flex-1 min-h-0">
          <EditableSheet<VendorRow>
            columns={columns}
            rows={rows}
            rowKey={(r) => r._key}
            onCellChange={onCellChange}
            storageKey="vendor-registration"
          />
        </div>
      )}

      <div className="px-6 py-2 border-t border-border bg-card flex items-center gap-3 flex-shrink-0">
        <Button variant="outline" size="sm" onClick={handleAddRow}>
          <Plus size={13} strokeWidth={1.5} /> Add vendor
        </Button>
        <span className="text-[11px] text-muted-foreground">
          {rows.length} vendor{rows.length !== 1 ? "s" : ""} · {rows.filter((r) => r.id).length} saved
        </span>
      </div>

      <Dialog open={!!viewDocId} onOpenChange={(v) => !v && setViewDocId(null)}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-[820px] h-[80vh] p-0 gap-0 flex flex-col overflow-hidden">
          <DialogTitle className="sr-only">Document preview</DialogTitle>
          {viewDocId && <DocumentViewer docId={viewDocId} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
