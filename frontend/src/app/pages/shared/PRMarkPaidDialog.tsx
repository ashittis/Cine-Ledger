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
  paid_date: string;
  note: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  prId: string;
  prNo: number;
  onPaid: () => void;
}

function today(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function PRMarkPaidDialog({ open, onClose, prId, prNo, onPaid }: Props) {
  const [loading, setLoading] = useState(false);
  const { register, handleSubmit, reset } = useForm<FormData>({
    defaultValues: { paid_date: today(), note: "" },
  });

  useEffect(() => {
    if (open) reset({ paid_date: today(), note: "" });
  }, [open, reset]);

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    try {
      await api.post(`/payment-requisitions/${prId}/mark-paid`, {
        paid_date: data.paid_date || null,
        note: data.note || null,
      });
      toast.success(`PR-${prNo} marked PAID`);
      onPaid();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Could not mark PR paid");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Mark PR-{prNo} as Paid</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label className="text-[11px]" htmlFor="paid_date">Payment date</Label>
            <Input
              id="paid_date"
              type="date"
              className="h-9 text-[12px]"
              {...register("paid_date")}
            />
          </div>
          <div>
            <Label className="text-[11px]" htmlFor="note">Note (optional)</Label>
            <Textarea
              id="note"
              className="text-[12px] min-h-20"
              placeholder="Reference number, transfer details, etc."
              {...register("note")}
            />
          </div>

          <p className="text-[11px] text-muted-foreground">
            Once marked paid, attached entries become immutable. The preparer and
            the Producer will be notified.
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Marking…" : "Mark Paid"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
