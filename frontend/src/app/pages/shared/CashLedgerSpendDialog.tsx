"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/lib/api";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { toast } from "sonner";
import { Upload, FileText, X } from "lucide-react";

interface FormData {
  vendor_name: string;   // Receiver's name
  date: string;
  amount: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  note: string;          // Description
}

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  onSaved: () => void;
}

function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const BLANK: FormData = {
  vendor_name: "", date: todayISO(), amount: "",
  head_of_expense: "", sub_head_of_expense: "", note: "",
};

/**
 * Accountant logs a cash spent from their float — a day-to-day expense. The
 * created Entry is payment_mode=CASH, payment_req_id=null, and carries
 * extra.cash_spend=true so the backend exempts it from the register-only
 * (vendor required) rule. Every field here is optional, including both
 * Proof-of-Payment documents (voucher + bill proof).
 *
 * It drains the Cash Ledger (Plane B) but does NOT reduce the movie budget
 * (Plane A) — see entry_math + cash_math invariants.
 */
export function CashLedgerSpendDialog({ open, onClose, projectId, onSaved }: Props) {
  const taxonomy = useProjectTaxonomy(projectId);
  const [loading, setLoading] = useState(false);
  const [voucherFile, setVoucherFile] = useState<File | null>(null);
  const [billProof, setBillProof] = useState<File | null>(null);
  const [selectedGroup, setSelectedGroup] = useState("");
  const { register, handleSubmit, watch, setValue, reset } = useForm<FormData>({
    defaultValues: BLANK,
  });

  const head = watch("head_of_expense");

  useEffect(() => {
    if (open) { reset(BLANK); setVoucherFile(null); setBillProof(null); setSelectedGroup(""); }
  }, [open, reset]);

  const subHeadOptions = useMemo(
    () => (head ? taxonomy.getSubheads(head) : []),
    [head, taxonomy],
  );

  const headOptions = useMemo(
    () => selectedGroup ? taxonomy.getHeadsForGroup(selectedGroup) : taxonomy.heads,
    [selectedGroup, taxonomy],
  );

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    try {
      const amt = parseFloat(data.amount) || 0;
      const receiver = data.vendor_name.trim();
      const created = await api.post<{ id: string }>(`/projects/${projectId}/entries`, {
        entry_date: data.date || todayISO(),
        // Backend requires these non-blank — fall back so a blank form still saves.
        vendor_name: receiver || "Cash spent",
        category: data.head_of_expense || "Cash spent",
        head_of_expense: data.head_of_expense || null,
        sub_head_of_expense: data.sub_head_of_expense || null,
        description: data.note.trim() || receiver || "Cash spent",
        department: null,
        budget_allocated: 0,
        total_bill_amount: amt,
        advance_paid: 0,
        amount_to_be_paid: amt,
        cgst_rate: 0, cgst_amount: 0,
        sgst_rate: 0, sgst_amount: 0,
        igst_rate: 0, igst_amount: 0,
        gst_amount: 0,
        tds_rate: 0, tds_amount: 0,
        bank_account_name: "", bank_account_number: "", ifsc_code: "",
        pan_number: "", gst_number: "",
        has_bill_copy: false, has_aadhar_gst_copy: false,
        payment_mode: "cash",
        is_advance_breakdown: false,
        // Marks this as a Cash Ledger spend (exempt from the register-only rule).
        extra: { cash_spend: true },
      });

      // Attach Proof-of-Payment documents (both optional). Voucher → "other",
      // bill proof → "bill_copy" so they occupy distinct slots on the entry.
      const uploads: Array<[File, string]> = [];
      if (voucherFile) uploads.push([voucherFile, "other"]);
      if (billProof) uploads.push([billProof, "bill_copy"]);
      for (const [file, docType] of uploads) {
        try {
          const fd = new FormData();
          fd.append("file", file);
          fd.append("doc_type", docType);
          await api.upload(`/entries/${created.id}/documents`, fd);
        } catch {
          toast.error(`Saved, but the ${docType === "bill_copy" ? "bill proof" : "voucher"} upload failed — re-attach it from the entry.`);
        }
      }

      toast.success("Cash spent recorded");
      onSaved();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Could not save");
    } finally {
      setLoading(false);
    }
  };

  // Optional file-upload field (used for both Proof-of-Payment documents).
  const uploadField = (label: string, file: File | null, setFile: (f: File | null) => void) => (
    <div>
      <Label className="text-[11px]">{label}</Label>
      {file ? (
        <div className="flex items-center gap-2 h-9 px-2 rounded-md border border-border bg-secondary/40 text-[12px]">
          <FileText size={13} className="text-emerald-700 flex-shrink-0" />
          <span className="truncate flex-1">{file.name}</span>
          <button type="button" title="Remove" onClick={() => setFile(null)}
            className="text-muted-foreground hover:text-destructive">
            <X size={13} />
          </button>
        </div>
      ) : (
        <label className="flex items-center gap-1.5 h-9 px-2 rounded-md border border-dashed border-border text-[12px] text-primary cursor-pointer hover:bg-secondary/40">
          <Upload size={13} /> Upload document
          <input type="file" accept="image/*,.pdf,.doc,.docx" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); e.target.value = ""; }} />
        </label>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[75vw] max-w-[75vw] sm:max-w-[75vw] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add Cash Spent</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label className="text-[11px]" htmlFor="vendor_name">Receiver&apos;s name</Label>
              <Input
                id="vendor_name"
                className="h-9 text-[12px]"
                placeholder="e.g. Tea & snacks vendor"
                {...register("vendor_name")}
              />
            </div>
            <div>
              <Label className="text-[11px]" htmlFor="date">Date</Label>
              <Input id="date" type="date" className="h-9 text-[12px]" {...register("date")} />
            </div>
            <div>
              <Label className="text-[11px]" htmlFor="amount">Amount (₹)</Label>
              <Input
                id="amount"
                type="number"
                step="0.01"
                className="h-9 text-[12px]"
                placeholder="e.g. 500"
                {...register("amount")}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label className="text-[11px]">Group</Label>
              <TaxonomyDropdown
                value={selectedGroup}
                onChange={(v) => {
                  setSelectedGroup(v);
                  setValue("head_of_expense", "");
                  setValue("sub_head_of_expense", "");
                }}
                options={taxonomy.groups}
                placeholder="Select group…"
              />
            </div>
            <div>
              <Label className="text-[11px]">Head of department</Label>
              <TaxonomyDropdown
                value={head}
                onChange={(v) => {
                  setValue("head_of_expense", v);
                  setValue("sub_head_of_expense", "");
                  setSelectedGroup(taxonomy.getGroupForHead(v));
                }}
                options={headOptions}
                placeholder={selectedGroup ? "Select head…" : "Pick group first"}
              />
            </div>
            <div>
              <Label className="text-[11px]">Sub head of dept</Label>
              <TaxonomyDropdown
                value={watch("sub_head_of_expense")}
                onChange={(v) => setValue("sub_head_of_expense", v)}
                options={subHeadOptions}
                placeholder={head ? "Select sub-head…" : "Pick a head first"}
                disabled={!head}
              />
            </div>
          </div>

          {/* Proof of Payment — both documents optional. */}
          <div className="rounded-md border border-border p-3 space-y-3">
            <p className="text-[12px] font-semibold text-foreground">Proof of Payment</p>
            <div className="grid grid-cols-2 gap-3">
              {uploadField("Voucher no", voucherFile, setVoucherFile)}
              {uploadField("Bill proof", billProof, setBillProof)}
            </div>
          </div>

          <div>
            <Label className="text-[11px]" htmlFor="note">Description</Label>
            <Textarea
              id="note"
              className="text-[12px] min-h-[200px]"
              placeholder="What was this spent on?"
              {...register("note")}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Saving…" : "Save record"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
