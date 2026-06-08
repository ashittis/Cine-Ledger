"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { roleSegFor, ROLE_LABELS, type Role } from "@/app/lib/constants";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { Checkbox } from "@/app/components/ui/checkbox";
import { toast } from "sonner";

interface FormData {
  advance_amount: string;
  title: string;
  note: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /** Called after the PR is raised (created + sent into the chain).
   * Default behavior: navigate to the PR detail page. Pass a custom handler
   * to suppress that. */
  onRaised?: (prId: string, prNo: number) => void;
}

interface PRResponse {
  id: string;
  pr_no: number;
}

// Canonical approver-role order. Mirrors backend _ALL_APPROVER_ROLES so the
// preview reads in chain order.
const APPROVER_ROLES: Role[] = [
  "audit", "executive_producer", "accounts_team",
  "finance_controller", "ceo", "producer",
];

/**
 * Raises an ADVANCE-type Payment Requisition. Open to Accountant + Account's
 * Team (v4 follow-up). The chain selection is inline:
 *   - Accountant: only the Audit checkbox is editable; rest are locked ON.
 *   - Account's Team / Admin: every checkbox is editable.
 *
 * Two API calls back-to-back so create + raise feel atomic from the user's
 * point of view.
 */
export function AdvancePRDialog({ open, onClose, projectId, onRaised }: Props) {
  const { user } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const {
    register, handleSubmit, reset, formState: { errors },
  } = useForm<FormData>({
    defaultValues: { advance_amount: "", title: "", note: "" },
  });

  const isAccountant = user?.role === "accountant";
  // Choices the user sees — preparer's own role is never offered (they're step 0).
  const choiceRoles = useMemo(
    () => APPROVER_ROLES.filter((r) => r !== user?.role),
    [user?.role],
  );
  const [selectedRoles, setSelectedRoles] = useState<Set<Role>>(() => new Set(choiceRoles));

  useEffect(() => {
    if (open) {
      reset({ advance_amount: "", title: "", note: "" });
      setSelectedRoles(new Set(choiceRoles));
    }
  }, [open, reset, choiceRoles]);

  const toggleRole = (r: Role) => {
    if (isAccountant && r !== "audit") return; // locked for Accountant
    setSelectedRoles((prev) => {
      const next = new Set(prev);
      if (next.has(r)) next.delete(r); else next.add(r);
      return next;
    });
  };

  const picked = useMemo(
    () => choiceRoles.filter((r) => selectedRoles.has(r)),
    [choiceRoles, selectedRoles],
  );

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    try {
      const created = await api.post<PRResponse>(
        `/projects/${projectId}/payment-requisitions`,
        {
          pr_type: "advance",
          advance_amount: data.advance_amount,
          title: data.title.trim() || `Daily shoot advance`,
          note: data.note.trim() || null,
          approver_roles: picked,
        },
      );
      await api.post(`/payment-requisitions/${created.id}/raise`, {
        approver_roles: picked,
      });
      toast.success(`Advance PR-${created.pr_no} raised`);
      onClose();
      if (onRaised) {
        onRaised(created.id, created.pr_no);
      } else {
        const roleSeg = roleSegFor(user?.role);
        router.push(`/${roleSeg}/projects/${projectId}/pr/${created.id}`);
      }
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Could not raise advance PR");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Raise Daily Advance PR</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label className="text-[11px]" htmlFor="advance_amount">
              Amount (₹) <span className="text-danger">*</span>
            </Label>
            <Input
              id="advance_amount"
              type="number"
              step="0.01"
              min="0.01"
              className="h-9 text-[12px]"
              placeholder="e.g. 100000"
              {...register("advance_amount", { required: true, min: 0.01 })}
            />
            {errors.advance_amount && (
              <p className="text-danger text-[11px] mt-1">Amount must be greater than 0.</p>
            )}
          </div>

          <div>
            <Label className="text-[11px]" htmlFor="title">Title</Label>
            <Input
              id="title"
              className="h-9 text-[12px]"
              placeholder="Daily shoot advance — 5 Jun 2026"
              {...register("title")}
            />
          </div>

          <div>
            <Label className="text-[11px]" htmlFor="note">Note (optional)</Label>
            <Textarea
              id="note"
              className="text-[12px] min-h-20"
              placeholder="Context for Audit / Finance Controller — purpose, dates, schedule, etc."
              {...register("note")}
            />
          </div>

          {/* Chain picker — inline so the preparer commits to the chain at
              the same time as the rest of the PR data. */}
          <div>
            <Label className="text-[11px] block mb-1.5">Approval chain</Label>
            <div className="rounded-md border border-border divide-y divide-border">
              {choiceRoles.map((r) => {
                const checked = selectedRoles.has(r);
                const lockedForAccountant = isAccountant && r !== "audit";
                return (
                  <label
                    key={r}
                    className={`flex items-center gap-2.5 px-3 py-2 ${
                      lockedForAccountant ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:bg-accent/30"
                    }`}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleRole(r)}
                      disabled={lockedForAccountant || loading}
                    />
                    <span className="text-[12.5px] font-medium text-foreground flex-1">
                      {ROLE_LABELS[r] ?? r}
                    </span>
                    {lockedForAccountant && (
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Required
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {picked.length === 0 ? (
                <span className="text-warning font-medium">
                  No approvers — PR will be auto-approved on raise.
                </span>
              ) : (
                <>You ({ROLE_LABELS[user?.role ?? "accountant"]}) → {picked.map((r) => ROLE_LABELS[r]).join(" → ")}</>
              )}
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Raising…" : "Raise Advance"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
