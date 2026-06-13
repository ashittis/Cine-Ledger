"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FileSpreadsheet, Inbox, IndianRupee, AlertCircle, Plus } from "lucide-react";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { useProjectStream } from "@/app/hooks/useProjectStream";
import { ROLE_LABELS, roleSegFor, type Role } from "@/app/lib/constants";
import { formatINR, formatDateTime, formatPrNumber } from "@/app/lib/formatters";
import { Card } from "@/app/components/ui/card";
import { Skeleton } from "@/app/components/ui/skeleton";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { cn } from "@/app/components/ui/utils";
import { AdvancePRDialog } from "@/app/pages/shared/AdvancePRDialog";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";

// Lowercase enum values match the backend Pydantic wire format (PRStatus.value).
type PRStatus = "draft" | "in_approval" | "approved" | "partially_paid" | "paid" | "returned";
type PRType = "vendor_payment" | "advance" | "fund_release" | "ho_expense";

interface PRListItem {
  id: string;
  pr_no: number;
  pr_type: PRType;
  status: PRStatus;
  title: string;
  prepared_by_name: string | null;
  total_amount: string;
  awaiting_role: Role | null;
  requires_my_action: boolean;
  raised_at: string | null;
  created_at: string;
}

interface Props {
  /** Optional project filter — when provided, the inbox is scoped to one project. */
  projectId?: string;
  title?: string;
  description?: string;
}

export function PRInbox({ projectId, title, description }: Props) {
  const { user } = useAuth();
  const [items, setItems] = useState<PRListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
      const data = await api.get<PRListItem[]>(`/payment-requisitions/inbox/me${qs}`, { fresh: true });
      setItems(data);
      setError(null);
    } catch (err) {
      const e = err as { message?: string };
      setError(e?.message || "Could not load inbox");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  useProjectStream(
    projectId,
    "requisitions",
    () => load(),
    { enabled: !!projectId },
  );

  const roleSeg = roleSegFor(user?.role);
  const detailHref = (prId: string) =>
    projectId
      ? `/${roleSeg}/projects/${projectId}/pr/${prId}`
      : `/${roleSeg}/pr/${prId}`;

  // Split into the two visual groups. Action-needed rows surface first;
  // in-progress rows form the rest of the shared activity ledger.
  const { actionItems, inProgressItems } = useMemo(() => {
    const action: PRListItem[] = [];
    const progress: PRListItem[] = [];
    for (const pr of items) {
      (pr.requires_my_action ? action : progress).push(pr);
    }
    return { actionItems: action, inProgressItems: progress };
  }, [items]);

  const totalValue = useMemo(
    () => items.reduce((sum, pr) => sum + Number(pr.total_amount ?? 0), 0),
    [items],
  );

  const inferredTitle = title ?? "PR Inbox";
  const inferredDesc =
    description ??
    "Every active PR on your projects — action-needed rows surface first.";

  // v4 follow-up: Account's Team can raise ADVANCE PRs from here. Hidden in
  // cross-project mode (no projectId) — they need a project context.
  const canRaisePR =
    !!projectId &&
    (user?.role === "accounts_team" || user?.role === "admin");
  const [raiseOpen, setRaiseOpen] = useState(false);

  return (
    <div className="flex flex-col h-full">
      {/* Project context header when the inbox is scoped to one project — gives
          the project breadcrumb/back-link and keeps the project sidebar. */}
      {projectId && (
        <ProjectWorkspaceHeader projectId={projectId} backHref={`/${roleSeg}`} />
      )}
      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {/* Title row */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Inbox size={18} className="text-muted-foreground" />
              {inferredTitle}
            </h1>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{inferredDesc}</p>
          </div>
          {canRaisePR && (
            <Button
              size="sm"
              className="gap-1.5 flex-shrink-0"
              onClick={() => setRaiseOpen(true)}
              title="Create a new Payment Requisition for this project"
            >
              <Plus size={14} /> Raise PR
            </Button>
          )}
        </div>

        {/* Summary tile — action-needed count + total active value (matches the
            sidebar badge semantic on the left, the wider activity ledger on the right). */}
        {!loading && !error && items.length > 0 && (
          <Card className="p-0 overflow-hidden">
            <div className="grid grid-cols-3 divide-x divide-border">
              <div className="p-5">
                <p className="text-[10.5px] uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <AlertCircle size={11} /> Action needed
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <p
                    className={cn(
                      "text-3xl font-semibold tabular-nums leading-none",
                      actionItems.length > 0 && "text-warning",
                    )}
                  >
                    {actionItems.length}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    PR{actionItems.length === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
              <div className="p-5">
                <p className="text-[10.5px] uppercase tracking-wider text-muted-foreground">
                  All active
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <p className="text-3xl font-semibold tabular-nums leading-none text-foreground">
                    {items.length}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    PR{items.length === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
              <div className="p-5">
                <p className="text-[10.5px] uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <IndianRupee size={11} /> Total value
                </p>
                <p className="mt-1 text-3xl font-semibold tabular-nums leading-none">
                  {formatINR(totalValue)}
                </p>
              </div>
            </div>
          </Card>
        )}

        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : error ? (
          <Card className="p-6 text-center">
            <p className="text-danger text-sm">{error}</p>
          </Card>
        ) : items.length === 0 ? (
          <Card className="p-10 text-center">
            <FileSpreadsheet size={36} className="mx-auto text-muted-foreground/40" />
            <p className="mt-4 text-[14px] font-medium text-foreground">
              No active PRs
            </p>
            <p className="mt-1 text-[12px] text-muted-foreground">
              New PRs on your projects will appear here.
            </p>
          </Card>
        ) : (
          <div className="space-y-5">
            {actionItems.length > 0 && (
              <PRGroup
                heading="Action needed"
                count={actionItems.length}
                tone="warning"
                items={actionItems}
                detailHref={detailHref}
              />
            )}
            {inProgressItems.length > 0 && (
              <PRGroup
                heading="In progress"
                count={inProgressItems.length}
                tone="muted"
                items={inProgressItems}
                detailHref={detailHref}
              />
            )}
          </div>
        )}
      </div>

      {/* Raise-PR dialog — for Account's Team / admin in an in-project inbox.
          Reuses AdvancePRDialog, which now carries the chain picker inline. */}
      {canRaisePR && projectId && (
        <AdvancePRDialog
          open={raiseOpen}
          onClose={() => setRaiseOpen(false)}
          projectId={projectId}
          onRaised={() => {
            setRaiseOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function PRGroup({
  heading, count, tone, items, detailHref,
}: {
  heading: string;
  count: number;
  tone: "warning" | "muted";
  items: PRListItem[];
  detailHref: (prId: string) => string;
}) {
  return (
    <div>
      <p
        className={cn(
          "text-[10.5px] font-medium uppercase tracking-[0.08em] mb-2 px-1 flex items-center gap-2",
          tone === "warning" ? "text-warning" : "text-muted-foreground",
        )}
      >
        {heading} <span className="text-foreground/40">·</span> <span className="tabular-nums">{count}</span>
      </p>
      <div className="space-y-2">
        {items.map((pr) => (
          <PRRow key={pr.id} pr={pr} detailHref={detailHref} />
        ))}
      </div>
    </div>
  );
}

function PRRow({
  pr, detailHref,
}: {
  pr: PRListItem;
  detailHref: (prId: string) => string;
}) {
  const action = pr.requires_my_action;
  // "Currently with" annotation — show for every in-flight status so the
  // viewer always knows who holds the PR.
  const currentlyWith =
    pr.status === "in_approval" && pr.awaiting_role
      ? `Currently with: ${ROLE_LABELS[pr.awaiting_role] ?? pr.awaiting_role}`
      : pr.status === "approved"
        ? "Awaiting acknowledgement from Account's Team"
        : pr.status === "returned"
          ? "Returned to preparer"
          : null;

  return (
    <Link href={detailHref(pr.id)} className="block">
      <Card
        className={cn(
          "p-5 cursor-pointer transition-colors hover:bg-accent/30",
          action && "border-l-2 border-l-warning",
        )}
      >
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-semibold text-[15px] text-foreground tabular-nums">
                {formatPrNumber(pr.pr_no)}
              </p>
              <PRStatusBadge status={pr.status} />
              {pr.pr_type === "advance" && (
                <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                  Advance
                </Badge>
              )}
              {pr.pr_type === "fund_release" && (
                <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                  Fund Release
                </Badge>
              )}
              {pr.pr_type === "ho_expense" && (
                <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                  H/O Expense
                </Badge>
              )}
              {action && <ActionNeededChip />}
            </div>
            {pr.title && (
              <p className="mt-1.5 text-[13px] text-foreground/90 truncate" title={pr.title}>
                {pr.title}
              </p>
            )}
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              {currentlyWith && (
                <span
                  className="font-medium"
                  style={{ color: action ? "var(--warning)" : "var(--muted-foreground)" }}
                >
                  {currentlyWith}
                </span>
              )}
              {currentlyWith && <span className="mx-1.5">·</span>}
              Prepared by {pr.prepared_by_name ?? "—"}
              {pr.raised_at && <> · raised {formatDateTime(pr.raised_at)}</>}
            </p>
          </div>
          <div className="text-right flex-shrink-0">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Total
            </p>
            <p className="text-[16px] font-semibold tabular-nums">
              {formatINR(pr.total_amount)}
            </p>
          </div>
        </div>
      </Card>
    </Link>
  );
}

function ActionNeededChip() {
  return (
    <span
      className="inline-flex items-center gap-1 px-2 h-5 rounded text-[10px] font-semibold uppercase tracking-wider"
      style={{
        backgroundColor: "var(--status-pending-bg)",
        color: "var(--status-pending-text)",
      }}
    >
      <AlertCircle size={10} strokeWidth={2.5} /> Action needed
    </span>
  );
}

/** Status pill — uses --status-* CSS variables defined in styles/theme.css
 * (same pattern as components/shared/StatusBadge.tsx). */
function PRStatusBadge({ status }: { status: PRStatus }) {
  const map: Record<PRStatus, { label: string; bg: string; fg: string }> = {
    draft:       { label: "Draft",       bg: "var(--muted)",                  fg: "var(--muted-foreground)" },
    in_approval: { label: "In Approval", bg: "var(--status-pending-bg)",      fg: "var(--status-pending-text)" },
    approved:    { label: "Approved",    bg: "var(--status-approved-bg)",     fg: "var(--status-approved-text)" },
    partially_paid: { label: "Partially Paid", bg: "var(--status-pending-bg)", fg: "var(--status-pending-text)" },
    paid:        { label: "Paid",        bg: "var(--status-released-bg)",     fg: "var(--status-released-text)" },
    returned:    { label: "Returned",    bg: "var(--status-flagged-bg)",      fg: "var(--status-flagged-text)" },
  };
  const m = map[status] ?? { label: String(status), bg: "var(--muted)", fg: "var(--muted-foreground)" };
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 h-5 rounded text-[10.5px] font-medium uppercase tracking-wider"
      style={{ backgroundColor: m.bg, color: m.fg }}
    >
      <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-current" />
      {m.label}
    </span>
  );
}
