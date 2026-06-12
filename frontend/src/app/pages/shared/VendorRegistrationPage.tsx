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
import { Plus, Save, Trash2, Upload, Loader2, FileText, X, UserPlus, Clock, ExternalLink } from "lucide-react";

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

const LINK_OPTIONS = ["Linked", "Not Linked"];

// Document slots a vendor row can hold. Files chosen on a draft row (no id yet)
// are queued by `${rowKey}:${docType}` and flushed once the row is saved.
const VENDOR_DOC_TYPES = ["cancelled_cheque", "pan_card", "gst_certificate", "aadhar_gst_copy", "agreement_copy"] as const;

interface VendorDoc { id: string; doc_type: string; file_name: string }

interface BudgetLineApi {
  id: string;
  code?: string | null;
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
  contact_number?: string;
  email?: string;
  hsn_code?: string;
  aadhar_number?: string;
  documents?: VendorDoc[];
}

interface VendorRow {
  _key: number;
  id?: string;
  code: string;
  expense_group: string;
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
  contact_number: string;
  email: string;
  hsn_code: string;
  aadhar_number: string;
  documents: VendorDoc[];
}

let _seq = 1;

const fromLine = (l: BudgetLineApi): VendorRow => ({
  _key: _seq++,
  id: l.id,
  code: l.code || "",
  expense_group: getGroupForHead(l.head_of_expense),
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
  contact_number: l.contact_number || "",
  email: l.email || "",
  hsn_code: l.hsn_code || "",
  aadhar_number: l.aadhar_number || "",
  documents: Array.isArray(l.documents) ? l.documents : [],
});

const blankRow = (): VendorRow => ({
  _key: _seq++,
  code: "",
  expense_group: "", head_of_expense: "", sub_head_of_expense: "", particular_name: "",
  budgeted_amount: null,
  bank_account_name: "", bank_account_number: "", ifsc_code: "",
  pan_number: "", gst_number: "", pan_aadhar_link_status: "",
  contact_number: "", email: "", hsn_code: "", aadhar_number: "",
  documents: [],
});

const buildBody = (r: VendorRow): Record<string, unknown> => ({
  kind: "vendor",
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
  contact_number: r.contact_number,
  email: r.email,
  hsn_code: r.hsn_code,
  aadhar_number: r.aadhar_number,
});

const canCreate = (r: VendorRow) =>
  !!r.head_of_expense && !!r.sub_head_of_expense && !!r.particular_name.trim();

// Roles allowed to register/edit vendors. Everyone else (CEO, Financial
// Controller, producer, EP, audit) gets a read-only view of the registry.
const VENDOR_EDIT_ROLES = new Set(["accountant", "accounts_team", "admin"]);

export function VendorRegistrationPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { projectId } = useParams() as { projectId: string };
  const canEdit = !!user && VENDOR_EDIT_ROLES.has(user.role);
  const backHref =
    user?.role === "accounts_team" ? "/accounts-team"
    : user?.role === "ceo" ? "/ceo"
    : user?.role === "finance_controller" ? "/finance-controller"
    : "/accountant";
  const taxonomy = useProjectTaxonomy(projectId);

  // Viewers have no draft/register tab — open straight on the registered list.
  const [tab, setTab] = useState<string>(canEdit ? "register" : "list");
  const [savedRows, setSavedRows] = useState<VendorRow[]>([]);
  const [draftRows, setDraftRows] = useState<VendorRow[]>(() => Array.from({ length: 5 }, blankRow));
  const [loading, setLoading] = useState(true);
  const [savingList, setSavingList] = useState(false);
  const [viewDocId, setViewDocId] = useState<string | null>(null);
  const [busyDoc, setBusyDoc] = useState<Set<string>>(new Set());
  // Files chosen on an unsaved draft row — held (keyed `${rowKey}:${docType}`)
  // until the row auto-creates and gets an id, then flushed to the upload API.
  const queuedDocs = useRef<Map<string, File>>(new Map());
  const [queuedTick, setQueuedTick] = useState(0);

  const draftRef = useRef<VendorRow[]>(draftRows);
  const savedRef = useRef<VendorRow[]>(savedRows);
  useEffect(() => { draftRef.current = draftRows; }, [draftRows]);
  useEffect(() => { savedRef.current = savedRows; }, [savedRows]);
  const dirtyFields = useRef<Map<string, Set<string>>>(new Map());
  const creating = useRef<Set<number>>(new Set());
  // Keys of rows edited since the last save. Nothing persists until the user
  // clicks "Save all" — typing never auto-creates a vendor, so leaving the
  // page and returning shows a clean, empty register form.
  const dirty = useRef<Set<number>>(new Set());
  const autosave = useAutoSave({ debounceMs: 600 });

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const lines = await api.get<BudgetLineApi[]>(`/projects/${projectId}/budget-lines?kind=vendor`);
      setSavedRows(lines.map(fromLine));
    } catch {
      setSavedRows([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  // Find a row across both sheets, and patch it in whichever holds it.
  const patchRow = (key: number, mut: (r: VendorRow) => VendorRow) => {
    setDraftRows((p) => p.map((r) => (r._key === key ? mut(r) : r)));
    setSavedRows((p) => p.map((r) => (r._key === key ? mut(r) : r)));
  };

  const scheduleSave = useCallback((rowKey: number) => {
    autosave.schedule(rowKey, async () => {
      const r = draftRef.current.find((x) => x._key === rowKey) ?? savedRef.current.find((x) => x._key === rowKey);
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
        setDraftRows((prev) => prev.map((x) => (x._key === rowKey ? { ...x, id: out.id } : x)));
        // Flush any documents the user queued before the row had an id.
        for (const docType of VENDOR_DOC_TYPES) {
          const qkey = `${rowKey}:${docType}`;
          const file = queuedDocs.current.get(qkey);
          if (!file) continue;
          queuedDocs.current.delete(qkey);
          setQueuedTick((t) => t + 1);
          setBusyDoc((s) => new Set(s).add(qkey));
          try {
            const fd = new FormData();
            fd.append("file", file);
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
      return { ...r, [field]: value } as VendorRow;
    });
    // Local edit only — mark dirty; persists on "Save all".
    dirty.current.add(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addDraftRows = () => setDraftRows((p) => [...p, ...Array.from({ length: 5 }, blankRow)]);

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
    setDraftRows((p) => p.filter((x) => x._key !== r._key));
    setSavedRows((p) => p.filter((x) => x._key !== r._key));
  }, [confirm]);

  const flushAndSave = async () => {
    setSavingList(true);
    try {
      const keys = new Set<number>();
      // New draft rows complete enough to create.
      for (const r of draftRef.current) {
        if (!r.id && canCreate(r)) keys.add(r._key);
      }
      // Existing saved rows that were edited (in the Registered vendors tab).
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
      // Reset the register form to clean empty rows and reload the saved list.
      setDraftRows(Array.from({ length: 5 }, blankRow));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSavingList(false);
    }
  };

  // ── Vendor document upload / view / delete (needs a saved row id) ─────────
  const uploadDoc = useCallback(async (row: VendorRow, docType: string, file: File) => {
    if (!row.id) {
      toast.message("Fill Vendor Name, Head and Sub Head, then click Save all — the document uploads with the vendor.");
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

  const deleteDoc = useCallback(async (row: VendorRow, doc: VendorDoc) => {
    try {
      await api.delete(`/documents/${doc.id}`);
      patchRow(row._key, (r) => ({ ...r, documents: r.documents.filter((d) => d.id !== doc.id) }));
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
    // and uploaded automatically once the row saves and gets an id.
    if (!row.id) {
      const queued = queuedDocs.current.get(busyKey);
      if (queued) {
        return (
          <span className="inline-flex items-center gap-1.5 max-w-[150px]">
            <span className="truncate text-[12px] text-amber-700" title={`${queued.name} — uploads when the vendor saves`}>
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

  const columns = useMemo<SheetColumn<VendorRow>[]>(() => ([
    { key: "code", header: "Code", type: "text", width: 100, locked: () => true,
      cellClass: "font-mono text-[12px] text-muted-foreground" },
    { key: "particular_name", header: "Vendor Name", type: "text", width: 220,
      placeholder: "Vendor name…", cellClass: "font-semibold" },
    { key: "expense_group", header: "Group", type: "select", width: 220,
      placeholder: "Select group…", options: () => taxonomy.groups,
      renderEdit: (_row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""}
          options={taxonomy.groups} onChange={(next) => onChange(next)}
          placeholder="Select group…" />
      ) },
    { key: "head_of_expense", header: "Head of Expenses", type: "select", width: 200,
      placeholder: "Select head…", options: (r) => r.expense_group ? taxonomy.getHeadsForGroup(r.expense_group) : taxonomy.heads,
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""}
          options={row.expense_group ? taxonomy.getHeadsForGroup(row.expense_group) : taxonomy.heads} onChange={(next) => onChange(next)}
          onAdd={async (name, phase) => { await taxonomy.addHead(name, phase); }}
          placeholder="Select head…" addLabel="head of expense" requirePhaseOnAdd />
      ) },
    { key: "sub_head_of_expense", header: "Sub Head", type: "select", width: 200,
      placeholder: "Select sub-head…", options: (r) => taxonomy.getSubheads(r.head_of_expense),
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""}
          options={taxonomy.getSubheads(row.head_of_expense)} onChange={(next) => onChange(next)}
          onAdd={row.head_of_expense ? async (name) => { await taxonomy.addSubhead(row.head_of_expense, name); } : undefined}
          placeholder={row.head_of_expense ? "Select sub-head…" : "Pick head first"}
          addLabel="sub head" disabled={!row.head_of_expense} />
      ) },
    { key: "budgeted_amount", header: "Budget", type: "number", money: true, width: 140, placeholder: "0" },
    { key: "bank_account_name", header: "Beneficiary Account Name", type: "text", width: 210 },
    { key: "bank_account_number", header: "Beneficiary Account Number", type: "text", width: 220 },
    { key: "ifsc_code", header: "Beneficiary IFSC Code", type: "text", width: 180 },
    { key: "_cancelled_cheque", header: "Cancelled Cheque", type: "action", width: 160,
      render: (r) => renderDocCell(r, "cancelled_cheque") },
    { key: "pan_number", header: "PAN Number", type: "text", width: 150 },
    { key: "_pan_card", header: "PAN Card Upload", type: "action", width: 160,
      render: (r) => renderDocCell(r, "pan_card") },
    { key: "gst_number", header: "GST Number", type: "text", width: 180 },
    { key: "_gst_certificate", header: "GST Certificate Copy", type: "action", width: 180,
      render: (r) => renderDocCell(r, "gst_certificate") },
    { key: "aadhar_number", header: "Aadhar Number", type: "text", width: 160 },
    { key: "_aadhar_gst_copy", header: "Aadhar Copy", type: "action", width: 160,
      render: (r) => renderDocCell(r, "aadhar_gst_copy") },
    { key: "_agreement_copy", header: "Agreement Copy", type: "action", width: 160,
      render: (r) => renderDocCell(r, "agreement_copy") },
    { key: "_pan_aadhar_portal", header: "Check Link (Portal)", type: "action", width: 160,
      render: () => (
        <a
          href="https://eportal.incometax.gov.in/iec/foservices/#/pre-login/link-aadhaar-status"
          target="_blank"
          rel="noopener noreferrer"
          title="Open the Income-Tax portal to check the PAN–Aadhar link status, then set it in the next column"
          className="inline-flex items-center gap-1 text-[12px] text-primary hover:underline"
        >
          <ExternalLink size={12} /> Check status
        </a>
      ) },
    { key: "pan_aadhar_link_status", header: "PAN/Aadhar Link Status", type: "select", width: 190,
      placeholder: "Select…", options: () => LINK_OPTIONS },
    { key: "contact_number", header: "Contact Number", type: "text", width: 170 },
    { key: "email", header: "Email", type: "text", width: 220 },
    { key: "hsn_code", header: "HSN Code", type: "text", width: 140 },
    { key: "_actions", header: "", type: "action", width: 48,
      render: (r) => (
        <button onClick={() => onDeleteRow(r)} title="Delete vendor"
          className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-destructive">
          <Trash2 size={14} />
        </button>
      ) },
  ] as SheetColumn<VendorRow>[]).filter((c) => canEdit || c.key !== "_actions"), [taxonomy, renderDocCell, onDeleteRow, canEdit]);

  // Register tab omits the auto-assigned Code column — it only exists once a
  // vendor is saved, so it's shown on the Registered Vendors list only.
  const registerColumns = useMemo<SheetColumn<VendorRow>[]>(
    () => columns.filter((c) => c.key !== "code"),
    [columns],
  );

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

      <Tabs value={tab} onValueChange={(v) => { setTab(v); if (v === "list") load(); }} className="flex-1 min-h-0 flex flex-col">
        <div className="px-6 pt-3 border-b bg-card flex-shrink-0">
          <TabsList className="bg-transparent gap-1">
            {canEdit && (
              <TabsTrigger value="register" className="text-[13px]"><UserPlus size={14} className="mr-1.5" /> Register vendor</TabsTrigger>
            )}
            <TabsTrigger value="list" className="text-[13px]">
              Registered vendors
              <span className="ml-1.5 text-[11px] text-muted-foreground font-mono tabular-nums">{savedRows.length}</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ── Register new vendors (Excel fill) ───────────────────────────── */}
        <TabsContent value="register" className="flex-1 min-h-0 m-0 flex flex-col">
          <div className="px-6 py-2 border-b bg-card flex items-center gap-3 flex-shrink-0">
            <span className="text-[12px] text-muted-foreground">
              Fill a row to register a vendor — click <strong>Save all</strong> to register it (requires Vendor Name, Head and Sub Head). You can attach documents (cancelled cheque, PAN card, GST, Aadhar/GST copy, agreement) right away; they upload when you save.
            </span>
            <Button variant="outline" size="sm" className="ml-auto" onClick={addDraftRows}>
              <Plus size={14} /> Add rows
            </Button>
          </div>
          <div className="flex-1 min-h-0">
            <EditableSheet<VendorRow>
              columns={registerColumns}
              rows={draftRows}
              rowKey={(r) => r._key}
              onCellChange={onCellChange}
              readOnly={!canEdit}
              storageKey="vendor-registration-new-v5"
            />
          </div>
        </TabsContent>

        {/* ── Registered vendors (editable) ───────────────────────────────── */}
        <TabsContent value="list" className="flex-1 min-h-0 m-0">
          {loading ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground text-[13px]">Loading…</div>
          ) : savedRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-2 text-muted-foreground">
              <p className="text-sm">No vendors registered yet.</p>
              <Button variant="outline" size="sm" onClick={() => setTab("register")}>
                <UserPlus size={14} /> Register your first vendor
              </Button>
            </div>
          ) : (
            <EditableSheet<VendorRow>
              columns={columns}
              rows={savedRows}
              rowKey={(r) => r._key}
              onCellChange={onCellChange}
              readOnly={!canEdit}
              storageKey="vendor-registration-v6"
            />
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
