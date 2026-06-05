"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
import { ROLE_LABELS, type Role } from "@/app/lib/constants";

// Canonical order of approver roles. Mirrors backend _ALL_APPROVER_ROLES so
// the "this PR will be approved by: A → B → ..." preview stays in chain order.
const APPROVER_ROLES: Role[] = [
  "audit",
  "executive_producer",
  "accounts_team",
  "finance_controller",
  "ceo",
  "producer",
];

interface Props {
  open: boolean;
  onClose: () => void;
  /** Drives which checkboxes the user can toggle. "accountant" → only Audit
   * is opt-out-able; everything else is mandatory and disabled. "accounts_team"
   * (or "admin") → every role is a free toggle. */
  preparerRole: "accountant" | "accounts_team" | "admin";
  /** Title rendered at the top of the dialog (e.g. "Raise PR" / "Raise Advance PR"). */
  title?: string;
  /** Confirm button label. */
  confirmLabel?: string;
  /** Called with the picked approver roles (excluding the preparer's own role)
   * when the user confirms. Empty list means a preparer-only chain (PR
   * auto-APPROVES on raise — only allowed for AT/admin). */
  onConfirm: (approverRoles: Role[]) => void;
  busy?: boolean;
}

/** Per-PR approval-chain selector (v4 follow-up).
 *
 * Accountant mode: a single editable checkbox for Audit. All other approver
 * steps are locked ON.
 * Account's Team / admin mode: every checkbox is editable. Picking zero
 * approvers is allowed (the PR will auto-APPROVE on raise). */
export function PRChainPickerDialog({
  open, onClose, preparerRole, title, confirmLabel,
  onConfirm, busy = false,
}: Props) {
  const isAccountant = preparerRole === "accountant";

  // Filter: the preparer's own role never appears as a choice (they're step 0).
  const choiceRoles = useMemo(
    () => APPROVER_ROLES.filter((r) => r !== preparerRole),
    [preparerRole],
  );

  // Default selection: every approver ON (matches today's canonical chain).
  const [selected, setSelected] = useState<Set<Role>>(() => new Set(choiceRoles));

  // Reset selection each time the dialog opens, so a previous run's choices
  // don't bleed into a fresh PR.
  useEffect(() => {
    if (open) setSelected(new Set(choiceRoles));
  }, [open, choiceRoles]);

  const toggle = (role: Role) => {
    if (isAccountant && role !== "audit") return; // locked for Accountant
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(role)) next.delete(role); else next.add(role);
      return next;
    });
  };

  const picked = useMemo(
    () => choiceRoles.filter((r) => selected.has(r)),
    [choiceRoles, selected],
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title ?? "Raise PR"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <p className="text-[12px] text-muted-foreground leading-snug">
            {isAccountant
              ? "Pick whether this PR needs an Audit step. The rest of the chain (EP → Account's Team → Finance Controller → CEO → Producer) always applies."
              : "Pick the approver roles for this PR. You can drop any role you don't need; an empty chain auto-approves the PR on raise."}
          </p>

          <div className="rounded-md border border-border divide-y divide-border">
            {choiceRoles.map((r) => {
              const checked = selected.has(r);
              const lockedForAccountant = isAccountant && r !== "audit";
              return (
                <label
                  key={r}
                  className={`flex items-center gap-3 px-3 py-2.5 ${
                    lockedForAccountant ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:bg-accent/30"
                  }`}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => toggle(r)}
                    disabled={lockedForAccountant || busy}
                  />
                  <span className="text-[13px] font-medium text-foreground flex-1">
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

          {/* Chain preview */}
          <div className="rounded-md bg-muted/40 px-3 py-2 text-[11.5px] text-muted-foreground">
            <span className="font-medium uppercase tracking-wider text-[10px] block mb-1">
              Approval chain
            </span>
            {picked.length === 0 ? (
              <span className="text-warning font-medium">
                You ({ROLE_LABELS[preparerRole]}) → <em>auto-approved on raise</em>
              </span>
            ) : (
              <span>
                You ({ROLE_LABELS[preparerRole]}) → {picked.map((r) => ROLE_LABELS[r]).join(" → ")}
              </span>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(picked)}
          >
            {busy ? "Raising…" : (confirmLabel ?? "Raise PR")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
