"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { formatINRZero } from "@/app/lib/formatters";
import { DEPARTMENTS, PAYMENT_MODES, CGST_SGST_RATES, IGST_RATES, TDS_RATES } from "@/app/lib/constants";
import { type BudgetLine, getGroupForHead } from "@/app/lib/expenseTaxonomy";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import { toast } from "sonner";
import { Upload, X, FileText, Wallet } from "lucide-react";
import { Checkbox } from "@/app/components/ui/checkbox";
import type { EntryRow } from "@/app/components/shared/ExpenseSheetTable";
import { useConfirm } from "@/app/context/ConfirmDialog";

interface FormData {
  vendor_name: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  budget_line_id: string;
  department: string;
  description: string;
  budget_allocated: string;
  total_bill_amount: string;
  advance_paid: string;
  amount_to_be_paid: string;
  cgst_rate: string;
  sgst_rate: string;
  igst_rate: string;
  tds_rate: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_number: string;
  gst_number: string;
  payment_mode: string;
  // v4 Phase 4 — reconciliation overlay flag + optional FK to the parent
  // ADVANCE PR. Excluded from the budget spend aggregator when true.
  is_advance_breakdown: boolean;
  advance_pr_id: string;
}

const defaultValues: FormData = {
  vendor_name: "", head_of_expense: "", sub_head_of_expense: "", particular_name: "",
  budget_line_id: "", department: "",
  description: "", budget_allocated: "", total_bill_amount: "", advance_paid: "",
  amount_to_be_paid: "", cgst_rate: "0", sgst_rate: "0", igst_rate: "0", tds_rate: "0", bank_account_name: "",
  bank_account_number: "", ifsc_code: "", pan_number: "", gst_number: "",
  payment_mode: "cash",
  is_advance_breakdown: false, advance_pr_id: "",
};

interface AdvancePR {
  id: string;
  pr_no: number;
  status: string;
  title: string;
  total_amount: string;
}

type DocType = "bill_copy" | "aadhar_gst_copy" | "agreement_copy";

interface ExistingDoc { id: string; file_name: string; }

interface EntryFull extends Record<string, unknown> {
  documents?: { id: string; file_name: string; doc_type: string }[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  editEntry?: EntryRow | null;
  onSaved: () => void;
  selectedDate: string;
  /** When false, hides the "Save & Submit" action (e.g. accountant correcting an entry under review). */
  allowSubmit?: boolean;
  /** When true, treat this row as a PR line item: HO pays the vendor, so it
   * never touches the Accountant's cash float. The cash-in-hand warning is
   * suppressed and the /cash-ledger fetch is skipped. Set by callers that
   * open the drawer from a PR detail (e.g. PRDetail's per-row Edit). */
  isPRLineItem?: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);

export function AddEntryDrawer({ open, onClose, projectId, editEntry, onSaved, selectedDate, allowSubmit = true, isPRLineItem = false }: Props) {
  const confirm = useConfirm();
  const { user } = useAuth();
  const taxonomy = useProjectTaxonomy(projectId);
  const { register, handleSubmit, watch, setValue, reset, formState: { errors } } = useForm<FormData>({ defaultValues, mode: "onChange" });
  // Current cashier-in-hand for the overspend hint (P7-P1.4). Fetched lazily
  // when the drawer opens — cheap, cached by the api wrapper for 30s.
  const [cashInHand, setCashInHand] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [billFile, setBillFile] = useState<File | null>(null);
  const [aadharFile, setAadharFile] = useState<File | null>(null);
  const [agreementFile, setAgreementFile] = useState<File | null>(null);
  const [existingDocs, setExistingDocs] = useState<Partial<Record<DocType, ExistingDoc>>>({});
  const [lines, setLines] = useState<BudgetLine[]>([]);
  const [flagNote, setFlagNote] = useState<string>("");
  // List of paid ADVANCE PRs on this project — used as the dropdown source
  // when the user marks this entry as an advance-breakdown reconciliation row.
  const [advancePRs, setAdvancePRs] = useState<AdvancePR[]>([]);
  const isBreakdown = watch("is_advance_breakdown");
  // "Fix & Resubmit" flow only when the cashier is editing a flagged entry.
  const isFixFlow = allowSubmit && editEntry?.status === "flagged";

  const head = watch("head_of_expense");
  const subHead = watch("sub_head_of_expense");
  const budgetLineId = watch("budget_line_id");
  const [selectedGroup, setSelectedGroup] = useState("");

  const totalBill = parseFloat(watch("total_bill_amount") || "0") || 0;
  const advancePaid = parseFloat(watch("advance_paid") || "0") || 0;
  const amountToBePaid = parseFloat(watch("amount_to_be_paid") || "0") || 0;
  const cgstRate = parseFloat(watch("cgst_rate") || "0") || 0;
  const sgstRate = parseFloat(watch("sgst_rate") || "0") || 0;
  const igstRate = parseFloat(watch("igst_rate") || "0") || 0;
  const tdsRate = parseFloat(watch("tds_rate") || "0") || 0;

  const balance = totalBill - advancePaid;
  const cgstAmount = round2(amountToBePaid * cgstRate / 100);
  const sgstAmount = round2(amountToBePaid * sgstRate / 100);
  const igstAmount = round2(amountToBePaid * igstRate / 100);
  const gstAmount = round2(cgstAmount + sgstAmount + igstAmount);
  const tdsAmount = round2(amountToBePaid * tdsRate / 100);
  const netPayable = amountToBePaid + gstAmount - tdsAmount;

  const selectedLine = lines.find((l) => l.id === budgetLineId);
  // Already-released for the line is `paid_amount`; this entry only reduces the
  // balance once it is itself released, so show the projected remaining.
  const projectedBalance = selectedLine
    ? Number(selectedLine.budgeted_amount) - Number(selectedLine.paid_amount) - amountToBePaid
    : null;

  // Fetch budget lines whenever head+sub-head are both chosen.
  useEffect(() => {
    if (!projectId || !head || !subHead) { setLines([]); return; }
    const p = new URLSearchParams({ head, sub_head: subHead });
    api.get<BudgetLine[]>(`/projects/${projectId}/budget-lines?${p}`)
      .then(setLines)
      .catch(() => setLines([]));
  }, [projectId, head, subHead]);

  // Lazy-fetch the list of paid ADVANCE PRs on this project so the user can
  // link a breakdown entry to its parent advance. Only loaded when the
  // breakdown checkbox is toggled on.
  useEffect(() => {
    if (!open || !projectId || !isBreakdown) return;
    // Backend Pydantic enums match by lowercase .value, not the NAME.
    const qs = new URLSearchParams({ pr_type: "advance", status: "paid" });
    api.get<AdvancePR[]>(`/projects/${projectId}/payment-requisitions/queue?${qs}`)
      .then(setAdvancePRs)
      .catch(() => setAdvancePRs([]));
  }, [open, projectId, isBreakdown]);

  // Pull the cashier's current float on drawer open so we can warn them when
  // an entry would push cash-in-hand negative. Informational only — never
  // blocks saving.
  //
  // SKIPPED for PR line items: PRs are paid by HO from the movie budget and
  // never come out of the Accountant's float, so the overspend math is
  // meaningless and the warning would mislead.
  useEffect(() => {
    if (!open || !projectId || !user || user.role !== "accountant" || isPRLineItem) {
      setCashInHand(null);
      return;
    }
    const qs = new URLSearchParams({ cashier_id: user.id });
    api.get<{ summary: { cash_in_hand: number | string } }>(
      `/projects/${projectId}/cash-ledger?${qs}`,
    )
      .then((d) => setCashInHand(Number(d.summary?.cash_in_hand ?? 0)))
      .catch(() => setCashInHand(null));
  }, [open, projectId, user, isPRLineItem]);

  // v2 cash-only float: only CASH-mode entries drain the cashier's pocket.
  // A bank transfer / cheque / UPI counts in the budget but doesn't touch float.
  const isCashPayment = watch("payment_mode") === "cash";

  // If this is an EDIT (not a new entry), the existing entry's net_payable
  // is already deducted in cashInHand — only the DELTA pushes it lower.
  // For new entries the full netPayable applies. Existing non-cash entries
  // didn't drain float, so they don't get a credit when re-editing.
  const editWasCash = editEntry?.payment_mode === "cash";
  const existingNetPayable = (editEntry && editWasCash) ? Number(editEntry.net_payable ?? 0) : 0;
  const overspendDelta = cashInHand !== null && isCashPayment
    ? netPayable - existingNetPayable - cashInHand
    : 0;
  // PR line items can never overspend the Accountant's float (HO pays them).
  const willOverspend = !isPRLineItem
                        && isCashPayment && cashInHand !== null
                        && overspendDelta > 0 && netPayable > 0;

  useEffect(() => {
    setBillFile(null);
    setAadharFile(null);
    setAgreementFile(null);
    setExistingDocs({});
    setFlagNote("");
    if (!editEntry) {
      reset(defaultValues);
      setSelectedGroup("");
      return;
    }
    (async () => {
      try {
        const e = await api.get<EntryFull>(`/entries/${editEntry.id}`);
        reset({
          vendor_name: String(e.vendor_name ?? ""),
          head_of_expense: String(e.head_of_expense ?? ""),
          sub_head_of_expense: String(e.sub_head_of_expense ?? ""),
          particular_name: String(e.particular_name ?? ""),
          budget_line_id: String(e.budget_line_id ?? ""),
          department: String(e.department ?? ""),
          description: String(e.description ?? ""),
          budget_allocated: Number(e.budget_allocated) ? String(e.budget_allocated) : "",
          total_bill_amount: String(e.total_bill_amount ?? ""),
          advance_paid: Number(e.advance_paid) ? String(e.advance_paid) : "",
          amount_to_be_paid: String(e.amount_to_be_paid ?? ""),
          cgst_rate: String(e.cgst_rate ?? "0"),
          sgst_rate: String(e.sgst_rate ?? "0"),
          igst_rate: String(e.igst_rate ?? "0"),
          tds_rate: String(e.tds_rate ?? "0"),
          bank_account_name: String(e.bank_account_name ?? ""),
          bank_account_number: String(e.bank_account_number ?? ""),
          ifsc_code: String(e.ifsc_code ?? ""),
          pan_number: String(e.pan_number ?? ""),
          gst_number: String(e.gst_number ?? ""),
          payment_mode: String(e.payment_mode ?? "cash"),
          is_advance_breakdown: Boolean(e.is_advance_breakdown),
          advance_pr_id: String(e.advance_pr_id ?? ""),
        });
        setSelectedGroup(getGroupForHead(String(e.head_of_expense ?? "")));
        if (typeof e.flag_note === "string") setFlagNote(e.flag_note);
        const docs: Partial<Record<DocType, ExistingDoc>> = {};
        for (const d of e.documents ?? []) {
          if (d.doc_type === "bill_copy" || d.doc_type === "aadhar_gst_copy" || d.doc_type === "agreement_copy") {
            docs[d.doc_type] = { id: d.id, file_name: d.file_name };
          }
        }
        setExistingDocs(docs);
      } catch {
        toast.error("Failed to load entry details");
      }
    })();
  }, [editEntry, open]);

  const onValidationError = () => toast.error("Please fill all required fields before saving");

  const pickParticular = (lineId: string) => {
    const l = lines.find((x) => x.id === lineId);
    setValue("budget_line_id", lineId);
    if (!l) return;
    setValue("particular_name", l.particular_name);
    // Auto-fill party/compliance/banking from the budget line draft.
    if (l.vendor_name) setValue("vendor_name", l.vendor_name);
    if (l.pan_number) setValue("pan_number", l.pan_number);
    if (l.gst_number) setValue("gst_number", l.gst_number);
    if (l.bank_account_name) setValue("bank_account_name", l.bank_account_name);
    if (l.bank_account_number) setValue("bank_account_number", l.bank_account_number);
    if (l.ifsc_code) setValue("ifsc_code", l.ifsc_code);
  };

  const deleteExisting = async (type: DocType) => {
    const doc = existingDocs[type];
    if (!doc) return;
    const ok = await confirm({
      title: "Remove this document?",
      description: (
        <span>
          <strong>{doc.file_name}</strong> will be permanently deleted from this entry.
          This cannot be undone.
        </span>
      ),
      confirmLabel: "Remove",
    });
    if (!ok) return;
    try {
      await api.delete(`/documents/${doc.id}`);
      setExistingDocs((p) => ({ ...p, [type]: undefined }));
      toast.success("Document removed");
    } catch {
      toast.error("Could not remove document");
    }
  };

  const save = async (data: FormData, andSubmit: boolean) => {
    if (!data.head_of_expense || !data.sub_head_of_expense) {
      toast.error("Select Head and Sub-Head of Expense before saving");
      return;
    }
    if (!data.budget_line_id) {
      toast.error("Select a Particular (add it on the Total Movie Budget page if missing)");
      return;
    }
    setLoading(true);
    try {
      // Only reflect documents that ALREADY exist on the entry. A freshly
      // attached file (billFile / aadharFile) is uploaded separately below;
      // the upload endpoint flips the flag to true on success. Setting it
      // here optimistically would strand the flag as true if the upload
      // fails — the cause of the stuck "Syncing…" cells.
      const hasBill = !!existingDocs.bill_copy;
      const hasAadhar = !!existingDocs.aadhar_gst_copy;
      const payload = {
        entry_date: selectedDate, vendor_name: data.vendor_name,
        category: data.head_of_expense, // mirror head -> category (Excel/back-compat)
        head_of_expense: data.head_of_expense,
        sub_head_of_expense: data.sub_head_of_expense,
        particular_name: data.particular_name,
        budget_line_id: data.budget_line_id,
        department: data.department || null, description: data.description,
        budget_allocated: parseFloat(data.budget_allocated) || 0,
        total_bill_amount: parseFloat(data.total_bill_amount) || 0,
        advance_paid: parseFloat(data.advance_paid) || 0,
        amount_to_be_paid: parseFloat(data.amount_to_be_paid) || 0,
        cgst_rate: cgstRate,
        sgst_rate: sgstRate,
        igst_rate: igstRate,
        cgst_amount: cgstAmount,
        sgst_amount: sgstAmount,
        igst_amount: igstAmount,
        tds_rate: tdsRate,
        gst_amount: gstAmount,
        tds_amount: tdsAmount,
        bank_account_name: data.bank_account_name, bank_account_number: data.bank_account_number,
        ifsc_code: data.ifsc_code, pan_number: data.pan_number, gst_number: data.gst_number,
        has_bill_copy: hasBill, has_aadhar_gst_copy: hasAadhar,
        payment_mode: data.payment_mode,
        is_advance_breakdown: !!data.is_advance_breakdown,
        advance_pr_id: data.is_advance_breakdown ? (data.advance_pr_id || null) : null,
      };

      let entryId: string;
      if (editEntry) {
        const updated = await api.patch<{ id: string }>(`/entries/${editEntry.id}`, payload);
        entryId = updated.id;
      } else {
        const created = await api.post<{ id: string }>(`/projects/${projectId}/entries`, payload);
        entryId = created.id;
      }

      const uploads: { file: File; type: DocType }[] = [];
      if (billFile) uploads.push({ file: billFile, type: "bill_copy" });
      if (aadharFile) uploads.push({ file: aadharFile, type: "aadhar_gst_copy" });
      if (agreementFile) uploads.push({ file: agreementFile, type: "agreement_copy" });
      const docLabel: Record<DocType, string> = {
        bill_copy: "Bill Copy",
        aadhar_gst_copy: "Aadhar/GST Copy",
        agreement_copy: "Agreement Copy",
      };
      for (const u of uploads) {
        const fd = new FormData();
        fd.append("file", u.file);
        fd.append("doc_type", u.type);
        try { await api.upload(`/entries/${entryId}/documents`, fd); }
        catch { toast.warning(`Entry saved but ${docLabel[u.type]} upload failed`); }
      }

      if (andSubmit) {
        await api.post(`/entries/${entryId}/submit`);
        toast.success(isFixFlow ? "Entry resubmitted for review" : "Entry submitted for review");
      } else {
        toast.success(editEntry ? "Entry updated" : "Entry saved as draft");
      }
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Failed to save entry");
    } finally {
      setLoading(false);
    }
  };

  const renderUpload = (
    type: DocType,
    label: string,
    file: File | null,
    setFile: (f: File | null) => void,
  ) => {
    const existing = existingDocs[type];
    return (
      <div className="space-y-1.5">
        <Label className="text-sm">{label}</Label>
        {file ? (
          <div className="flex items-center justify-between gap-2 border rounded-md px-3 h-10 bg-blue-50">
            <span className="text-sm text-gray-700 truncate">{file.name}</span>
            <button type="button" onClick={() => setFile(null)} className="text-gray-400 hover:text-red-500"><X size={14} /></button>
          </div>
        ) : existing ? (
          <div className="flex items-center justify-between gap-2 border rounded-md px-3 h-10 bg-gray-50">
            <span className="text-sm text-gray-600 truncate flex items-center gap-2">
              <FileText size={14} className="text-gray-400" />{existing.file_name}
            </span>
            <div className="flex items-center gap-2">
              <label className="text-xs text-primary cursor-pointer">
                Replace
                <input type="file" className="hidden" accept="image/*,.pdf,.doc,.docx" onChange={(ev) => setFile(ev.target.files?.[0] || null)} />
              </label>
              <button type="button" onClick={() => deleteExisting(type)} className="text-gray-400 hover:text-red-500"><X size={14} /></button>
            </div>
          </div>
        ) : (
          <label className="flex items-center justify-center gap-2 border-2 border-dashed border-gray-200 hover:border-gray-300 rounded-md h-10 cursor-pointer transition-colors">
            <Upload size={16} className="text-gray-300" />
            <span className="text-xs text-gray-400">Click to upload · Images, PDF · max 10MB</span>
            <input type="file" className="hidden" accept="image/*,.pdf,.doc,.docx" onChange={(ev) => setFile(ev.target.files?.[0] || null)} />
          </label>
        )}
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="!max-w-[92vw] !w-[92vw] max-h-[92vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-8 py-5 border-b flex-shrink-0">
          <DialogTitle className="text-xl font-bold text-foreground">
            {isFixFlow ? "Fix Flagged Entry" : editEntry ? "Edit Entry" : "Log New Entry"}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-8 py-5 space-y-6">
          {isFixFlow && (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-red-700">Flagged by accountant</p>
              <p className="mt-1 text-sm text-red-800">
                {flagNote || "No reason provided. Please review and resubmit."}
              </p>
            </div>
          )}
          {/* Classification */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wide">Classification</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm">Group *</Label>
                <TaxonomyDropdown
                  value={selectedGroup}
                  options={taxonomy.groups}
                  onChange={(v) => {
                    setSelectedGroup(v);
                    setValue("head_of_expense", "");
                    setValue("sub_head_of_expense", "");
                    setValue("particular_name", "");
                    setValue("budget_line_id", "");
                  }}
                  placeholder="Select group…"
                  className="h-10 text-[13px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">Head of Expense *</Label>
                <TaxonomyDropdown
                  value={head || ""}
                  options={selectedGroup ? taxonomy.getHeadsForGroup(selectedGroup) : taxonomy.heads}
                  onChange={(v) => {
                    setValue("head_of_expense", v);
                    setValue("sub_head_of_expense", "");
                    setValue("particular_name", "");
                    setValue("budget_line_id", "");
                    setSelectedGroup(taxonomy.getGroupForHead(v));
                  }}
                  onAdd={async (name, phase) => { await taxonomy.addHead(name, phase, selectedGroup || undefined); }}
                  requirePhaseOnAdd
                  placeholder={selectedGroup ? "Select…" : "Pick a group first"}
                  addLabel="head of expense"
                  className="h-10 text-[13px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">Sub Head of Expense *</Label>
                <TaxonomyDropdown
                  value={subHead || ""}
                  options={taxonomy.getSubheads(head)}
                  onChange={(v) => {
                    setValue("sub_head_of_expense", v);
                    setValue("particular_name", "");
                    setValue("budget_line_id", "");
                  }}
                  onAdd={
                    head
                      ? async (name) => { await taxonomy.addSubhead(head, name); }
                      : undefined
                  }
                  placeholder={head ? "Select…" : "Pick a head first"}
                  addLabel="sub head"
                  disabled={!head}
                  className="h-10 text-[13px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">Particular *</Label>
                <TaxonomyDropdown
                  value={watch("particular_name") || ""}
                  options={lines.map((l) => l.particular_name)}
                  onChange={(name) => {
                    const match = lines.find((l) => l.particular_name === name);
                    if (match) {
                      pickParticular(match.id);
                    } else {
                      setValue("particular_name", name);
                    }
                  }}
                  onAdd={
                    head && subHead
                      ? async (name) => {
                          const trimmed = name.trim();
                          if (!trimmed) return;
                          const dup = lines.find(
                            (l) => l.particular_name.toLowerCase() === trimmed.toLowerCase(),
                          );
                          if (dup) {
                            throw new Error(`"${trimmed}" already exists under ${head} / ${subHead}`);
                          }
                          const created = await api.post<BudgetLine>(
                            `/projects/${projectId}/budget-lines`,
                            {
                              head_of_expense: head,
                              sub_head_of_expense: subHead,
                              particular_name: trimmed,
                              budgeted_amount: 0,
                            },
                          );
                          setLines((prev) => [...prev, created]);
                          pickParticular(created.id);
                        }
                      : undefined
                  }
                  placeholder={subHead ? (lines.length ? "Select…" : "No particulars yet — type to add") : "Pick a sub-head first"}
                  addLabel="particular"
                  disabled={!subHead}
                  className="h-10 text-[13px]"
                />
              </div>
            </div>
            {selectedLine && (
              <div className="flex flex-wrap gap-x-8 gap-y-1 text-sm bg-secondary rounded-md px-4 py-2.5">
                <span className="text-gray-500">Budgeted: <span className="font-mono text-foreground">{fmt(Number(selectedLine.budgeted_amount))}</span></span>
                <span className="text-gray-500">Paid so far: <span className="font-mono text-foreground">{fmt(Number(selectedLine.paid_amount))}</span></span>
                <span className="text-gray-500">Current balance: <span className="font-mono text-foreground">{fmt(Number(selectedLine.balance))}</span></span>
                <span className="text-gray-500 ml-auto">
                  Balance to be paid after this entry:{" "}
                  <span className={`font-mono font-semibold ${projectedBalance !== null && projectedBalance < 0 ? "text-red-600" : "text-foreground"}`}>
                    {projectedBalance !== null ? fmt(projectedBalance) : "—"}
                  </span>
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm">Department <span className="text-muted-foreground text-xs font-normal">(recommended)</span></Label>
                <Select value={watch("department") || undefined} onValueChange={(v) => setValue("department", v)}>
                  <SelectTrigger className="h-10 text-base"><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>{DEPARTMENTS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                </Select>
                {!watch("department") && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-500">
                    Pick a department so this spend shows up in department-wise reports.
                    It falls back to the head of expense if blank.
                  </p>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm">Description *</Label>
              <Textarea {...register("description", { required: "Description is required" })} rows={2}
                className={`text-base resize-none ${errors.description ? "border-red-500 focus-visible:ring-red-500" : ""}`}
                placeholder="e.g. Advance Amount towards Line production Service at Manali" />
              {errors.description && <p className="text-sm text-red-500">{errors.description.message}</p>}
            </div>
          </div>

          {/* Party & Compliance */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wide">Party & Compliance</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm">Vendor Name *</Label>
                <Input {...register("vendor_name", { required: true })} className="h-10 text-base" placeholder="e.g. Prachi Enterprises" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">PAN Number</Label>
                <Input {...register("pan_number")} className="h-10 text-base font-mono" placeholder="ABCDE1234F" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">GST Registration No.</Label>
                <Input {...register("gst_number")} className="h-10 text-base font-mono" placeholder="27ABCDE1234F1Z5" />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-sm">Payment Mode</Label>
              <RadioGroup value={watch("payment_mode")} onValueChange={(v) => setValue("payment_mode", v)} className="flex flex-wrap gap-4">
                {PAYMENT_MODES.map((m) => (
                  <label key={m.value} className="flex items-center gap-2 cursor-pointer text-base">
                    <RadioGroupItem value={m.value} />{m.label}
                  </label>
                ))}
              </RadioGroup>
            </div>
          </div>

          {/* Financial */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wide">Financial Details</h3>

            {/* Advance breakdown overlay — v4 Phase 4. When ON, this row is
                a reconciliation of how a prior ADVANCE PR was spent, and is
                EXCLUDED from the budget spend aggregator. */}
            <div className={`rounded-md border p-3 ${isBreakdown ? "border-amber-300 bg-amber-50" : "border-border bg-muted/30"}`}>
              <label className="flex items-start gap-2 cursor-pointer">
                <Checkbox
                  checked={isBreakdown}
                  onCheckedChange={(c) => {
                    setValue("is_advance_breakdown", !!c);
                    if (!c) setValue("advance_pr_id", "");
                  }}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <p className="text-[13px] font-medium text-foreground flex items-center gap-1.5">
                    <Wallet size={13} className="text-amber-700" />
                    This entry is an advance breakdown (reconciliation only)
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    The released advance already reduced the budget when it was logged. Flagged
                    breakdown rows show how the advance was spent department-wise, but do NOT
                    independently reduce the budget — preventing a double-count.
                  </p>
                </div>
              </label>
              {isBreakdown && (
                <div className="mt-3 ml-6 space-y-1.5">
                  <Label className="text-[11px]">Linked Advance PR (optional, for traceability)</Label>
                  <Select
                    value={watch("advance_pr_id") || "_none"}
                    onValueChange={(v) => setValue("advance_pr_id", v === "_none" ? "" : v)}
                  >
                    <SelectTrigger className="h-9 text-[12px]">
                      <SelectValue placeholder="Select the parent advance PR…" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="_none">No link</SelectItem>
                      {advancePRs.map((pr) => (
                        <SelectItem key={pr.id} value={pr.id}>
                          PR-{String(pr.pr_no).padStart(3, "0")} · {pr.title || "Advance"} · ₹{Number(pr.total_amount).toLocaleString("en-IN")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {advancePRs.length === 0 && (
                    <p className="text-[10px] text-muted-foreground">
                      No paid advance PRs on this project yet — you can leave this blank and link later.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-4">
              {[
                { label: "Budget Allocated (Col D)", name: "budget_allocated", placeholder: "0" },
                { label: "Total Bill Received (Col E) *", name: "total_bill_amount", placeholder: "0.00", required: true },
                { label: "Advanced Paid Till Date (Col F)", name: "advance_paid", placeholder: "0" },
                { label: "Amount to be Paid Now (Col H) *", name: "amount_to_be_paid", placeholder: "0.00", required: true },
              ].map(({ label, name, placeholder, required }) => (
                <div key={name} className="space-y-1.5">
                  <Label className="text-sm">{label}</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
                    <Input {...register(name as any, { required })} className="h-10 text-base font-mono pl-7" placeholder={placeholder} />
                  </div>
                </div>
              ))}

              <div className="space-y-1.5">
                <Label className="text-sm">TDS % (Col J)</Label>
                <Select value={watch("tds_rate")} onValueChange={(v) => setValue("tds_rate", v)}>
                  <SelectTrigger className="h-10 text-base"><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>{TDS_RATES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-xs text-gray-500 font-mono pl-1">TDS Amount: {fmt(tdsAmount)}</p>
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm">Balance Amt Payable (Col G — auto)</Label>
                <div className="h-10 px-3 border rounded-md bg-gray-50 flex items-center text-base font-mono text-gray-500">{fmt(balance)}</div>
              </div>
            </div>

            <div className="col-span-3 -mb-1 text-xs text-gray-500">
              <span className="font-medium text-foreground">GST</span> — use{" "}
              <strong>CGST + SGST</strong> for in-state vendors;{" "}
              <strong>IGST</strong> for out-of-state.
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm">CGST %</Label>
                <Select value={watch("cgst_rate")} onValueChange={(v) => setValue("cgst_rate", v)}>
                  <SelectTrigger className="h-10 text-base"><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>{CGST_SGST_RATES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-xs text-gray-500 font-mono pl-1">CGST Amount: {fmt(cgstAmount)}</p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">SGST %</Label>
                <Select value={watch("sgst_rate")} onValueChange={(v) => setValue("sgst_rate", v)}>
                  <SelectTrigger className="h-10 text-base"><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>{CGST_SGST_RATES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-xs text-gray-500 font-mono pl-1">SGST Amount: {fmt(sgstAmount)}</p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">IGST %</Label>
                <Select value={watch("igst_rate")} onValueChange={(v) => setValue("igst_rate", v)}>
                  <SelectTrigger className="h-10 text-base"><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>{IGST_RATES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-xs text-gray-500 font-mono pl-1">IGST Amount: {fmt(igstAmount)}</p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5 col-span-2">
                <Label className="text-sm">GST Total (auto)</Label>
                <div className="h-10 px-3 border rounded-md bg-gray-50 flex items-center text-base font-mono text-gray-600">{fmt(gstAmount)}</div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">Net Payable (Col K — auto)</Label>
                <div className="h-10 px-3 border rounded-md bg-secondary flex items-center text-base font-mono font-semibold text-foreground">{fmt(netPayable)}</div>
              </div>
            </div>
            {willOverspend && (
              <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-400">
                <span className="font-semibold">Heads-up:</span> this entry exceeds your
                cash in hand by <span className="font-mono font-semibold">{formatINRZero(overspendDelta)}</span>.
                Current float: <span className="font-mono">{formatINRZero(cashInHand ?? 0)}</span>.
                You can still save — consider requesting a top-up from the accountant
                via the Cash Ledger page.
              </div>
            )}
          </div>

          {/* Banking */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wide">Banking Details</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm">Beneficiary Name (Col L)</Label>
                <Input {...register("bank_account_name")} className="h-10 text-base" placeholder="Account holder name" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">Account Number (Col M)</Label>
                <Input {...register("bank_account_number")} className="h-10 text-base font-mono" placeholder="0000000000" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">IFSC Code (Col N)</Label>
                <Input {...register("ifsc_code")} className="h-10 text-base font-mono" placeholder="HDFC0000123" />
              </div>
            </div>
          </div>

          {/* Documents */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wide">Documents</h3>
            <div className="grid grid-cols-2 gap-4">
              {renderUpload("bill_copy", "Bill Copy (Col Q)", billFile, setBillFile)}
              {renderUpload("aadhar_gst_copy", "Aadhar/GST Copy (Col R)", aadharFile, setAadharFile)}
              {renderUpload("agreement_copy", "Agreement Copy", agreementFile, setAgreementFile)}
            </div>
          </div>
        </div>

        <DialogFooter className="px-8 py-4 border-t bg-gray-50 flex-shrink-0 gap-3">
          <Button type="button" variant="outline" onClick={onClose} className="flex-1">Cancel</Button>
          <Button type="button" variant={allowSubmit ? "outline" : "default"} disabled={loading}
            onClick={handleSubmit((d) => save(d, false), onValidationError)}
            className={`flex-1 ${allowSubmit ? "" : "bg-primary hover:bg-primary-hover text-primary-foreground"}`}>
            {loading ? "Saving…" : allowSubmit ? "Save Draft" : "Save Changes"}
          </Button>
          {allowSubmit && (
            <Button type="button" disabled={loading}
              onClick={handleSubmit((d) => save(d, true), onValidationError)} className="flex-1 bg-primary hover:bg-primary-hover text-primary-foreground">
              {loading ? (isFixFlow ? "Resubmitting…" : "Submitting…") : isFixFlow ? "Fix & Resubmit" : "Save & Submit"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
