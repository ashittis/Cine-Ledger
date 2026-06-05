"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/app/lib/api";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { toast } from "sonner";

interface FormData {
  note: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  prId: string;
  prNo: number;
  onReturned: () => void;
}

export function PRReturnDialog({ open, onClose, prId, prNo, onReturned }: Props) {
  const [loading, setLoading] = useState(false);
  const {
    register, handleSubmit, reset, formState: { errors },
  } = useForm<FormData>({ defaultValues: { note: "" } });

  useEffect(() => {
    if (open) reset({ note: "" });
  }, [open, reset]);

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    try {
      await api.post(`/payment-requisitions/${prId}/return`, { note: data.note });
      toast.success(`PR-${prNo} returned to preparer`);
      onReturned();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Could not return PR");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Return PR-{prNo}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label className="text-[11px]" htmlFor="note">
              Reason for returning <span className="text-danger">*</span>
            </Label>
            <Textarea
              id="note"
              className="text-[12px] min-h-24"
              placeholder="Explain what needs to be fixed before re-raising (e.g. missing GST number, wrong amount, vendor mismatch)"
              {...register("note", {
                required: true,
                validate: (v) => v.trim().length > 0,
              })}
            />
            {errors.note && (
              <p className="text-danger text-[11px] mt-1">A reason is required.</p>
            )}
          </div>

          <p className="text-[11px] text-muted-foreground">
            The Accountant who prepared this PR will be notified with your reason.
            The PR will move to <span className="font-medium">RETURNED</span> status
            until they re-raise it.
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={loading}>
              {loading ? "Returning…" : "Return PR"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
