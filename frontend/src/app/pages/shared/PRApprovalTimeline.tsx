"use client";

import { Check, X, Clock, Loader2 } from "lucide-react";
import { ROLE_LABELS, type Role } from "@/app/lib/constants";
import { cn } from "@/app/components/ui/utils";

export interface PRApprovalStep {
  id: string;
  step_order: number;
  role: Role;
  // Lowercase values match the backend Pydantic serialization (PRStepStatus.value).
  status: "pending" | "approved" | "returned";
  approver_id?: string | null;
  approver_name?: string | null;
  decided_at?: string | null;
  note?: string | null;
}

interface Props {
  steps: PRApprovalStep[];
  /** When the PR is in IN_APPROVAL, highlight the current step. */
  currentStepRole?: Role | null;
  prStatus: "draft" | "in_approval" | "approved" | "partially_paid" | "paid" | "returned";
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function PRApprovalTimeline({ steps, currentStepRole, prStatus }: Props) {
  const ordered = [...steps].sort((a, b) => a.step_order - b.step_order);

  return (
    <div className="space-y-3">
      {prStatus === "in_approval" && currentStepRole && (
        <div
          className="rounded-md border px-3 py-2 text-[12px] font-medium"
          style={{
            backgroundColor: "var(--status-pending-bg)",
            color: "var(--status-pending-text)",
            borderColor: "color-mix(in srgb, var(--status-pending-text) 30%, transparent)",
          }}
        >
          <span className="opacity-80">Currently with:</span>{" "}
          {ROLE_LABELS[currentStepRole] ?? currentStepRole}
        </div>
      )}

      <ol className="relative space-y-3">
        {ordered.map((s, idx) => {
          const isCurrent =
            prStatus === "in_approval" &&
            s.status === "pending" &&
            s.role === currentStepRole;
          const isLast = idx === ordered.length - 1;
          return (
            <li key={s.id} className="relative flex gap-3">
              {!isLast && (
                <span
                  aria-hidden
                  className="absolute left-3 top-7 bottom-[-12px] w-px bg-border"
                />
              )}
              <StepIcon status={s.status} isCurrent={isCurrent} />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <p
                    className={cn(
                      "text-[12.5px] leading-tight",
                      isCurrent
                        ? "font-semibold text-foreground"
                        : "text-foreground font-medium",
                    )}
                  >
                    {s.step_order + 1}. {ROLE_LABELS[s.role] ?? s.role}
                  </p>
                  <StatusChip status={s.status} isCurrent={isCurrent} />
                </div>
                <p className="text-[11.5px] text-muted-foreground mt-0.5">
                  {s.status === "pending" && (
                    isCurrent ? "Pending — your action" : "Pending"
                  )}
                  {s.status === "approved" && (
                    <>
                      {s.approver_name ?? "—"}
                      {s.decided_at && (
                        <span className="text-muted-foreground/70"> · {fmtTime(s.decided_at)}</span>
                      )}
                    </>
                  )}
                  {s.status === "returned" && (
                    <>
                      Returned by {s.approver_name ?? "—"}
                      {s.decided_at && (
                        <span className="text-muted-foreground/70"> · {fmtTime(s.decided_at)}</span>
                      )}
                    </>
                  )}
                </p>
                {s.status === "returned" && s.note && (
                  <p className="mt-1 text-[11.5px] text-danger italic">
                    “{s.note}”
                  </p>
                )}
                {s.status === "approved" && s.note && (
                  <p className="mt-1 text-[11.5px] text-muted-foreground italic">
                    “{s.note}”
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepIcon({
  status, isCurrent,
}: { status: PRApprovalStep["status"]; isCurrent: boolean }) {
  if (status === "approved") {
    return (
      <span className="flex-shrink-0 mt-0.5 h-6 w-6 rounded-full bg-success/15 text-success flex items-center justify-center">
        <Check size={13} strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "returned") {
    return (
      <span className="flex-shrink-0 mt-0.5 h-6 w-6 rounded-full bg-danger/15 text-danger flex items-center justify-center">
        <X size={13} strokeWidth={2.5} />
      </span>
    );
  }
  // pending
  return (
    <span
      className={cn(
        "flex-shrink-0 mt-0.5 h-6 w-6 rounded-full flex items-center justify-center",
        isCurrent
          ? "bg-warning/15 text-warning ring-2 ring-warning/40"
          : "bg-muted text-muted-foreground",
      )}
    >
      {isCurrent ? (
        <Loader2 size={12} className="animate-spin" strokeWidth={2.5} />
      ) : (
        <Clock size={12} strokeWidth={2.5} />
      )}
    </span>
  );
}

function StatusChip({
  status, isCurrent,
}: { status: PRApprovalStep["status"]; isCurrent: boolean }) {
  const label =
    status === "approved" ? "Approved" :
    status === "returned" ? "Returned" :
    isCurrent ? "Awaiting" : "Pending";
  const cls =
    status === "approved" ? "bg-success/10 text-success" :
    status === "returned" ? "bg-danger/10 text-danger" :
    isCurrent ? "bg-warning/15 text-warning" :
    "bg-muted text-muted-foreground";
  return (
    <span className={cn("text-[10px] font-medium rounded px-1.5 py-0.5 uppercase tracking-wider", cls)}>
      {label}
    </span>
  );
}
