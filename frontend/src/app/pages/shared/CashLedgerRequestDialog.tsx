"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/lib/api";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { toast } from "sonner";

interface FormData {
  amount_requested: string;
  note: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  onSaved: () => void;
}

export function CashLedgerRequestDialog({ open, onClose, projectId, onSaved }: Props) {
  const [loading, setLoading] = useState(false);
  const {
    register, handleSubmit, reset, formState: { errors },
  } = useForm<FormData>({
    defaultValues: { amount_requested: "", note: "" },
  });

  useEffect(() => {
    if (open) reset({ amount_requested: "", note: "" });
  }, [open, reset]);

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    try {
      await api.post(`/projects/${projectId}/fund-requests`, {
        amount_requested: data.amount_requested,
        note: data.note || null,
      });
      toast.success("Funds request sent to accountants");
      onSaved();
    } catch (err: any) {
      toast.error(err?.message || "Could not send request");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Request More Funds</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label className="text-[11px]" htmlFor="amount_requested">Amount (₹)</Label>
            <Input
              id="amount_requested"
              type="number"
              step="0.01"
              min="0.01"
              className="h-9 text-[12px]"
              placeholder="e.g. 50000"
              {...register("amount_requested", { required: true, min: 0.01 })}
            />
            {errors.amount_requested && (
              <p className="text-danger text-[11px] mt-1">Amount must be &gt; 0</p>
            )}
          </div>

          <div>
            <Label className="text-[11px]" htmlFor="note">Note</Label>
            <Textarea
              id="note"
              className="text-[12px] min-h-20"
              placeholder="Why do you need this top-up? (optional, helpful for the accountant)"
              {...register("note")}
            />
          </div>

          <p className="text-[11px] text-muted-foreground">
            All accountants on this project will be notified. They can fulfil the request from
            the Cash Ledger.
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Sending…" : "Send Request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
