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
  /** Current PR status — drives the warning text. */
  prStatus: "in_approval" | "approved" | "returned";
  onRecalled: () => void;
}

/** "Recall to edit" — self-service version of Return. The preparer or any
 * Account's Team user can pull a PR back to RETURNED to fix a mistake, even
 * when the chain is at someone else's step or already fully approved. */
export function PRRecallDialog({ open, onClose, prId, prNo, prStatus, onRecalled }: Props) {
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
      await api.post(`/payment-requisitions/${prId}/recall`, { note: data.note });
      toast.success(`PR-${prNo} recalled — back with the preparer`);
      onRecalled();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Could not recall PR");
    } finally {
      setLoading(false);
    }
  };

  // Text varies slightly so the warning lands correctly for each state.
  const warning =
    prStatus === "approved"
      ? "Every chain approval (Audit → EP → Account's Team → Finance Controller → CEO → Producer) will need to be re-collected after re-raising."
      : prStatus === "returned"
        ? "PR is already with the preparer — recall is only needed if your reason differs from the existing return note."
        : "The approvals collected so far will need to be re-collected after re-raising. The chain restarts at Audit.";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Recall PR-{prNo} to edit</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label className="text-[11px]" htmlFor="note">
              Reason for recall <span className="text-danger">*</span>
            </Label>
            <Textarea
              id="note"
              className="text-[12px] min-h-24"
              placeholder="What needs to be fixed? (wrong amount, vendor typo, missing GST, etc.)"
              {...register("note", {
                required: true,
                validate: (v) => v.trim().length > 0,
              })}
            />
            {errors.note && (
              <p className="text-danger text-[11px] mt-1">A reason is required.</p>
            )}
          </div>

          <p className="text-[11px] text-muted-foreground leading-snug">
            {warning}
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={loading}>
              {loading ? "Recalling…" : "Recall PR"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
