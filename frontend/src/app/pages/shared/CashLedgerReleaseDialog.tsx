"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/lib/api";
import { PAYMENT_MODES } from "@/app/lib/constants";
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
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import { toast } from "sonner";
import { formatINRZero, todayISO } from "@/app/lib/formatters";

interface FormData {
  cashier_id: string;
  amount: string;
  mode: string;
  direction: "release" | "return";
  reference_no: string;
  note: string;
  release_date: string;
}

interface CashierLite { id: string; name: string; }

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  cashiers: CashierLite[];
  defaultCashierId: string;
  currentCashInHand: number;
  onSaved: () => void;
}

export function CashLedgerReleaseDialog({
  open, onClose, projectId, cashiers, defaultCashierId, currentCashInHand, onSaved,
}: Props) {
  const [loading, setLoading] = useState(false);
  const {
    register, handleSubmit, reset, watch, setValue, formState: { errors },
  } = useForm<FormData>({
    defaultValues: {
      cashier_id: defaultCashierId,
      amount: "",
      mode: "cash",
      direction: "release",
      reference_no: "",
      note: "",
      release_date: todayISO(),
    },
  });

  // Re-seed defaults whenever the dialog opens (e.g. cashier selection changed).
  useEffect(() => {
    if (open) {
      reset({
        cashier_id: defaultCashierId,
        amount: "",
        mode: "cash",
        direction: "release",
        reference_no: "",
        note: "",
        release_date: todayISO(),
      });
    }
  }, [open, defaultCashierId, reset]);

  const direction = watch("direction");
  const amount = Number(watch("amount") || 0);
  const projectedCashInHand = direction === "return"
    ? currentCashInHand - amount
    : currentCashInHand + amount;

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    try {
      // Fund releases now flow through the PR approval cycle: the Account's
      // Team raises a fund-release PR and the per-project Accountant approves
      // it — only then does the float move (the FundRelease row is written on
      // approval). Create the DRAFT PR, then raise it into the chain.
      const created = await api.post<{ id: string; pr_no: number }>(
        `/projects/${projectId}/payment-requisitions`,
        {
          pr_type: "fund_release",
          advance_amount: data.amount,
          advance_holder_id: data.cashier_id,
          title: data.note?.trim() || (data.direction === "return" ? "Float return" : "Float release"),
          note: data.note || null,
          release_direction: data.direction,
          release_mode: data.mode,
          release_reference_no: data.reference_no || null,
          release_date: data.release_date,
        },
      );
      await api.post(`/payment-requisitions/${created.id}/raise`, {});
      toast.success(`Fund release PR-${created.pr_no} sent to the accountant for approval`);
      onSaved();
    } catch (err: any) {
      toast.error(err?.message || "Could not raise the request");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {direction === "return" ? "Request Float Return" : "Request Fund Release"}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label className="text-[11px]">Direction</Label>
            <RadioGroup
              value={direction}
              onValueChange={(v) => setValue("direction", v as "release" | "return")}
              className="flex gap-4 mt-1.5"
            >
              <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                <RadioGroupItem value="release" /> Release (HO → Cashier)
              </label>
              <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                <RadioGroupItem value="return" /> Return (Cashier → HO)
              </label>
            </RadioGroup>
          </div>

          <div>
            <Label className="text-[11px]" htmlFor="cashier_id">Cashier</Label>
            <Select
              value={watch("cashier_id")}
              onValueChange={(v) => setValue("cashier_id", v, { shouldValidate: true })}
            >
              <SelectTrigger className="h-9 text-[12px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {cashiers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.cashier_id && <p className="text-danger text-[11px] mt-1">Cashier required</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px]" htmlFor="amount">Amount (₹)</Label>
              <Input
                id="amount"
                type="number"
                step="0.01"
                min="0.01"
                className="h-9 text-[12px]"
                {...register("amount", { required: true, min: 0.01 })}
              />
              {errors.amount && <p className="text-danger text-[11px] mt-1">Amount must be &gt; 0</p>}
            </div>
            <div>
              <Label className="text-[11px]" htmlFor="release_date">Date</Label>
              <Input
                id="release_date"
                type="date"
                className="h-9 text-[12px]"
                {...register("release_date", { required: true })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px]">Payment Mode</Label>
              <Select
                value={watch("mode")}
                onValueChange={(v) => setValue("mode", v)}
              >
                <SelectTrigger className="h-9 text-[12px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAYMENT_MODES.map((m) => (
                    <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[11px]" htmlFor="reference_no">Reference (cheque/UTR/UPI)</Label>
              <Input
                id="reference_no"
                className="h-9 text-[12px]"
                placeholder="optional"
                {...register("reference_no")}
              />
            </div>
          </div>

          <div>
            <Label className="text-[11px]" htmlFor="note">Note</Label>
            <Textarea
              id="note"
              className="text-[12px] min-h-16"
              placeholder="optional"
              {...register("note")}
            />
          </div>

          {amount > 0 && (
            <div className="text-[11px] bg-secondary/50 border border-border rounded-md px-3 py-2">
              Once the accountant approves, the cashier's float will be{" "}
              <span className={`font-mono font-semibold ${projectedCashInHand < 0 ? "text-danger" : "text-foreground"}`}>
                {formatINRZero(projectedCashInHand)}
              </span>.
              {projectedCashInHand < 0 && (
                <span className="text-danger ml-1">Cashier float will go negative.</span>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Sending…" : "Send for approval"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
