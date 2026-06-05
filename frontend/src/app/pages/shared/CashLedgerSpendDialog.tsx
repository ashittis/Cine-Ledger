"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/lib/api";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/app/components/ui/select";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { toast } from "sonner";

interface FormData {
  vendor_name: string;
  date: string;
  amount: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  advance_pr_id: string;
  note: string;
}

interface AdvancePR {
  id: string;
  pr_no: number;
  title: string;
  total_amount: string;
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

/**
 * Accountant logs a cash spend from their float — typically a small
 * day-to-day expense paid out of an advance. The created Entry is:
 *   - payment_mode = CASH
 *   - payment_req_id = null  (never bundled into a PR)
 *   - advance_pr_id = <optional traceability link>
 *
 * It drains the Cash Ledger (Plane B) but does NOT reduce the movie
 * budget (Plane A) — see entry_math + cash_math invariants. It does
 * appear in the budget-breakdown view (informational) under the
 * head/sub-head the user picks here.
 */
export function CashLedgerSpendDialog({ open, onClose, projectId, onSaved }: Props) {
  const taxonomy = useProjectTaxonomy(projectId);
  const [loading, setLoading] = useState(false);
  const [advancePRs, setAdvancePRs] = useState<AdvancePR[]>([]);
  const {
    register, handleSubmit, watch, setValue, reset, formState: { errors },
  } = useForm<FormData>({
    defaultValues: {
      vendor_name: "", date: todayISO(), amount: "",
      head_of_expense: "", sub_head_of_expense: "",
      advance_pr_id: "", note: "",
    },
  });

  const head = watch("head_of_expense");

  useEffect(() => {
    if (open) {
      reset({
        vendor_name: "", date: todayISO(), amount: "",
        head_of_expense: "", sub_head_of_expense: "",
        advance_pr_id: "", note: "",
      });
    }
  }, [open, reset]);

  useEffect(() => {
    if (!open || !projectId) return;
    const qs = new URLSearchParams({ pr_type: "advance", status: "paid" });
    api.get<AdvancePR[]>(`/projects/${projectId}/payment-requisitions/queue?${qs}`)
      .then(setAdvancePRs)
      .catch(() => setAdvancePRs([]));
  }, [open, projectId]);

  const subHeadOptions = useMemo(
    () => (head ? taxonomy.getSubheads(head) : []),
    [head, taxonomy],
  );

  const onSubmit = async (data: FormData) => {
    if (!data.head_of_expense) {
      toast.error("Select a Head of Expense");
      return;
    }
    setLoading(true);
    try {
      const amt = parseFloat(data.amount) || 0;
      await api.post(`/projects/${projectId}/entries`, {
        entry_date: data.date,
        vendor_name: data.vendor_name,
        category: data.head_of_expense, // category mirrors head for back-compat
        head_of_expense: data.head_of_expense,
        sub_head_of_expense: data.sub_head_of_expense || null,
        description: data.note || data.vendor_name,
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
        // The two flags that anchor this entry on the cash plane only.
        is_advance_breakdown: false,
        advance_pr_id: data.advance_pr_id || null,
      });
      toast.success("Cash spend recorded");
      onSaved();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Could not save spend");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add Cash Spend</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <p className="text-[11.5px] text-muted-foreground leading-snug">
            Log a cash expense paid from your float. This drains your Cash Ledger
            and shows in the Budget Breakdown for visibility, but doesn&apos;t reduce
            the movie budget — the original advance already did.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px]" htmlFor="vendor_name">
                Vendor / Particulars <span className="text-danger">*</span>
              </Label>
              <Input
                id="vendor_name"
                className="h-9 text-[12px]"
                placeholder="e.g. Tea & snacks"
                {...register("vendor_name", { required: true })}
              />
              {errors.vendor_name && (
                <p className="text-danger text-[11px] mt-1">Required.</p>
              )}
            </div>
            <div>
              <Label className="text-[11px]" htmlFor="date">Date</Label>
              <Input
                id="date"
                type="date"
                className="h-9 text-[12px]"
                {...register("date", { required: true })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px]" htmlFor="amount">
                Amount (₹) <span className="text-danger">*</span>
              </Label>
              <Input
                id="amount"
                type="number"
                step="0.01"
                min="0.01"
                className="h-9 text-[12px]"
                placeholder="e.g. 500"
                {...register("amount", { required: true, min: 0.01 })}
              />
              {errors.amount && (
                <p className="text-danger text-[11px] mt-1">Amount must be greater than 0.</p>
              )}
            </div>
            <div>
              <Label className="text-[11px]">Linked Advance PR (optional)</Label>
              <Select
                value={watch("advance_pr_id") || "_none"}
                onValueChange={(v) => setValue("advance_pr_id", v === "_none" ? "" : v)}
              >
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue placeholder="No link" />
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
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px]">
                Head of Expense <span className="text-danger">*</span>
              </Label>
              <TaxonomyDropdown
                value={head}
                onChange={(v) => {
                  setValue("head_of_expense", v);
                  setValue("sub_head_of_expense", "");
                }}
                options={taxonomy.heads}
                placeholder="Select head…"
              />
            </div>
            <div>
              <Label className="text-[11px]">Sub-Head</Label>
              <TaxonomyDropdown
                value={watch("sub_head_of_expense")}
                onChange={(v) => setValue("sub_head_of_expense", v)}
                options={subHeadOptions}
                placeholder={head ? "Select sub-head…" : "Pick a head first"}
                disabled={!head}
              />
            </div>
          </div>

          <div>
            <Label className="text-[11px]" htmlFor="note">Note</Label>
            <Textarea
              id="note"
              className="text-[12px] min-h-16"
              placeholder="Optional — what was this for?"
              {...register("note")}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Saving…" : "Record Spend"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
