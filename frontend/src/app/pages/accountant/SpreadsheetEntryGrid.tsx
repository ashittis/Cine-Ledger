"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { api, getDocumentUrl } from "@/app/lib/api";
import { type BudgetLine, getGroupForHead } from "@/app/lib/expenseTaxonomy";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { PartyNameCombobox } from "@/app/components/shared/PartyNameCombobox";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { EditableSheet, type SheetColumn, type SheetHandle } from "@/app/components/shared/EditableSheet";
import { Button } from "@/app/components/ui/button";
import { Plus, Save, FileWarning, Paperclip, X, Columns3, Upload, FileText, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AddEntryDrawer } from "@/app/pages/accountant/AddEntryDrawer";
import type { EntryRow } from "@/app/components/shared/ExpenseSheetTable";
import { AddColumnDialog, extraColumnsToSheetCols, type ExtraColumnDef } from "@/app/components/shared/AddColumnDialog";
import { useAuth } from "@/app/context/AuthContext";
import { useConfirm } from "@/app/context/ConfirmDialog";
import { useProjectStream, type StreamEvent } from "@/app/hooks/useProjectStream";
import { PRChainPickerDialog } from "@/app/pages/shared/PRChainPickerDialog";
import type { Role } from "@/app/lib/constants";

// `inherited` marks a document that belongs to the linked VENDOR (budget line),
// shown read-only on the row before save. On save the backend copies it onto the
// entry, and a reload replaces it with the entry's own (deletable) copy.
interface RowDoc { id: string; file_name: string; doc_type: string; inherited?: boolean; }
interface Row {
  _key: number;
  // Local-only: set when a cell is edited, cleared after Save all persists it.
  _dirty: boolean;
  id?: string;
  // Per-row date. Defaults to the top date-picker's `selectedDate` at row
  // creation (see `blankRow(defaultDate)`); persisted as `entry.entry_date`.
  entry_date: string;
  expense_group: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  // The Movie Budget location sheet this spend lands in (set only when the
  // chosen head has location blocks). Null/"" for non-located heads.
  location: string;
  particular_name: string;
  budget_line_id: string;
  vendor_name: string;
  description: string;
  // Seeded from the linked budget line's budgeted_amount, but editable —
  // edits are pushed back to the budget line on Save.
  budget_allocated: number | null;
  total_bill_amount: number | null;
  advance_paid: number | null;
  // Freely typable manual "Balance Amt Payable" (no longer auto Bill − Advance).
  balance_amt_payable: number | null;
  amount_to_be_paid: number | null;
  // Manual "Pending" amount the accountant fills in (PR template column).
  pending_amount: number | null;
  cgst_rate: number;
  sgst_rate: number;
  igst_rate: number;
  tds_rate: number;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_number: string;
  gst_number: string;
  contact_number: string;
  email: string;
  hsn_code: string;
  remarks: string;
  payment_mode: string;
  has_bill_copy: boolean;
  has_aadhar_gst_copy: boolean;
  has_agreement_copy: boolean;
  documents: RowDoc[];
  extra: Record<string, unknown>;
}

let _seq = 1;
const blankRow = (defaultDate: string = ""): Row => ({
  _key: _seq++,
  _dirty: false,
  entry_date: defaultDate,
  expense_group: "", head_of_expense: "", sub_head_of_expense: "", location: "", particular_name: "", budget_line_id: "",
  vendor_name: "", description: "", budget_allocated: null, total_bill_amount: null, advance_paid: null,
  balance_amt_payable: null,
  amount_to_be_paid: null, pending_amount: null, cgst_rate: 0, sgst_rate: 0, igst_rate: 0, tds_rate: 0, bank_account_name: "",
  bank_account_number: "", ifsc_code: "", pan_number: "", gst_number: "",
  contact_number: "", email: "", hsn_code: "", remarks: "",
  payment_mode: "cash",
  has_bill_copy: false, has_aadhar_gst_copy: false, has_agreement_copy: false, documents: [],
  extra: {},
});

// A row is "blank" when none of the user-editable spreadsheet fields are set.
// Used both to skip empty rows on save and to decide which unsaved drafts to
// persist across navigation.
const isBlankRow = (r: Row) =>
  !r.head_of_expense && !r.sub_head_of_expense && !r.particular_name &&
  !r.description && !r.total_bill_amount && !r.amount_to_be_paid;

// Unsaved-draft persistence was intentionally removed: typed-but-unsaved rows
// live only in component state and are NOT mirrored to localStorage, so leaving
// the page and returning always shows a clean sheet (fetched entries + blanks).

// Resolve a presigned URL, then hand it to a tab opened synchronously in the
// click so the popup blocker doesn't eat the async navigation.
function openDocument(docId: string) {
  const w = window.open("", "_blank");
  getDocumentUrl(docId)
    .then((r) => {
      if (w) w.location.href = r.url;
      else window.location.href = r.url;
    })
    .catch(() => toast.error("Could not open document"));
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const round2 = (n: number) => Math.round(n * 100) / 100;
const inr = (v: number | null) =>
  v === null || v === undefined ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(v);

interface Props {
  projectId: string;
  selectedDate: string;
  onSaved: () => void;
  /** When set, the grid loads ONLY these entry IDs instead of the
   * date-range scan. Used by PRDetail's inline editor to scope the grid
   * to a single PR's line items. */
  entryIds?: string[];
  /** When true, Save All PATCHes dirty rows and skips the auto-stamp
   * call (`/projects/{id}/payment-requisitions/stamp`). PR line items are
   * already attached to a PR — they don't need to be re-bundled. */
  skipStamp?: boolean;
  /** When true, hide the trailing empty "add row" affordance. PR-edit mode
   * keeps the line-item set fixed; attachment of new entries happens via
   * the existing spreadsheet flow. */
  hideAddRow?: boolean;
}

export function SpreadsheetEntryGrid({
  projectId, selectedDate, onSaved,
  entryIds, skipStamp = false, hideAddRow = false,
}: Props) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const taxonomy = useProjectTaxonomy(projectId);
  const canEditCols = user?.role === "accountant" || user?.role === "accounts_team" || user?.role === "admin";
  const [rows, setRows] = useState<Row[]>(() => Array.from({ length: 8 }, () => blankRow(selectedDate)));
  // Bumped after a PR is raised to force the load effect to re-fetch (so the
  // just-stamped entries drop out and the next PR starts empty).
  const [reloadTick, setReloadTick] = useState(0);
  // Rows ticked via the row-select checkbox column, keyed by stable _key.
  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<number>>(new Set());
  const [lines, setLines] = useState<BudgetLine[]>([]);
  const [extraCols, setExtraCols] = useState<ExtraColumnDef[]>([]);
  // head_of_expense → location-sheet names (from Movie Budget location blocks).
  // Drives the per-row Location picker so a spend lands in the right sheet.
  const [headLocations, setHeadLocations] = useState<Record<string, string[]>>({});
  const [colDialogOpen, setColDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // Bill-copy nudge: entries created via Save all carry has_bill_copy=false.
  // Track them until the user attaches docs (or dismisses).
  const sheetRef = useRef<SheetHandle>(null);
  const [pending, setPending] = useState<{ id: string; vendor: string; amount: number }[]>([]);
  const [pendingDismissed, setPendingDismissed] = useState(false);
  const [docDrawerEntry, setDocDrawerEntry] = useState<EntryRow | null>(null);
  // v4 follow-up: chain-picker pre-flight before /stamp. After persisting
  // dirty rows, saveAll opens the picker so the preparer can choose the
  // approval chain (Accountant: Audit toggle; AT: free choice).
  const [chainPickerOpen, setChainPickerOpen] = useState(false);
  const [pendingStampIds, setPendingStampIds] = useState<string[]>([]);

  useEffect(() => {
    if (!projectId) return;
    api.get<BudgetLine[]>(`/projects/${projectId}/budget-lines`)
      .then(setLines)
      .catch(() => setLines([]));
    api.get<{ extra_columns?: ExtraColumnDef[] }>(`/projects/${projectId}`)
      .then((p) => setExtraCols(p.extra_columns ?? []))
      .catch(() => setExtraCols([]));
    // head → location names that have a Movie Budget sheet (location blocks +
    // location tabs), computed server-side.
    api.get<{ head_locations?: Record<string, string[]> }>(`/projects/${projectId}/movie-budget`)
      .then((wb) => setHeadLocations(wb.head_locations ?? {}))
      .catch(() => setHeadLocations({}));
  }, [projectId]);

  // Load existing entries the cashier can see and edit in-place. Two scoping
  // modes:
  //   - `entryIds` (PR-detail inline editor): fetch only those entries
  //   - default (spreadsheet page): date-range scan for `selectedDate`
  // Replaces local drafts on (re)load — unsaved blanks for prior scopes
  // are dropped.
  const entryIdsKey = entryIds?.join(",") ?? "";
  useEffect(() => {
    if (!projectId) return;
    const useIdsScope = !!entryIds && entryIds.length > 0;
    if (!useIdsScope && !selectedDate) return;

    let url: string;
    if (useIdsScope) {
      const qs = new URLSearchParams();
      entryIds!.forEach((id) => qs.append("ids", id));
      qs.append("limit", "200");
      url = `/projects/${projectId}/entries?${qs.toString()}`;
    } else {
      // Date-range (New-PR) mode: only entries not yet bundled into a PR, so a
      // freshly-raised PR's entries drop out and the next PR starts empty.
      url = `/projects/${projectId}/entries?date_from=${selectedDate}&date_to=${selectedDate}&unstamped=true&limit=200`;
    }

    api
      .get<{ entries: any[] }>(url)
      .then((r) => {
        const existing: Row[] = (r.entries || []).map((remote: any) => ({
          _key: _seq++,
          _dirty: false,
          id: String(remote.id),
          entry_date: remote.entry_date ?? selectedDate,
          expense_group: getGroupForHead(remote.head_of_expense ?? ""),
          head_of_expense: remote.head_of_expense ?? "",
          sub_head_of_expense: remote.sub_head_of_expense ?? "",
          location: remote.location ?? "",
          particular_name: remote.particular_name ?? "",
          budget_line_id: remote.budget_line_id ?? "",
          vendor_name: remote.vendor_name ?? "",
          description: remote.description ?? "",
          budget_allocated: Number(remote.budget_allocated ?? 0),
          total_bill_amount: Number(remote.total_bill_amount ?? 0),
          advance_paid: Number(remote.advance_paid ?? 0),
          balance_amt_payable: Number(remote.balance_amt_payable ?? 0),
          amount_to_be_paid: Number(remote.amount_to_be_paid ?? 0),
          pending_amount: Number(remote.pending_amount ?? 0),
          cgst_rate: Number(remote.cgst_rate ?? 0),
          sgst_rate: Number(remote.sgst_rate ?? 0),
          igst_rate: Number(remote.igst_rate ?? 0),
          tds_rate: Number(remote.tds_rate ?? 0),
          bank_account_name: remote.bank_account_name ?? "",
          bank_account_number: remote.bank_account_number ?? "",
          ifsc_code: remote.ifsc_code ?? "",
          pan_number: remote.pan_number ?? "",
          gst_number: remote.gst_number ?? "",
          contact_number: remote.contact_number ?? "",
          email: remote.email ?? "",
          hsn_code: remote.hsn_code ?? "",
          remarks: remote.remarks ?? "",
          payment_mode: remote.payment_mode ?? "cash",
          has_bill_copy: !!remote.has_bill_copy,
          has_aadhar_gst_copy: !!remote.has_aadhar_gst_copy,
          has_agreement_copy: !!remote.has_agreement_copy,
          documents: Array.isArray(remote.documents) ? remote.documents : [],
          extra: (remote.extra && typeof remote.extra === "object") ? remote.extra : {},
        }));
        // Always start clean — no draft restoration. Fetched entries + blanks.
        const blanks = hideAddRow
          ? []
          : Array.from({ length: 8 }, () => blankRow(selectedDate));
        setRows([...existing, ...blanks]);
        dirtyFields.current.clear();
        queuedUploads.current.clear();
        setQueuedTick((t) => t + 1);
      })
      .catch(() => {
        const blanks = hideAddRow
          ? []
          : Array.from({ length: 8 }, () => blankRow(selectedDate));
        setRows(hideAddRow ? [] : blanks);
      });
  }, [projectId, selectedDate, entryIdsKey, hideAddRow, reloadTick]);

  const myExtras = useMemo(() => extraCols.filter((c) => c.target === "entries"), [extraCols]);

  // Party Name cell handler. `picked` = the user chose an existing budget line
  // from the combobox; otherwise we try to match the typed text against any
  // budget line. A match auto-loads Head/Sub (+ vendor/PAN/etc); no match keeps
  // the free text and clears the link (the line is created on Save).
  const applyParticular = useCallback((rowKey: number, name: string, picked?: BudgetLine) => {
    const trimmed = name.trim();
    setRows((prev) => prev.map((r) => {
      if (r._key !== rowKey) return r;
      const line = picked
        ?? lines.find((l) => l.particular_name.toLowerCase() === trimmed.toLowerCase());
      if (line) {
        if (r.id) {
          const set = dirtyFields.current.get(r.id) ?? new Set<string>();
          ["particular_name", "head_of_expense", "sub_head_of_expense", "budget_line_id"].forEach((f) => set.add(f));
          dirtyFields.current.set(r.id, set);
        }
        // Surface the vendor's registered copies on the row (read-only,
        // `inherited`). The backend duplicates them onto the entry on save.
        const vendorDocs = (line.documents ?? []).filter(
          (d) => d.doc_type === "aadhar_gst_copy" || d.doc_type === "agreement_copy" || d.doc_type === "cancelled_cheque",
        );
        const ownDocs = r.documents.filter((d) => !d.inherited);
        const mergedDocs: RowDoc[] = [
          ...ownDocs,
          ...vendorDocs
            .filter((vd) => !ownDocs.some((od) => od.doc_type === vd.doc_type))
            .map((vd) => ({ id: vd.id, file_name: vd.file_name, doc_type: vd.doc_type, inherited: true })),
        ];
        return {
          ...r, _dirty: true,
          particular_name: line.particular_name,
          expense_group: getGroupForHead(line.head_of_expense),
          head_of_expense: line.head_of_expense,
          sub_head_of_expense: line.sub_head_of_expense,
          budget_line_id: line.id,
          budget_allocated: Number((line as any).budgeted_amount ?? 0),
          // Auto: cumulative BASE amount already paid to this vendor (Σ
          // amount_to_be_paid from PRs that reached PAID, excluding GST/TDS).
          // 0 until the first PR is paid; read-only in the sheet.
          advance_paid: Number(line.paid_base_amount ?? 0),
          vendor_name: r.vendor_name || line.vendor_name || "",
          pan_number: r.pan_number || line.pan_number || "",
          gst_number: r.gst_number || line.gst_number || "",
          contact_number: r.contact_number || line.contact_number || "",
          email: r.email || line.email || "",
          hsn_code: r.hsn_code || line.hsn_code || "",
          bank_account_name: r.bank_account_name || line.bank_account_name || "",
          bank_account_number: r.bank_account_number || line.bank_account_number || "",
          ifsc_code: r.ifsc_code || line.ifsc_code || "",
          // Inventory vendors carry tax rates + a unit price → prefill the PR's
          // tax rates and Total Bill (vendor-registration lines have these at 0).
          cgst_rate: r.cgst_rate || num((line as any).cgst_rate),
          sgst_rate: r.sgst_rate || num((line as any).sgst_rate),
          igst_rate: r.igst_rate || num((line as any).igst_rate),
          total_bill_amount: r.total_bill_amount
            ?? (num((line as any).no_of_units) * num((line as any).rate) || null),
          documents: mergedDocs,
          has_aadhar_gst_copy: r.has_aadhar_gst_copy || vendorDocs.some((d) => d.doc_type === "aadhar_gst_copy"),
          has_agreement_copy: r.has_agreement_copy || vendorDocs.some((d) => d.doc_type === "agreement_copy"),
        };
      }
      if (r.id) {
        const set = dirtyFields.current.get(r.id) ?? new Set<string>();
        ["particular_name", "budget_line_id"].forEach((f) => set.add(f));
        dirtyFields.current.set(r.id, set);
      }
      return { ...r, _dirty: true, particular_name: name, budget_line_id: "", budget_allocated: null, advance_paid: null };
    }));
  }, [lines]);

  const extraSheetCols = useMemo<SheetColumn<Row>[]>(
    () => extraColumnsToSheetCols<Row>(myExtras),
    [myExtras],
  );

  // ── Inline document upload (Bill Copy / Aadhar-GST Copy) ───────────────
  // Per-row, per-doc-type "uploading" indicator. Keyed by `${rowKey}:${docType}`.
  const [uploadingDocs, setUploadingDocs] = useState<Set<string>>(new Set());
  // Files chosen on draft rows (no id yet) — held in memory until Save all
  // creates the entry, then flushed.
  const queuedUploads = useRef<Map<string, File>>(new Map()); // key = `${rowKey}:${docType}`
  const [queuedTick, setQueuedTick] = useState(0); // re-render when queue changes

  const uploadDoc = useCallback(async (
    entryId: string,
    docType: "bill_copy" | "aadhar_gst_copy" | "agreement_copy",
    file: File,
    busyKey: string,
  ) => {
    setUploadingDocs((s) => { const n = new Set(s); n.add(busyKey); return n; });
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("doc_type", docType);
      const created = await api.upload<{ id: string; file_name: string; doc_type: string }>(
        `/entries/${entryId}/documents`, fd,
      );
      // The backend's entry-update SSE event is self-echoed (same client id)
      // and therefore dropped by our own stream listener — so we MUST apply
      // the result locally: append the new document to row.documents AND
      // flip the flag. Without the document append the cell would render
      // off the flag alone and get stuck on "Syncing…".
      setRows((prev) => prev.map((r) => {
        if (r.id !== entryId) return r;
        const withoutOld = r.documents.filter((d) => d.doc_type !== docType);
        return {
          ...r,
          documents: [
            ...withoutOld,
            { id: created.id, file_name: created.file_name, doc_type: created.doc_type },
          ],
          has_bill_copy: docType === "bill_copy" ? true : r.has_bill_copy,
          has_aadhar_gst_copy: docType === "aadhar_gst_copy" ? true : r.has_aadhar_gst_copy,
          has_agreement_copy: docType === "agreement_copy" ? true : r.has_agreement_copy,
        };
      }));
      // Attaching the Bill Copy clears this entry from the "bill copies
      // pending" nudge — works whether the upload was inline or queued
      // (flushQueuedUploads routes through uploadDoc too).
      if (docType === "bill_copy") {
        setPending((p) => p.filter((x) => x.id !== entryId));
      }
    } catch (err: any) {
      toast.error(err?.message || "Upload failed");
    } finally {
      setUploadingDocs((s) => { const n = new Set(s); n.delete(busyKey); return n; });
    }
  }, []);

  // Flush any queued draft-row uploads once the row exists on the server.
  const flushQueuedUploads = useCallback(async (rowKey: number, entryId: string) => {
    for (const docType of ["bill_copy", "aadhar_gst_copy", "agreement_copy"] as const) {
      const qkey = `${rowKey}:${docType}`;
      const file = queuedUploads.current.get(qkey);
      if (!file) continue;
      queuedUploads.current.delete(qkey);
      setQueuedTick((t) => t + 1);
      await uploadDoc(entryId, docType, file, qkey);
    }
  }, [uploadDoc]);

  const deleteDoc = useCallback(async (docId: string, entryId: string, fileName?: string) => {
    const ok = await confirm({
      title: "Remove this document?",
      description: fileName
        ? <span><strong>{fileName}</strong> will be permanently deleted. This cannot be undone.</span>
        : "The document will be permanently deleted. This cannot be undone.",
      confirmLabel: "Remove",
    });
    if (!ok) return;
    try {
      await api.delete(`/documents/${docId}`);
      // Optimistic: drop the doc from the row + flip the flag if it was the last.
      setRows((prev) => prev.map((r) => {
        if (r.id !== entryId) return r;
        const next = r.documents.filter((d) => d.id !== docId);
        const removed = r.documents.find((d) => d.id === docId);
        return {
          ...r,
          documents: next,
          has_bill_copy: removed?.doc_type === "bill_copy"
            ? next.some((d) => d.doc_type === "bill_copy")
            : r.has_bill_copy,
          has_aadhar_gst_copy: removed?.doc_type === "aadhar_gst_copy"
            ? next.some((d) => d.doc_type === "aadhar_gst_copy")
            : r.has_aadhar_gst_copy,
          has_agreement_copy: removed?.doc_type === "agreement_copy"
            ? next.some((d) => d.doc_type === "agreement_copy")
            : r.has_agreement_copy,
        };
      }));
    } catch (err: any) {
      toast.error(err?.message || "Could not delete document");
    }
  }, [confirm]);

  // Always renders an interactive control. Four states:
  //  1. Uploaded   → filename pill (click = download, × = delete)
  //  2. Uploading  → spinner + "Uploading…"
  //  3. Queued     → filename pill + "Pending save" tooltip (draft row, file
  //                  buffered locally; uploads when Save all creates the row)
  //  4. Empty      → "Upload" button. Click on a saved row uploads now; on a
  //                  draft row queues the file until the next Save all.
  const renderDocCell = useCallback((
    row: Row,
    docType: "bill_copy" | "aadhar_gst_copy" | "agreement_copy",
  ) => {
    const busyKey = `${row._key}:${docType}`;
    const busy = uploadingDocs.has(busyKey);
    const doc = row.documents.find((d) => d.doc_type === docType);
    const queued = queuedUploads.current.get(busyKey);

    if (doc) {
      return (
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); openDocument(doc.id); }}
            title={doc.inherited ? `${doc.file_name} (from vendor)` : doc.file_name}
            className="flex items-center gap-1 min-w-0 text-primary hover:underline">
            <FileText size={12} className="flex-shrink-0" />
            <span className="truncate max-w-[110px]">{doc.file_name}</span>
          </button>
          {doc.inherited ? (
            // Vendor-inherited copy — read-only until the entry is saved (the
            // backend then attaches the entry's own copy).
            <span className="text-[9px] uppercase tracking-wide text-muted-foreground/70">vendor</span>
          ) : (
            <button
              onClick={(e) => { e.stopPropagation(); void deleteDoc(doc.id, row.id!, doc.file_name); }}
              className="p-0.5 text-gray-400 hover:text-red-600"
              title="Remove">
              <X size={12} />
            </button>
          )}
        </div>
      );
    }
    if (busy) {
      return (
        <span className="flex items-center gap-1 text-xs text-gray-400">
          <Loader2 size={12} className="animate-spin" /> Uploading…
        </span>
      );
    }
    if (queued) {
      return (
        <div className="flex items-center gap-1.5 text-xs"
          title="Will upload once the row's required fields are saved">
          <FileText size={12} className="text-amber-500 flex-shrink-0" />
          <span className="truncate max-w-[100px] text-amber-700">{queued.name}</span>
          <button
            onClick={(e) => {
              e.stopPropagation();
              queuedUploads.current.delete(busyKey);
              setQueuedTick((t) => t + 1);
            }}
            className="p-0.5 text-gray-400 hover:text-red-600"
            title="Cancel queued upload">
            <X size={12} />
          </button>
        </div>
      );
    }
    // `flag` (has_bill_copy / has_aadhar_gst_copy) is a denormalized hint only.
    // The cell renders off row.documents — the source of truth. If the flag is
    // somehow true with no document loaded, fall through to the Upload button
    // (recoverable) rather than a permanent "Syncing…" spinner.
    return (
      <label className="inline-flex items-center gap-1 text-xs cursor-pointer text-primary hover:underline">
        <Upload size={12} /> Upload
        <input
          type="file"
          accept="image/*,.pdf,.doc,.docx"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (row.id) {
              void uploadDoc(row.id, docType, f, busyKey);
            } else {
              queuedUploads.current.set(busyKey, f);
              setQueuedTick((t) => t + 1);
              toast.message("File queued — uploads when you click Save all", {
                description: "Fill Head, Sub-Head, Particular, Vendor, Description, Total Bill, then Save all.",
              });
            }
          }}
        />
      </label>
    );
  }, [uploadingDocs, queuedTick, uploadDoc, deleteDoc]);

  const columns = useMemo<SheetColumn<Row>[]>(() => [
    // Row-select checkbox — used by the "Delete selected" toolbar action.
    { key: "_select", header: "", type: "action", width: 36,
      render: (r) => (
        <input
          type="checkbox"
          aria-label="Select row"
          checked={selectedRowKeys.has(r._key)}
          onChange={() => toggleRowSelected(r._key)}
          onClick={(e) => e.stopPropagation()}
          className="cursor-pointer align-middle"
        />
      ) },
    // SR. no — read-only sequential row number (matches the Excel template's
    // first column). The grid's left gutter still shows the spreadsheet row.
    { key: "sr_no", header: "SR. no", type: "action", width: 56,
      render: (_r, i) => (
        <span className="block text-center text-[12px] tabular-nums text-muted-foreground">{(i ?? 0) + 1}</span>
      ) },
    { key: "particular_name", header: "Vendor Name", type: "select", width: 180,
      placeholder: "Type vendor name…",
      renderEdit: (row, value) => (
        <PartyNameCombobox
          bare
          value={typeof value === "string" ? value : ""}
          lines={lines}
          onPick={(l) => applyParticular(row._key, l.particular_name, l)}
          onType={(name) => applyParticular(row._key, name)}
          placeholder="Type vendor name…"
        />
      ),
    },
    { key: "expense_group", header: "Group", type: "select", width: 220,
      placeholder: "Select group…", options: () => taxonomy.groups,
      renderEdit: (_row, value, onChange) => (
        <TaxonomyDropdown
          bare
          value={typeof value === "string" ? value : ""}
          options={taxonomy.groups}
          onChange={(next) => onChange(next)}
          placeholder="Select group…"
        />
      ),
    },
    { key: "head_of_expense", header: "Head of Expenses", type: "select", width: 190,
      placeholder: "Select…", options: (r) => r.expense_group ? taxonomy.getHeadsForGroup(r.expense_group) : taxonomy.heads,
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown
          bare
          value={typeof value === "string" ? value : ""}
          options={row.expense_group ? taxonomy.getHeadsForGroup(row.expense_group) : taxonomy.heads}
          onChange={(next) => onChange(next)}
          onAdd={async (name, phase) => { await taxonomy.addHead(name, phase); }}
          requirePhaseOnAdd
          placeholder="Select…"
          addLabel="head of expense"
        />
      ),
    },
    { key: "sub_head_of_expense", header: "Sub Head", type: "select", width: 200,
      placeholder: "Select…", options: (r) => taxonomy.getSubheads(r.head_of_expense),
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
          placeholder={row.head_of_expense ? "Select…" : "Pick a head first"}
          addLabel="sub head"
          disabled={!row.head_of_expense}
        />
      ),
    },
    // Location — only relevant when the chosen head has location sheets in the
    // Movie Budget (Art / Action / Songs / any tab with location blocks). The
    // spend then lands in that location's sheet; consolidated rollups still sum
    // across locations.
    { key: "location", header: "Location", type: "select", width: 150,
      placeholder: "—",
      options: (r) => headLocations[r.head_of_expense] ?? [],
      renderEdit: (row, value, onChange) => {
        const opts = headLocations[row.head_of_expense] ?? [];
        return (
          <TaxonomyDropdown
            bare
            value={typeof value === "string" ? value : ""}
            options={opts}
            onChange={(next) => onChange(next)}
            placeholder={opts.length ? "Select location…" : "No location sheets"}
            disabled={opts.length === 0}
          />
        );
      },
    },
    // Vendor column removed from the per-PR spreadsheet. On save, `vendor_name`
    // defaults to the Party/Particular name; the user edits the real vendor later
    // via the entry-detail drawer if a different one is wanted. The DB column
    // stays NOT NULL so the placeholder keeps the backend constraint satisfied.
    { key: "description", header: "Description", type: "text", width: 440, placeholder: "Type…" },
    // Budget — editable. Seeded from the linked budget line's amount when a
    // Party Name is picked (applyParticular), but overwritable; on Save the
    // typed value is pushed back to the budget line's budgeted_amount.
    { key: "budget_allocated", header: "Budget", type: "number", money: true, width: 120, placeholder: "0" },
    { key: "total_bill_amount", header: "Total Bill Received", type: "number", money: true, width: 150, placeholder: "0" },
    // Auto + read-only: the vendor's cumulative paid-to-date, seeded from the
    // budget line's paid_amount when a Party Name is picked (applyParticular).
    { key: "advance_paid", header: "Advanced /Paid Till Date", type: "number", money: true, width: 160, placeholder: "0", locked: () => true },
    // Balance Amt Payable — auto = Total Bill − Advance (read-only, ₹ Indian-grouped).
    { key: "balance_amt_payable", header: "Balance Amt Payable", type: "computed", width: 150, format: inr,
      compute: (r) => round2(num(r.total_bill_amount) - num(r.advance_paid)) },
    { key: "amount_to_be_paid", header: "Amount to be paid now", type: "number", money: true, width: 160, placeholder: "0" },
    // Pending — auto = Balance − Amount to be paid now (read-only, ₹ Indian-grouped).
    { key: "pending_amount", header: "Pending Amount", type: "computed", width: 140, format: inr,
      compute: (r) => round2((num(r.total_bill_amount) - num(r.advance_paid)) - num(r.amount_to_be_paid)) },
    { key: "cgst_rate", header: "CGST %", type: "select", width: 90, numeric: true,
      placeholder: "0", options: () => [0, 2.5, 6, 9, 14] },
    { key: "cgst_amt", header: "CGST ₹", type: "computed", width: 110, format: inr,
      compute: (r) => round2(num(r.amount_to_be_paid) * num(r.cgst_rate) / 100) },
    { key: "sgst_rate", header: "SGST %", type: "select", width: 90, numeric: true,
      placeholder: "0", options: () => [0, 2.5, 6, 9, 14] },
    { key: "sgst_amt", header: "SGST ₹", type: "computed", width: 110, format: inr,
      compute: (r) => round2(num(r.amount_to_be_paid) * num(r.sgst_rate) / 100) },
    { key: "igst_rate", header: "IGST %", type: "select", width: 90, numeric: true,
      placeholder: "0", options: () => [0, 5, 12, 18, 28] },
    { key: "igst_amt", header: "IGST ₹", type: "computed", width: 110, format: inr,
      compute: (r) => round2(num(r.amount_to_be_paid) * num(r.igst_rate) / 100) },
    { key: "tds_rate", header: "TDS %", type: "select", width: 90, numeric: true,
      placeholder: "0",
      // A vendor whose PAN/Aadhar is "Not Linked" gets the extra 20% TDS slab.
      options: (r) => {
        const line = lines.find((l) => l.id === r.budget_line_id);
        const notLinked = (line?.pan_aadhar_link_status ?? "").toLowerCase() === "not linked";
        return notLinked ? [0, 1, 2, 5, 10, 20] : [0, 1, 2, 5, 10];
      } },
    { key: "tds_amt", header: "TDS Amt", type: "computed", width: 120, format: inr,
      compute: (r) => round2(num(r.amount_to_be_paid) * num(r.tds_rate) / 100) },
    { key: "net_payable", header: "Net Payable", type: "computed", width: 130, format: inr,
      cellClass: "bg-[#eef2ff] font-semibold",
      compute: (r) => {
        const a = num(r.amount_to_be_paid);
        const gst = (num(r.cgst_rate) + num(r.sgst_rate) + num(r.igst_rate));
        return round2(a + (a * gst / 100) - (a * num(r.tds_rate) / 100));
      } },
    { key: "bank_account_name", header: "Beneficiary account name", type: "text", width: 180, placeholder: "Type…" },
    { key: "bank_account_number", header: "Beneficiary Account number", type: "text", width: 180, placeholder: "0000000000" },
    { key: "ifsc_code", header: "IFSC code", type: "text", width: 130, placeholder: "HDFC0000123" },
    // PAN / GST / Aadhar-GST copy / Agreement copy are omitted here — they live
    // on the registered vendor (still inherited onto the entry on save for
    // storage/search/PDF, just not shown in this sheet). Bill Copy stays: it's
    // the entry's own bill.
    { key: "bill_copy", header: "Bill Copy", type: "action", width: 170,
      render: (r) => renderDocCell(r, "bill_copy") },
    // Remarks — free text (production-house template column).
    { key: "remarks", header: "Remarks", type: "text", width: 200, placeholder: "Type…" },
    ...extraSheetCols,
  ], [lines, extraSheetCols, renderDocCell, taxonomy, applyParticular, selectedRowKeys, headLocations]);

  // ── Realtime-merge plumbing ────────────────────────────────────────────
  // Tracks which fields the local user has edited per saved entry id, so an
  // incoming realtime update from another viewer doesn't clobber an unsaved
  // local edit. Cleared for an entry once its row is persisted via Save all.
  const dirtyFields = useRef<Map<string, Set<string>>>(new Map());

  // Register-only: a row is saveable only when it references a registered
  // vendor (budget_line_id set by picking from the Vendor dropdown).
  const canCreate = (r: Row) =>
    !!r.budget_line_id &&
    !!r.head_of_expense && !!r.sub_head_of_expense && !!r.particular_name.trim() &&
    !!r.description.trim() && num(r.total_bill_amount) > 0;

  const buildEntryPayload = (r: Row) => {
    const amount = num(r.amount_to_be_paid);
    const cgst = round2(amount * num(r.cgst_rate) / 100);
    const sgst = round2(amount * num(r.sgst_rate) / 100);
    const igst = round2(amount * num(r.igst_rate) / 100);
    return {
      // Per-row date wins over the global date-picker; falls back to the
      // picker if the row's cell is blank (defensive, shouldn't happen).
      entry_date: r.entry_date || selectedDate,
      // Vendor column was removed from the spreadsheet; default to the
      // Particular name when blank so the backend's non-empty constraint
      // is satisfied. The user can edit the real vendor in the form drawer.
      // Fall through to head_of_expense → em-dash to handle the impossible
      // case where Particular is also blank (those are caught by REQUIRED).
      vendor_name: r.vendor_name.trim() || r.particular_name || r.head_of_expense || "—",
      category: r.head_of_expense,
      head_of_expense: r.head_of_expense,
      sub_head_of_expense: r.sub_head_of_expense,
      location: r.location || null,
      particular_name: r.particular_name,
      budget_line_id: r.budget_line_id,
      description: r.description,
      // Budget is editable; the typed value is also pushed back to the linked
      // budget line's budgeted_amount on Save (see resolvePayload). This is the
      // entry's denormalized copy for display/export.
      budget_allocated: num(r.budget_allocated),
      total_bill_amount: num(r.total_bill_amount),
      advance_paid: num(r.advance_paid),
      // Balance and Pending are auto-derived (not typed) — persist the computed
      // values so the stored columns / exports stay correct.
      balance_amt_payable: round2(num(r.total_bill_amount) - num(r.advance_paid)),
      amount_to_be_paid: amount,
      pending_amount: round2((num(r.total_bill_amount) - num(r.advance_paid)) - amount),
      cgst_rate: num(r.cgst_rate),
      sgst_rate: num(r.sgst_rate),
      igst_rate: num(r.igst_rate),
      cgst_amount: cgst,
      sgst_amount: sgst,
      igst_amount: igst,
      tds_rate: num(r.tds_rate),
      gst_amount: round2(cgst + sgst + igst),
      tds_amount: round2(amount * num(r.tds_rate) / 100),
      bank_account_name: r.bank_account_name,
      bank_account_number: r.bank_account_number,
      ifsc_code: r.ifsc_code,
      pan_number: r.pan_number,
      gst_number: r.gst_number,
      contact_number: r.contact_number,
      email: r.email,
      hsn_code: r.hsn_code,
      remarks: r.remarks || "",
      has_bill_copy: r.documents.some((d) => d.doc_type === "bill_copy"),
      has_aadhar_gst_copy: r.documents.some((d) => d.doc_type === "aadhar_gst_copy"),
      has_agreement_copy: r.documents.some((d) => d.doc_type === "agreement_copy"),
      payment_mode: r.payment_mode || "cash",
      extra: r.extra || {},
    };
  };

  const onCellChange = (key: string | number, field: string, value: unknown) => {
    setRows((prev) => prev.map((r) => {
      if (r._key !== key) return r;
      if (field.startsWith("extra:")) {
        const k = field.slice(6);
        return { ...r, _dirty: true, extra: { ...(r.extra || {}), [k]: value } };
      }
      const d: Row = { ...r, _dirty: true, [field]: value } as Row;
      // Party Name (particular_name) is handled by applyParticular via the
      // PartyNameCombobox. Changing Head/Sub only invalidates the budget-line
      // LINK (a line is head+sub+particular) — it must NOT erase a Party Name
      // the user typed first. The dropped budget_line_id is re-resolved (or a
      // new line created) for the new head+sub+party on Save (see resolvePayload).
      if (field === "expense_group") {
        d.head_of_expense = ""; d.sub_head_of_expense = ""; d.budget_line_id = ""; d.location = "";
      } else if (field === "head_of_expense") {
        d.sub_head_of_expense = ""; d.budget_line_id = ""; d.location = "";
        d.expense_group = getGroupForHead(String(value ?? ""));
      } else if (field === "sub_head_of_expense") {
        d.budget_line_id = "";
      }
      return d;
    }));
    // Mark the edited field dirty on already-saved rows so a realtime update
    // from another viewer can't overwrite this unsaved local edit.
    const r = rows.find((x) => x._key === key);
    if (r?.id) {
      const set = dirtyFields.current.get(r.id) ?? new Set<string>();
      set.add(field);
      dirtyFields.current.set(r.id, set);
    }
  };

  // Subscribe to entry events for this project. Remote create / update from
  // other users appear in the grid immediately; remote delete drops the row.
  useProjectStream(projectId, "entries", (ev: StreamEvent) => {
    if (ev.type === "deleted" && ev.id) {
      const remoteId = ev.id;
      setRows((prev) => prev.filter((r) => r.id !== remoteId));
      return;
    }
    if (!ev.row || !ev.row.id) return;
    const remote = ev.row as any;
    // Only entries for the date being viewed are interesting to this grid.
    if (remote.entry_date !== selectedDate) return;
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.id === remote.id);
      if (idx < 0) {
        // Remote insert from another user — append.
        const fresh: Row = {
          _key: _seq++, _dirty: false, id: String(remote.id),
          entry_date: remote.entry_date ?? selectedDate,
          expense_group: getGroupForHead(remote.head_of_expense ?? ""),
          head_of_expense: remote.head_of_expense ?? "",
          sub_head_of_expense: remote.sub_head_of_expense ?? "",
          location: remote.location ?? "",
          particular_name: remote.particular_name ?? "",
          budget_line_id: remote.budget_line_id ?? "",
          vendor_name: remote.vendor_name ?? "",
          description: remote.description ?? "",
          budget_allocated: Number(remote.budget_allocated ?? 0),
          total_bill_amount: Number(remote.total_bill_amount ?? 0),
          advance_paid: Number(remote.advance_paid ?? 0),
          balance_amt_payable: Number(remote.balance_amt_payable ?? 0),
          amount_to_be_paid: Number(remote.amount_to_be_paid ?? 0),
          pending_amount: Number(remote.pending_amount ?? 0),
          cgst_rate: Number(remote.cgst_rate ?? 0),
          sgst_rate: Number(remote.sgst_rate ?? 0),
          igst_rate: Number(remote.igst_rate ?? 0),
          tds_rate: Number(remote.tds_rate ?? 0),
          bank_account_name: remote.bank_account_name ?? "",
          bank_account_number: remote.bank_account_number ?? "",
          ifsc_code: remote.ifsc_code ?? "",
          pan_number: remote.pan_number ?? "",
          gst_number: remote.gst_number ?? "",
          contact_number: remote.contact_number ?? "",
          email: remote.email ?? "",
          hsn_code: remote.hsn_code ?? "",
          remarks: remote.remarks ?? "",
          payment_mode: remote.payment_mode ?? "cash",
          has_bill_copy: !!remote.has_bill_copy,
          has_aadhar_gst_copy: !!remote.has_aadhar_gst_copy,
          has_agreement_copy: !!remote.has_agreement_copy,
          documents: Array.isArray(remote.documents) ? remote.documents : [],
          extra: (remote.extra && typeof remote.extra === "object") ? remote.extra : {},
        };
        // Insert before the trailing blank rows.
        const lastFilled = (() => {
          for (let i = prev.length - 1; i >= 0; i--) if (prev[i].id || prev[i].head_of_expense) return i;
          return -1;
        })();
        const insertAt = lastFilled + 1;
        return [...prev.slice(0, insertAt), fresh, ...prev.slice(insertAt)];
      }
      // Remote update — merge around the local user's dirty cells.
      const dirty = dirtyFields.current.get(String(remote.id)) ?? new Set<string>();
      const merged: Row = {
        ...prev[idx],
        head_of_expense: remote.head_of_expense ?? prev[idx].head_of_expense,
        sub_head_of_expense: remote.sub_head_of_expense ?? prev[idx].sub_head_of_expense,
        particular_name: remote.particular_name ?? prev[idx].particular_name,
        budget_line_id: remote.budget_line_id ?? prev[idx].budget_line_id,
        vendor_name: remote.vendor_name ?? prev[idx].vendor_name,
        description: remote.description ?? prev[idx].description,
        budget_allocated: Number(remote.budget_allocated ?? prev[idx].budget_allocated),
        total_bill_amount: Number(remote.total_bill_amount ?? prev[idx].total_bill_amount),
        advance_paid: Number(remote.advance_paid ?? prev[idx].advance_paid),
        balance_amt_payable: Number(remote.balance_amt_payable ?? prev[idx].balance_amt_payable),
        amount_to_be_paid: Number(remote.amount_to_be_paid ?? prev[idx].amount_to_be_paid),
        pending_amount: Number(remote.pending_amount ?? prev[idx].pending_amount),
        cgst_rate: Number(remote.cgst_rate ?? prev[idx].cgst_rate),
        sgst_rate: Number(remote.sgst_rate ?? prev[idx].sgst_rate),
        igst_rate: Number(remote.igst_rate ?? prev[idx].igst_rate),
        tds_rate: Number(remote.tds_rate ?? prev[idx].tds_rate),
        bank_account_name: remote.bank_account_name ?? prev[idx].bank_account_name,
        bank_account_number: remote.bank_account_number ?? prev[idx].bank_account_number,
        ifsc_code: remote.ifsc_code ?? prev[idx].ifsc_code,
        pan_number: remote.pan_number ?? prev[idx].pan_number,
        gst_number: remote.gst_number ?? prev[idx].gst_number,
        contact_number: remote.contact_number ?? prev[idx].contact_number,
        email: remote.email ?? prev[idx].email,
        hsn_code: remote.hsn_code ?? prev[idx].hsn_code,
        remarks: remote.remarks ?? prev[idx].remarks,
        payment_mode: remote.payment_mode ?? prev[idx].payment_mode,
        has_bill_copy: typeof remote.has_bill_copy === "boolean" ? remote.has_bill_copy : prev[idx].has_bill_copy,
        has_aadhar_gst_copy: typeof remote.has_aadhar_gst_copy === "boolean" ? remote.has_aadhar_gst_copy : prev[idx].has_aadhar_gst_copy,
        has_agreement_copy: typeof remote.has_agreement_copy === "boolean" ? remote.has_agreement_copy : prev[idx].has_agreement_copy,
        documents: Array.isArray(remote.documents) ? remote.documents : prev[idx].documents,
        extra: (remote.extra && typeof remote.extra === "object") ? remote.extra : prev[idx].extra,
      };
      dirty.forEach((f) => { (merged as any)[f] = (prev[idx] as any)[f]; });
      const next = [...prev]; next[idx] = merged; return next;
    });
  });

  const addRows = () => setRows((r) => [...r, ...Array.from({ length: 5 }, blankRow)]);

  const toggleRowSelected = (key: number) => {
    setSelectedRowKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Delete the ticked rows. Draft (unsaved) rows are removed from state
  // instantly; saved rows are soft-deleted on the server (best-effort — the
  // backend only allows deleting one's own PENDING entries, so already-submitted
  // rows are reported and kept via a reload).
  const deleteSelected = async () => {
    const targets = rows.filter((r) => selectedRowKeys.has(r._key));
    if (targets.length === 0) return;
    const savedTargets = targets.filter((r) => r.id);
    const draftCount = targets.length - savedTargets.length;

    const ok = await confirm({
      title: `Delete ${targets.length} row${targets.length === 1 ? "" : "s"}?`,
      description:
        savedTargets.length > 0
          ? `${draftCount} unsaved draft${draftCount === 1 ? "" : "s"} and ${savedTargets.length} saved entr${savedTargets.length === 1 ? "y" : "ies"} will be removed. Saved entries are permanently deleted.`
          : "The selected draft rows will be removed.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;

    // Remove all selected from view immediately.
    setRows((prev) => prev.filter((r) => !selectedRowKeys.has(r._key)));
    setSelectedRowKeys(new Set());

    // Soft-delete saved entries on the server.
    let failures = 0;
    for (const r of savedTargets) {
      try {
        await api.delete(`/entries/${r.id}`);
      } catch {
        failures += 1;
      }
    }
    if (failures > 0) {
      toast.error(`${failures} saved entr${failures === 1 ? "y" : "ies"} could not be deleted (already submitted or raised).`);
      setReloadTick((t) => t + 1); // resync so undeletable rows reappear
    } else if (targets.length > 0) {
      toast.success(`Deleted ${targets.length} row${targets.length === 1 ? "" : "s"}`);
    }
  };

  // Nothing persists until this runs — no autosave. Save all validates every
  // non-blank draft row, then creates new rows / patches edited saved rows,
  // and finally bundles them into the next Payment Requisition.
  const saveAll = async () => {
    // Blank-row predicate (module-level isBlankRow): only checks fields the
    // user can actually edit; `vendor_name` is excluded (auto-defaulted at save).
    const isBlank = isBlankRow;

    // Every entry here MUST correspond to a visible column on the spreadsheet
    // — otherwise the user can't satisfy the validation. Vendor was removed
    // from the columns (see comment by `description` column); it's not listed
    // here and is auto-populated from `particular_name` in the save payload.
    const REQUIRED: { field: keyof Row; label: string; missing: (r: Row) => boolean }[] = [
      // Register-only: the Vendor must be picked from the registry (sets budget_line_id).
      { field: "particular_name",     label: "registered Vendor", missing: (r) => !r.budget_line_id },
      { field: "head_of_expense",     label: "Head of Expense", missing: (r) => !r.head_of_expense },
      { field: "sub_head_of_expense", label: "Sub-Head",        missing: (r) => !r.sub_head_of_expense },
      { field: "description",         label: "Description",     missing: (r) => !r.description.trim() },
      { field: "total_bill_amount",   label: "Total Bill > 0",  missing: (r) => num(r.total_bill_amount) <= 0 },
    ];

    const issues: { row: Row; rowIndex: number; missing: typeof REQUIRED }[] = [];
    rows.forEach((r, idx) => {
      if (r.id) return;          // already-saved rows aren't re-validated here
      if (isBlank(r)) return;
      const miss = REQUIRED.filter((f) => f.missing(r));
      if (miss.length > 0) issues.push({ row: r, rowIndex: idx + 1, missing: miss });
    });

    if (issues.length > 0) {
      const first = issues[0];
      const fields = first.missing.map((m) => m.label).join(", ");
      const extra = issues.length > 1
        ? ` (+${issues.length - 1} more row${issues.length - 1 === 1 ? "" : "s"} need fixing)`
        : "";
      toast.error(`Row ${first.rowIndex}: missing ${fields}.${extra}`);
      sheetRef.current?.focusCell(first.row._key, String(first.missing[0].field));
      return;
    }

    const draftsToCreate = rows.filter((r) => !r.id && !isBlank(r) && canCreate(r));
    const dirtySaved = rows.filter((r) => !!r.id && r._dirty);

    if (draftsToCreate.length === 0 && dirtySaved.length === 0 && !rows.some((r) => r.id)) {
      toast.message("Nothing to save");
      return;
    }

    setSaving(true);
    // Vendors are register-only: every saveable row already carries a
    // budget_line_id (enforced in validation). We never create a vendor here.
    const resolvePayload = async (r: Row) => {
      const budgetLineId = r.budget_line_id;
      const typedBudget = r.budget_allocated === null || r.budget_allocated === undefined ? null : num(r.budget_allocated);
      // Push an edited BUDGET back to the existing budget line so the Movie
      // Budget page / breakdown rollups reflect it. Only when the typed value
      // differs from the line's current budgeted_amount (avoids redundant PATCH
      // and overwriting with a stale 0 on untouched rows).
      if (budgetLineId && typedBudget !== null) {
        const line = lines.find((l) => l.id === budgetLineId);
        if (line && num((line as any).budgeted_amount) !== typedBudget) {
          try {
            await api.patch(`/budget-lines/${budgetLineId}`, { budgeted_amount: typedBudget });
            setLines((prev) => prev.map((l) =>
              l.id === budgetLineId ? ({ ...l, budgeted_amount: typedBudget } as BudgetLine) : l,
            ));
          } catch (err: any) {
            toast.error(err?.message || "Could not update the budget line amount");
          }
        }
      }
      return { ...buildEntryPayload(r), budget_line_id: budgetLineId };
    };
    try {
      // 1. Persist edits to rows that already exist on the server.
      for (const r of dirtySaved) {
        try {
          await api.patch(`/entries/${r.id}`, await resolvePayload(r));
          dirtyFields.current.delete(r.id!);
          setRows((prev) => prev.map((x) => (x._key === r._key ? { ...x, _dirty: false } : x)));
        } catch (err: any) {
          toast.error(err?.message || "A row could not be updated");
        }
      }

      // 2. Create the new draft rows, submit each for review, and flush any
      //    files queued on the row while it had no id yet.
      const createdIds: string[] = [];
      for (const r of draftsToCreate) {
        try {
          const res = await api.post<{ id: string }>(`/projects/${projectId}/entries`, await resolvePayload(r));
          if (res?.id) {
            createdIds.push(res.id);
            try { await api.post(`/entries/${res.id}/submit`); } catch {}
            setRows((prev) => prev.map((x) => (x._key === r._key ? { ...x, id: res.id, _dirty: false } : x)));
            setPending((p) => [...p, { id: res.id, vendor: r.vendor_name, amount: num(r.amount_to_be_paid) }]);
            setPendingDismissed(false);
            await flushQueuedUploads(r._key, res.id);
          }
        } catch (err: any) {
          toast.error(err?.message || "A row could not be saved");
        }
      }

      // 3. Bundle every unstamped entry on this date into a new PR. Gated
      //    by the chain-picker so the preparer chooses the approval chain
      //    BEFORE /stamp fires. Skipped for PR-edit mode (`skipStamp`):
      //    the rows are already attached; PATCHes alone are enough.
      if (skipStamp) {
        toast.success("All changes saved");
        onSaved();
      } else {
        const entryIds = [
          ...rows.map((r) => r.id).filter((id): id is string => !!id),
          ...createdIds,
        ];
        if (entryIds.length === 0) {
          toast.success("All changes saved");
          onSaved();
        } else {
          // Hand off to the picker — it confirms with the chosen chain,
          // then `stampWithChain` finishes the flow.
          setPendingStampIds(entryIds);
          setChainPickerOpen(true);
        }
      }
    } finally {
      setSaving(false);
    }
  };

  /** Confirm-handler for the chain picker: finishes saveAll's phase 3 by
   * calling /stamp with the chosen approver_roles. */
  const stampWithChain = async (approverRoles: Role[]) => {
    if (pendingStampIds.length === 0) {
      setChainPickerOpen(false);
      return;
    }
    setSaving(true);
    try {
      const res = await api.post<{ payment_req_no: number; stamped_count: number }>(
        `/projects/${projectId}/payment-requisitions/stamp`,
        { entry_ids: pendingStampIds, approver_roles: approverRoles },
      );
      if (res.stamped_count > 0) {
        toast.success(
          `Payment Requisition #${res.payment_req_no} raised · ${res.stamped_count} entr${res.stamped_count === 1 ? "y" : "ies"}`,
        );
      } else {
        toast.success("All changes saved");
      }
      setChainPickerOpen(false);
      setPendingStampIds([]);
      // The just-raised entries are now stamped — reload so they drop out and
      // the next PR starts empty (PR-wise).
      setReloadTick((t) => t + 1);
      onSaved();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Saved, but could not stamp Payment Requisition");
    } finally {
      setSaving(false);
    }
  };

  const openDocsFor = (id: string, vendor: string) => {
    setDocDrawerEntry({
      id, vendor_name: vendor, status: "pending",
      entry_number: 0, entry_date: selectedDate, category: "",
      description: "", amount_to_be_paid: 0, gst_amount: 0, net_payable: 0,
      payment_mode: "cash", created_by_id: "",
    } as EntryRow);
  };

  const onDocsSaved = async () => {
    const id = docDrawerEntry?.id;
    setDocDrawerEntry(null);
    if (!id) return;
    try {
      const e = await api.get<{ has_bill_copy?: boolean }>(`/entries/${id}`);
      if (e.has_bill_copy) setPending((p) => p.filter((x) => x.id !== id));
    } catch { /* leave as-is */ }
    onSaved();
  };

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 py-3 border-b bg-white flex items-center gap-3 flex-shrink-0">
        <span className="text-sm font-semibold text-foreground">Spreadsheet Entry</span>
        <span className="text-xs text-gray-400">
          Draft new entries for the selected date. Switch to Form to view existing ones.
        </span>
        <div className="ml-auto flex items-center gap-2">
          {canEditCols && (
            <Button variant="outline" size="sm" className="h-9 gap-1.5 text-sm"
              onClick={() => setColDialogOpen(true)}>
              <Columns3 size={15} className="text-emerald-600" /> Columns
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-9 gap-1.5 text-sm" onClick={addRows}>
            <Plus size={15} className="text-emerald-600" /> Add rows
          </Button>
          {selectedRowKeys.size > 0 && (
            <Button variant="destructive" size="sm" className="h-9 gap-1.5 text-sm"
              disabled={saving} onClick={deleteSelected}>
              <Trash2 size={15} /> Delete selected ({selectedRowKeys.size})
            </Button>
          )}
          <Button size="sm" disabled={saving}
            className="h-9 gap-1.5 text-sm bg-primary hover:bg-primary-hover" onClick={saveAll}>
            <Save size={15} /> {saving ? "Saving…" : "Save all"}
          </Button>
        </div>
      </div>

      <AddColumnDialog
        open={colDialogOpen}
        onClose={() => setColDialogOpen(false)}
        projectId={projectId}
        target="entries"
        current={extraCols}
        onSaved={setExtraCols}
      />
      {pending.length > 0 && !pendingDismissed && (
        <div className="mx-5 mt-3 mb-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex-shrink-0">
          <div className="flex items-start gap-3">
            <FileWarning size={18} className="text-amber-600 mt-0.5 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-amber-900">
                {pending.length} entr{pending.length === 1 ? "y" : "ies"} saved — bill copies pending
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                Attach the Bill Copy in each entry&apos;s row using its Bill Copy cell, or click an entry below to open its document panel.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {pending.map((p) => (
                  <button key={p.id}
                    onClick={() => openDocsFor(p.id, p.vendor)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs text-amber-900 hover:bg-amber-100">
                    <Paperclip size={12} />
                    <span className="font-medium">{p.vendor || "(no vendor)"}</span>
                    <span className="text-amber-700 font-mono">{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(p.amount)}</span>
                  </button>
                ))}
              </div>
            </div>
            <button
              onClick={() => setPendingDismissed(true)}
              className="p-1 rounded text-amber-700 hover:bg-amber-100"
              title="Dismiss"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      <EditableSheet<Row>
        ref={sheetRef}
        columns={columns}
        rows={rows}
        rowKey={(r) => r._key}
        onCellChange={onCellChange}
        storageKey="expense-spreadsheet-v8"
        rowsReorderable
        onRowsReorder={setRows}
      />

      {docDrawerEntry && (
        <AddEntryDrawer
          open={!!docDrawerEntry}
          onClose={() => setDocDrawerEntry(null)}
          projectId={projectId}
          editEntry={docDrawerEntry}
          selectedDate={selectedDate}
          onSaved={onDocsSaved}
        />
      )}

      {/* Chain-picker pre-flight: opens after dirty rows are persisted, gates
          the /stamp call so the preparer chooses the approval chain. */}
      <PRChainPickerDialog
        open={chainPickerOpen}
        onClose={() => {
          // Cancelling discards the pending stamp — the rows are still saved
          // (PATCH/CREATE already ran); they're left as un-bundled drafts.
          setChainPickerOpen(false);
          setPendingStampIds([]);
        }}
        preparerRole={
          (user?.role === "accounts_team" || user?.role === "admin")
            ? user.role
            : "accountant"
        }
        title={`Raise PR · ${pendingStampIds.length} entr${pendingStampIds.length === 1 ? "y" : "ies"}`}
        confirmLabel="Raise PR"
        onConfirm={stampWithChain}
        busy={saving}
      />
    </div>
  );
}
