"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, CheckCircle2, RotateCcw, CircleDollarSign, Send, Download, MessageSquare } from "lucide-react";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { useProjectStream } from "@/app/hooks/useProjectStream";
import { ROLE_LABELS, PAYMENT_MODES, type Role } from "@/app/lib/constants";
import {
  formatINR, formatDate, formatDateTime, formatPrNumber,
} from "@/app/lib/formatters";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { Card } from "@/app/components/ui/card";
import { Skeleton } from "@/app/components/ui/skeleton";
import { Badge } from "@/app/components/ui/badge";
import { cn } from "@/app/components/ui/utils";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/app/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/app/components/ui/select";
import { Dialog, DialogContent, DialogTitle } from "@/app/components/ui/dialog";
import { DocumentViewer } from "@/app/components/shared/DocumentViewer";
import { toast } from "sonner";
import { PRApprovalTimeline, type PRApprovalStep } from "./PRApprovalTimeline";
import { PRReturnDialog } from "./PRReturnDialog";
import { PRMarkPaidDialog } from "./PRMarkPaidDialog";
import { PRReleaseDialog } from "./PRReleaseDialog";
import { PRRecallDialog } from "./PRRecallDialog";
import { SpreadsheetEntryGrid } from "@/app/pages/accountant/SpreadsheetEntryGrid";

// String-enum values from the backend arrive lowercase (Pydantic uses
// PyEnum.value, not name). Match those values here.
type PRStatus = "draft" | "in_approval" | "approved" | "partially_paid" | "paid" | "returned";
type PRType = "vendor_payment" | "advance" | "fund_release" | "ho_expense";

/** Human labels for the document doc_type values used on the Documents chips. */
const DOC_LABELS: Record<string, string> = {
  bill_copy: "Bill Copy",
  agreement_copy: "Agreement Copy",
  aadhar_gst_copy: "Aadhar/GST Copy",
  other: "Document",
};

interface PRLineItem {
  id: string;
  entry_number: number;
  entry_date: string;
  vendor_name: string;
  head_of_expense: string | null;
  sub_head_of_expense: string | null;
  description: string;
  department: string | null;
  total_bill_amount: string;
  advance_paid: string;
  amount_to_be_paid: string;
  gst_amount: string;
  tds_amount: string;
  net_payable: string;
  released_amount: string;
  release_pending: string;
  payment_mode: string;
  documents?: { id: string; doc_type: string; file_name: string }[];
}

interface PRDetailData {
  id: string;
  project_id: string;
  pr_no: number;
  pr_type: PRType;
  status: PRStatus;
  prepared_by_id: string;
  prepared_by_name: string | null;
  advance_holder_id: string | null;
  advance_holder_name: string | null;
  // FUND_RELEASE detail (null for other types).
  release_direction: "release" | "return" | null;
  release_mode: string | null;
  release_reference_no: string | null;
  release_date: string | null;
  title: string;
  note: string | null;
  producer_note: string | null;
  raised_at: string | null;
  approved_at: string | null;
  paid_at: string | null;
  paid_by_name: string | null;
  created_at: string;
  updated_at: string;
  total_amount: string;
  awaiting_role: Role | null;
  steps: PRApprovalStep[];
  line_items: PRLineItem[];
}

interface Props {
  prId: string;
  /** URL to navigate back to (e.g. the inbox). */
  backHref: string;
  backLabel?: string;
}

export function PRDetail({ prId, backHref, backLabel = "Back" }: Props) {
  const { user } = useAuth();
  const router = useRouter();
  const [pr, setPr] = useState<PRDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [paidOpen, setPaidOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [recallOpen, setRecallOpen] = useState(false);
  // Document being previewed in the in-app viewer modal.
  const [viewDocId, setViewDocId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.get<PRDetailData>(`/payment-requisitions/${prId}`, { fresh: true });
      setPr(data);
      setError(null);
    } catch (err) {
      const e = err as { message?: string };
      setError(e?.message || "Could not load PR");
    } finally {
      setLoading(false);
    }
  }, [prId]);

  useEffect(() => {
    load();
  }, [load]);

  useProjectStream(
    pr?.project_id,
    "requisitions",
    (ev) => {
      const id = (ev.row as { id?: string } | undefined)?.id;
      if (id === prId) load();
    },
    { enabled: !!pr?.project_id },
  );

  const isPreparer = !!user && pr?.prepared_by_id === user.id;
  const isCurrentStepRole = !!user && pr?.awaiting_role === user.role;
  const isATorAdmin = user?.role === "accounts_team" || user?.role === "admin";
  const canApprove = !!pr && pr.status === "in_approval" && isCurrentStepRole;
  // Vendor-payment PRs are released in installments via the release dialog;
  // advance / fund-release / HO PRs have no line items, so they keep the
  // simple "mark paid" flow.
  const hasLineItems = !!pr && pr.pr_type === "vendor_payment";
  const canRelease =
    !!pr && (pr.status === "approved" || pr.status === "partially_paid") &&
    isATorAdmin && hasLineItems;
  const canMarkPaid =
    !!pr && (pr.status === "approved" || pr.status === "partially_paid") &&
    isATorAdmin && !hasLineItems;
  const canRaise = !!pr && isPreparer && pr.status === "draft";
  const canReraise = !!pr && isPreparer && pr.status === "returned";

  // Line-item edit / detach is allowed when the PR is editable (DRAFT or
  // RETURNED) AND the viewer is the preparer or an Account's Team user.
  const canEditLineItems =
    !!pr &&
    (isPreparer || isATorAdmin) &&
    (pr.status === "draft" || pr.status === "returned");

  // Advance + H/O expense PRs have no line items — the preparer edits
  // amount/title/note inline while the PR is editable (DRAFT or RETURNED).
  const canEditAdvance =
    !!pr &&
    (pr.pr_type === "advance" || pr.pr_type === "ho_expense") &&
    isPreparer &&
    (pr.status === "draft" || pr.status === "returned");

  // Fund-release PRs (raised by Account's Team) carry no vendor line items —
  // the preparer edits the amount/recipient/details inline while editable.
  const canEditFundRelease =
    !!pr &&
    pr.pr_type === "fund_release" &&
    isPreparer &&
    (pr.status === "draft" || pr.status === "returned");

  // Recall (pull back to RETURNED) is available to preparer + Account's
  // Team on any non-DRAFT non-PAID state. PR-in-RETURNED is already with
  // the preparer; the recall button is hidden in that case to avoid noise.
  // Recall is allowed only up to (and including) the CEO step — once the CEO
  // has approved, the PR is locked from being pulled back to edit.
  const ceoApproved =
    !!pr && pr.steps.some((s) => s.role === "ceo" && s.status === "approved");
  const canRecall =
    !!pr &&
    (isPreparer || isATorAdmin) &&
    (pr.status === "in_approval" || pr.status === "approved") &&
    !ceoApproved;

  const onApprove = async () => {
    if (!pr) return;
    setBusy(true);
    try {
      await api.post(`/payment-requisitions/${pr.id}/approve`, {});
      toast.success(`PR-${pr.pr_no} approved`);
      await load();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Approve failed");
    } finally {
      setBusy(false);
    }
  };

  const onRaise = async () => {
    if (!pr) return;
    setBusy(true);
    try {
      await api.post(`/payment-requisitions/${pr.id}/raise`, {});
      toast.success(`PR-${pr.pr_no} raised`);
      await load();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Raise failed");
    } finally {
      setBusy(false);
    }
  };

  const onDownload = async () => {
    if (!pr) return;
    setBusy(true);
    try {
      const filename = `PR-${String(pr.pr_no).padStart(3, "0")}.xlsx`;
      await api.download(`/payment-requisitions/${pr.id}/export`, filename);
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Download failed");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col h-full overflow-y-auto">
        <div className="p-6 space-y-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    );
  }

  if (error || !pr) {
    return (
      <div className="flex flex-col h-full overflow-y-auto">
        <div className="p-6">
          <Link href={backHref} className="text-[12px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ChevronLeft size={14} /> {backLabel}
          </Link>
          <p className="mt-4 text-danger text-sm">{error || "PR not found"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <div className="p-6 space-y-5">
        {/* Back link */}
        <Link
          href={backHref}
          className="text-[12px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1 w-fit"
        >
          <ChevronLeft size={14} /> {backLabel}
        </Link>

        {/* Single-column stack: header → line-items grid → action bar → chain.
            Gives the spreadsheet grid the full viewport width so the rightmost
            columns (CGST/SGST/IGST/banking/docs) don't horizontal-scroll. */}

            {/* Header card — three regions inline on lg+: identity · meta strip · total */}
            <Card className="overflow-hidden">
              <div className="p-5 flex items-start gap-6 flex-wrap lg:flex-nowrap">
                {/* Identity */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                      {formatPrNumber(pr.pr_no)}
                    </h1>
                    <PRStatusBadge status={pr.status} />
                    <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                      {pr.pr_type === "advance" ? "Advance"
                        : pr.pr_type === "fund_release" ? "Fund Release"
                        : pr.pr_type === "ho_expense" ? "H/O Expense"
                        : "Vendor Payment"}
                    </Badge>
                  </div>
                  {pr.title && (
                    <p className="mt-2 text-[13.5px] text-foreground/90 leading-snug">{pr.title}</p>
                  )}
                  {pr.note && (
                    <p className="mt-1 text-[12px] text-muted-foreground">{pr.note}</p>
                  )}
                  {pr.producer_note && (
                    <div className="mt-2 flex items-start gap-1.5 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                      <MessageSquare size={12} strokeWidth={1.5} className="text-amber-600 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-600 mb-0.5">Producer&apos;s Note</p>
                        <p className="text-[12px] text-amber-900 italic">{pr.producer_note}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Total + Download */}
                <div className="text-right flex-shrink-0">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">
                    Total
                  </p>
                  <p className="text-3xl font-semibold tabular-nums leading-none mt-1">
                    {formatINR(pr.total_amount)}
                  </p>
                  {pr.status !== "draft" && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3 gap-1.5"
                      disabled={busy}
                      onClick={onDownload}
                    >
                      <Download size={13} /> Download XLSX
                    </Button>
                  )}
                  {canRecall && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2 gap-1.5 text-danger border-danger/40 hover:bg-danger/10 hover:text-danger"
                      disabled={busy}
                      onClick={() => setRecallOpen(true)}
                      title="Pull this PR back to fix a mistake — chain restarts on re-raise"
                    >
                      <RotateCcw size={13} /> Recall to edit
                    </Button>
                  )}
                </div>
              </div>

              {/* Metadata strip — light band so it reads as a separate region */}
              <div className="px-5 py-3 bg-muted/30 border-t border-border grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-2 text-[12px]">
                <KV label="Prepared by" value={pr.prepared_by_name ?? "—"} />
                <KV label="Created" value={formatDate(pr.created_at)} />
                <KV label="Raised" value={pr.raised_at ? formatDateTime(pr.raised_at) : "—"} />
                <KV label="Line items" value={String(pr.line_items.length)} />
                {(pr.status === "approved" || pr.status === "paid") && (
                  <KV label="Approved" value={pr.approved_at ? formatDateTime(pr.approved_at) : "—"} />
                )}
                {pr.status === "paid" && (
                  <>
                    <KV label="Paid" value={pr.paid_at ? formatDateTime(pr.paid_at) : "—"} />
                    <KV label="Paid by" value={pr.paid_by_name ?? "—"} />
                  </>
                )}
              </div>
            </Card>

            {/* Line items — denser 6-column layout, no horizontal scroll for ≤10 items */}
            <Card className="p-0 overflow-hidden">
              <div className="px-5 py-4 border-b border-border flex items-baseline justify-between gap-4 flex-wrap">
                <h2 className="text-[15px] font-semibold text-foreground">
                  {pr.pr_type === "fund_release" ? "Fund Release" : "Line Items"}
                  {pr.pr_type !== "fund_release" && (
                    <span className="ml-2 text-[12px] font-normal text-muted-foreground">
                      {pr.line_items.length} entr{pr.line_items.length === 1 ? "y" : "ies"}
                    </span>
                  )}
                </h2>
                <p className="text-[13px] tabular-nums">
                  <span className="text-muted-foreground">Total · </span>
                  <span className="font-semibold text-foreground">{formatINR(pr.total_amount)}</span>
                </p>
              </div>
              {pr.pr_type === "fund_release" ? (
                canEditFundRelease ? (
                  <FundReleasePREdit pr={pr} onSaved={load} />
                ) : (
                  <FundReleaseSummary pr={pr} />
                )
              ) : pr.line_items.length === 0 ? (
                canEditAdvance ? (
                  <AdvancePREdit pr={pr} onSaved={load} />
                ) : (
                  <p className="px-5 py-10 text-center text-[13px] text-muted-foreground">
                    {pr.pr_type === "advance"
                      ? "Advance PRs don't carry vendor line items."
                      : pr.pr_type === "ho_expense"
                      ? "H/O expense PRs don't carry vendor line items — expenses are noted on the H/O Cash Ledger after the amount is received."
                      : "No line items attached yet."}
                  </p>
                )
              ) : canEditLineItems ? (
                // Inline spreadsheet — DRAFT / RETURNED + (preparer | AT | admin).
                // Scoped to this PR's line items only (entryIds); Save All
                // PATCHes dirty rows and skips the auto-stamp call.
                <div className="px-2 pb-2">
                  <SpreadsheetEntryGrid
                    projectId={pr.project_id}
                    selectedDate={pr.line_items[0]?.entry_date ?? new Date().toISOString().slice(0, 10)}
                    entryIds={pr.line_items.map((li) => li.id)}
                    skipStamp
                    hideAddRow
                    onSaved={() => load()}
                  />
                </div>
              ) : (
                // Compact read-only table for IN_APPROVAL / APPROVED / PAID.
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-[10.5px] uppercase tracking-wider w-12">#</TableHead>
                      <TableHead className="text-[10.5px] uppercase tracking-wider">Vendor</TableHead>
                      <TableHead className="text-[10.5px] uppercase tracking-wider">Category</TableHead>
                      <TableHead className="text-[10.5px] uppercase tracking-wider">Description</TableHead>
                      <TableHead className="text-[10.5px] uppercase tracking-wider">Documents</TableHead>
                      <TableHead className="text-[10.5px] uppercase tracking-wider text-right">Components</TableHead>
                      <TableHead className="text-[10.5px] uppercase tracking-wider text-right border-l border-border">
                        Net Payable
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pr.line_items.map((li) => {
                      const gst = Number(li.gst_amount);
                      const tds = Number(li.tds_amount);
                      return (
                        <TableRow key={li.id} className="hover:bg-accent/30">
                          {/* # + date stacked */}
                          <TableCell className="py-3.5 align-top">
                            <div className="text-[13px] font-medium tabular-nums">{li.entry_number}</div>
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {formatDate(li.entry_date)}
                            </div>
                          </TableCell>
                          {/* Vendor + payment-mode chip */}
                          <TableCell className="py-3.5 align-top">
                            <div className="text-[13px] font-medium text-foreground leading-tight">
                              {li.vendor_name}
                            </div>
                            <div className="mt-1">
                              <ModeChip mode={li.payment_mode} />
                            </div>
                          </TableCell>
                          {/* Head / Sub-Head + department */}
                          <TableCell className="py-3.5 align-top">
                            <div className="text-[13px] text-foreground">{li.head_of_expense ?? "—"}</div>
                            {li.sub_head_of_expense && (
                              <div className="text-[11.5px] text-muted-foreground mt-0.5">
                                {li.sub_head_of_expense}
                                {li.department && <span> · {li.department}</span>}
                              </div>
                            )}
                          </TableCell>
                          {/* Description (2-line clamp) */}
                          <TableCell className="py-3.5 align-top max-w-[280px]">
                            <p
                              className="text-[13px] text-foreground leading-snug line-clamp-2"
                              title={li.description}
                            >
                              {li.description}
                            </p>
                          </TableCell>
                          {/* Documents — clickable view/download chips */}
                          <TableCell className="py-3.5 align-top">
                            {li.documents && li.documents.length > 0 ? (
                              <div className="flex flex-col gap-1 items-start">
                                {li.documents.map((d) => (
                                  <button
                                    key={d.id}
                                    type="button"
                                    onClick={() => setViewDocId(d.id)}
                                    className="text-[11.5px] text-emerald-700 hover:underline font-medium"
                                    title={d.file_name}
                                  >
                                    {DOC_LABELS[d.doc_type] ?? "Document"}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground/50 text-[12px]">—</span>
                            )}
                          </TableCell>
                          {/* Components: Total Bill primary, GST/TDS secondary */}
                          <TableCell className="py-3.5 align-top text-right">
                            <div className="text-[13px] tabular-nums text-foreground">
                              {formatINR(li.total_bill_amount)}
                            </div>
                            {(gst > 0 || tds > 0) && (
                              <div className="text-[11px] text-muted-foreground tabular-nums mt-0.5 space-x-2">
                                {gst > 0 && <span>+{formatINR(gst)}<span className="ml-0.5 uppercase tracking-wider text-[9.5px]"> gst</span></span>}
                                {tds > 0 && <span>−{formatINR(tds)}<span className="ml-0.5 uppercase tracking-wider text-[9.5px]"> tds</span></span>}
                              </div>
                            )}
                          </TableCell>
                          {/* Net Payable — visual anchor, with release progress */}
                          <TableCell className="py-3.5 align-top text-right border-l border-border">
                            <div className="text-[15px] font-semibold tabular-nums text-foreground">
                              {formatINR(li.net_payable)}
                            </div>
                            {Number(li.released_amount) > 0 && Number(li.release_pending) > 0 && (
                              <div className="text-[11px] tabular-nums mt-0.5 space-x-2">
                                <span className="text-emerald-700">{formatINR(li.released_amount)}<span className="ml-0.5 uppercase tracking-wider text-[9.5px]"> released</span></span>
                                <span className="text-amber-700">{formatINR(li.release_pending)}<span className="ml-0.5 uppercase tracking-wider text-[9.5px]"> pending</span></span>
                              </div>
                            )}
                            {Number(li.release_pending) <= 0 && Number(li.released_amount) > 0 && (
                              <div className="text-[10.5px] uppercase tracking-wider text-emerald-700 mt-0.5">released</div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {/* Totals row */}
                    <TableRow className="bg-muted/40 border-t-2 border-border hover:bg-muted/40">
                      <TableCell
                        colSpan={6}
                        className="py-3.5 text-right text-[11px] uppercase tracking-wider text-muted-foreground font-medium"
                      >
                        Total Net Payable
                      </TableCell>
                      <TableCell className="py-3.5 text-right text-[16px] tabular-nums font-bold border-l border-border">
                        {formatINR(pr.total_amount)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              )}
            </Card>

            {/* Action bar — sticky to bottom of main column. Uses semantic tokens. */}
            {(canApprove || canMarkPaid || canRelease || canRaise || canReraise) && (
              <Card
                className={cn(
                  "sticky bottom-4 z-20 p-5 shadow-lg border-2",
                  canApprove ? "border-warning/40 bg-warning/5" :
                  (canMarkPaid || canRelease) ? "border-success/40 bg-success/5" :
                  "border-border",
                )}
              >
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex-1 min-w-[240px]">
                    {canApprove && (
                      <>
                        <p className="text-[15px] font-semibold text-foreground">
                          Approve PR-{pr.pr_no} · {formatINR(pr.total_amount)}
                        </p>
                        <p className="text-[12.5px] text-muted-foreground mt-0.5">
                          You're signing off as <strong>{ROLE_LABELS[user!.role]}</strong>. Return with a reason if anything looks off.
                        </p>
                      </>
                    )}
                    {canMarkPaid && (
                      <>
                        <p className="text-[15px] font-semibold text-foreground">
                          Acknowledge & mark PR-{pr.pr_no} paid · {formatINR(pr.total_amount)}
                        </p>
                        <p className="text-[12.5px] text-muted-foreground mt-0.5">
                          Fully approved — Account&apos;s Team acknowledgement closes the PR
                          and locks the line items.
                        </p>
                      </>
                    )}
                    {canRelease && (
                      <>
                        <p className="text-[15px] font-semibold text-foreground">
                          Release payment — PR-{pr.pr_no}
                          {pr.status === "partially_paid" && " · partially paid"}
                        </p>
                        <p className="text-[12.5px] text-muted-foreground mt-0.5">
                          Release the full amount or pay vendors in installments. The PR
                          stays in the inbox until every line is fully released.
                        </p>
                      </>
                    )}
                    {canRaise && (
                      <>
                        <p className="text-[15px] font-semibold text-foreground">
                          Send PR-{pr.pr_no} for approval
                        </p>
                        <p className="text-[12.5px] text-muted-foreground mt-0.5">
                          Raising starts the 7-step chain at Audit.
                        </p>
                      </>
                    )}
                    {canReraise && (
                      <>
                        <p className="text-[15px] font-semibold text-foreground">
                          Re-raise PR-{pr.pr_no}
                        </p>
                        <p className="text-[12.5px] text-muted-foreground mt-0.5">
                          Returned by a reviewer. Re-raise once the issue is fixed.
                        </p>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {canApprove && (
                      <>
                        <Button
                          variant="outline"
                          size="lg"
                          className="text-danger border-danger/40 hover:bg-danger/10 hover:text-danger gap-2"
                          disabled={busy}
                          onClick={() => setReturnOpen(true)}
                        >
                          <RotateCcw size={16} /> Return
                        </Button>
                        <Button
                          size="lg"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2 px-8 shadow-sm"
                          disabled={busy}
                          onClick={onApprove}
                        >
                          <CheckCircle2 size={18} /> Approve
                        </Button>
                      </>
                    )}
                    {canMarkPaid && (
                      <Button
                        size="lg"
                        className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2 px-8 shadow-sm"
                        disabled={busy}
                        onClick={() => setPaidOpen(true)}
                      >
                        <CircleDollarSign size={18} /> Mark Paid
                      </Button>
                    )}
                    {canRelease && (
                      <Button
                        size="lg"
                        className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2 px-8 shadow-sm"
                        disabled={busy}
                        onClick={() => setReleaseOpen(true)}
                      >
                        <CircleDollarSign size={18} /> Release Payment
                      </Button>
                    )}
                    {(canRaise || canReraise) && (
                      <Button size="lg" className="gap-2 px-6" disabled={busy} onClick={onRaise}>
                        <Send size={16} /> {canReraise ? "Re-raise" : "Raise"}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            )}

            {/* Approval Chain — below the spreadsheet, full width, vertical
                hierarchy of the 7 steps. The audit trail / context lands at
                the bottom; the action surface above stays the focus. */}
            <Card className="p-5">
              <h2 className="text-[13px] font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                Approval Chain
              </h2>
              <PRApprovalTimeline
                steps={pr.steps}
                currentStepRole={pr.awaiting_role}
                prStatus={pr.status}
              />
            </Card>

        {/* Dialogs */}
        <PRReturnDialog
          open={returnOpen}
          onClose={() => setReturnOpen(false)}
          prId={pr.id}
          prNo={pr.pr_no}
          onReturned={() => {
            setReturnOpen(false);
            router.push(backHref);
          }}
        />
        <PRMarkPaidDialog
          open={paidOpen}
          onClose={() => setPaidOpen(false)}
          prId={pr.id}
          prNo={pr.pr_no}
          onPaid={() => {
            setPaidOpen(false);
            router.push(backHref);
          }}
        />
        <PRReleaseDialog
          open={releaseOpen}
          onClose={() => setReleaseOpen(false)}
          prId={pr.id}
          prNo={pr.pr_no}
          lines={pr.line_items.map((li) => ({
            id: li.id,
            vendor_name: li.vendor_name,
            amount_to_be_paid: li.amount_to_be_paid,
            released_amount: li.released_amount,
            release_pending: li.release_pending,
          }))}
          onReleased={() => {
            setReleaseOpen(false);
            void load();
          }}
        />
        <PRRecallDialog
          open={recallOpen}
          onClose={() => setRecallOpen(false)}
          prId={pr.id}
          prNo={pr.pr_no}
          prStatus={pr.status === "in_approval" || pr.status === "approved" || pr.status === "returned"
            ? pr.status
            : "in_approval"}
          onRecalled={() => {
            setRecallOpen(false);
            load();
          }}
        />

        {/* In-app document preview (view + download). */}
        <Dialog open={!!viewDocId} onOpenChange={(v) => !v && setViewDocId(null)}>
          <DialogContent aria-describedby={undefined} className="sm:max-w-[820px] h-[80vh] p-0 gap-0 flex flex-col overflow-hidden">
            <DialogTitle className="sr-only">Document preview</DialogTitle>
            {viewDocId && <DocumentViewer docId={viewDocId} />}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

/** Inline editor for a recalled / draft ADVANCE PR (amount + title + note).
 * Advance PRs have no line items, so this replaces the spreadsheet edit path. */
function AdvancePREdit({ pr, onSaved }: { pr: PRDetailData; onSaved: () => void }) {
  const [amount, setAmount] = useState(String(pr.total_amount ?? ""));
  const [title, setTitle] = useState(pr.title ?? "");
  const [note, setNote] = useState(pr.note ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) {
      toast.error("Advance amount must be greater than 0");
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/payment-requisitions/${pr.id}`, {
        advance_amount: amt,
        title,
        note: note || null,
      });
      toast.success("Advance PR updated");
      onSaved();
    } catch (err) {
      toast.error((err as { message?: string })?.message || "Update failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="px-5 py-5 space-y-4 max-w-xl">
      <p className="text-[12px] text-muted-foreground">
        Advance PRs carry no vendor line items — edit the amount and details below, then re-raise.
      </p>
      <div>
        <Label className="text-[11px]" htmlFor="adv_amount">Advance amount (₹)</Label>
        <Input id="adv_amount" type="number" step="0.01" className="h-9 text-[13px]"
          value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
      </div>
      <div>
        <Label className="text-[11px]" htmlFor="adv_title">Title</Label>
        <Input id="adv_title" className="h-9 text-[13px]"
          value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Daily shoot advance" />
      </div>
      <div>
        <Label className="text-[11px]" htmlFor="adv_note">Note</Label>
        <Textarea id="adv_note" className="text-[13px] min-h-20"
          value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </div>
      <Button size="sm" onClick={save} disabled={saving}>
        {saving ? "Saving…" : "Save changes"}
      </Button>
    </div>
  );
}

const MODE_LABEL = (v: string | null): string =>
  PAYMENT_MODES.find((m) => m.value === v)?.label ?? (v ?? "—");
const DIR_LABEL = (v: string | null): string =>
  v === "return" ? "Return (Cashier → HO)" : "Release (HO → Cashier)";

/** Read-only fund-release summary — shown to the approving Accountant and on
 * non-editable states. */
function FundReleaseSummary({ pr }: { pr: PRDetailData }) {
  return (
    <div className="px-5 py-5 grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-3 text-[12px]">
      <KV label="Recipient (cashier)" value={pr.advance_holder_name ?? "—"} />
      <KV label="Direction" value={DIR_LABEL(pr.release_direction)} />
      <KV label="Amount" value={formatINR(pr.total_amount)} />
      <KV label="Payment mode" value={MODE_LABEL(pr.release_mode)} />
      <KV label="Reference" value={pr.release_reference_no || "—"} />
      <KV label="Date" value={pr.release_date ? formatDate(pr.release_date) : "—"} />
    </div>
  );
}

/** Inline editor for a fund-release PR — preparer (Account's Team) edits the
 * amount / direction / mode / reference / date while DRAFT or RETURNED. The
 * recipient cashier is fixed at creation. */
function FundReleasePREdit({ pr, onSaved }: { pr: PRDetailData; onSaved: () => void }) {
  const [amount, setAmount] = useState(String(pr.total_amount ?? ""));
  const [direction, setDirection] = useState(pr.release_direction ?? "release");
  const [mode, setMode] = useState(pr.release_mode ?? "cash");
  const [reference, setReference] = useState(pr.release_reference_no ?? "");
  const [date, setDate] = useState(pr.release_date ?? "");
  const [note, setNote] = useState(pr.note ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) {
      toast.error("Amount must be greater than 0");
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/payment-requisitions/${pr.id}`, {
        advance_amount: amt,
        release_direction: direction,
        release_mode: mode,
        release_reference_no: reference || null,
        release_date: date || null,
        note: note || null,
      });
      toast.success("Fund release updated");
      onSaved();
    } catch (err) {
      toast.error((err as { message?: string })?.message || "Update failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="px-5 py-5 space-y-4 max-w-xl">
      <p className="text-[12px] text-muted-foreground">
        Recipient: <span className="font-medium text-foreground">{pr.advance_holder_name ?? "—"}</span>.
        Edit the details below, then re-raise for the accountant's approval.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-[11px]" htmlFor="fr_amount">Amount (₹)</Label>
          <Input id="fr_amount" type="number" step="0.01" className="h-9 text-[13px]"
            value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
        </div>
        <div>
          <Label className="text-[11px]" htmlFor="fr_date">Date</Label>
          <Input id="fr_date" type="date" className="h-9 text-[13px]"
            value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-[11px]">Direction</Label>
          <Select value={direction} onValueChange={(v) => setDirection(v as "release" | "return")}>
            <SelectTrigger className="h-9 text-[12px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="release">Release (HO → Cashier)</SelectItem>
              <SelectItem value="return">Return (Cashier → HO)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-[11px]">Payment mode</Label>
          <Select value={mode} onValueChange={setMode}>
            <SelectTrigger className="h-9 text-[12px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {PAYMENT_MODES.map((m) => (
                <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div>
        <Label className="text-[11px]" htmlFor="fr_ref">Reference (cheque/UTR/UPI)</Label>
        <Input id="fr_ref" className="h-9 text-[13px]"
          value={reference} onChange={(e) => setReference(e.target.value)} placeholder="optional" />
      </div>
      <div>
        <Label className="text-[11px]" htmlFor="fr_note">Note</Label>
        <Textarea id="fr_note" className="text-[13px] min-h-20"
          value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </div>
      <Button size="sm" onClick={save} disabled={saving}>
        {saving ? "Saving…" : "Save changes"}
      </Button>
    </div>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[9.5px] uppercase tracking-wider text-muted-foreground/80">
        {label}
      </p>
      <p className="text-[12.5px] text-foreground mt-0.5 truncate" title={value}>{value}</p>
    </div>
  );
}

/** Status pill — uses the codebase's semantic --status-* CSS variables
 * (same pattern as StatusBadge.tsx) so the colour palette stays consistent
 * across budget / entry / PR surfaces. */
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

/** Inline payment-mode chip used in the line-item table. Quiet, outline-style. */
function ModeChip({ mode }: { mode: string }) {
  const label = mode.replace("_", " ");
  return (
    <span className="inline-flex items-center px-1.5 h-4 rounded text-[10px] uppercase tracking-wider border border-border text-muted-foreground">
      {label}
    </span>
  );
}
