"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { formatINR, formatPrNumber } from "@/app/lib/formatters";
import {
  ChevronLeft, CheckCircle, MessageSquare, AlertCircle, Inbox,
  Clock, RefreshCw,
} from "lucide-react";
import { cn } from "@/app/components/ui/utils";
import { Button } from "@/app/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";

type PRStatus = "draft" | "in_approval" | "approved" | "partially_paid" | "paid" | "returned";
type PRType = "vendor_payment" | "advance" | "fund_release" | "ho_expense";

interface PRItem {
  id: string;
  pr_no: number;
  pr_type: PRType;
  status: PRStatus;
  title: string;
  prepared_by_name: string | null;
  total_amount: string;
  awaiting_role: string | null;
  requires_my_action: boolean;
  raised_at: string | null;
  created_at: string;
}

interface Project {
  id: string;
  name: string;
  code: string;
}

const STATUS_META: Record<PRStatus, { label: string; bg: string; fg: string }> = {
  draft:          { label: "Draft",          bg: "var(--muted)",               fg: "var(--muted-foreground)" },
  in_approval:    { label: "In Approval",    bg: "var(--status-pending-bg)",   fg: "var(--status-pending-text)" },
  approved:       { label: "Approved",       bg: "var(--status-approved-bg)",  fg: "var(--status-approved-text)" },
  partially_paid: { label: "Partially Paid", bg: "var(--status-pending-bg)",   fg: "var(--status-pending-text)" },
  paid:           { label: "Paid",           bg: "var(--status-released-bg)",  fg: "var(--status-released-text)" },
  returned:       { label: "Returned",       bg: "var(--status-flagged-bg)",   fg: "var(--status-flagged-text)" },
};

const TYPE_LABEL: Record<PRType, string> = {
  vendor_payment: "Vendor Payment",
  advance: "Advance",
  fund_release: "Fund Release",
  ho_expense: "H/O Expense",
};

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

interface Props {
  projectId: string;
}

export function ProducerProjectPRList({ projectId }: Props) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [prs, setPrs] = useState<PRItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Accept dialog
  const [acceptPR, setAcceptPR] = useState<PRItem | null>(null);
  const [acceptNote, setAcceptNote] = useState("");
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  // Talk to Us dialog
  const [talkPR, setTalkPR] = useState<PRItem | null>(null);
  const [talkMessage, setTalkMessage] = useState("");
  const [talking, setTalking] = useState(false);
  const [talkError, setTalkError] = useState<string | null>(null);
  const [talkSuccess, setTalkSuccess] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      api.get<Project>(`/projects/${projectId}`).catch(() => null),
      api.get<PRItem[]>(`/payment-requisitions/inbox/me?project_id=${encodeURIComponent(projectId)}`).catch(() => []),
    ])
      .then(([proj, items]) => {
        if (proj) setProject(proj);
        setPrs(Array.isArray(items) ? items : []);
      })
      .finally(() => setLoading(false));
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  const actionPRs = prs.filter((p) => p.requires_my_action);
  const restPRs = prs.filter((p) => !p.requires_my_action);

  async function handleAccept() {
    if (!acceptPR) return;
    setAccepting(true);
    setAcceptError(null);
    try {
      await api.post(`/payment-requisitions/${acceptPR.id}/approve`, { note: acceptNote || null });
      setAcceptPR(null);
      setAcceptNote("");
      load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to approve PR";
      setAcceptError(msg);
    } finally {
      setAccepting(false);
    }
  }

  async function handleTalkSend() {
    if (!talkPR || !talkMessage.trim()) return;
    setTalking(true);
    setTalkError(null);
    setTalkSuccess(false);
    try {
      await api.post(`/payment-requisitions/${talkPR.id}/producer-note`, { message: talkMessage.trim() });
      setTalkSuccess(true);
      setTalkMessage("");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to send message";
      setTalkError(msg);
    } finally {
      setTalking(false);
    }
  }

  function PRCard({ pr }: { pr: PRItem }) {
    const s = STATUS_META[pr.status] ?? STATUS_META.draft;
    const isActionable = pr.requires_my_action;

    return (
      <div className={cn(
        "bg-card border border-border rounded-xl overflow-hidden",
        isActionable && "border-l-4 border-l-red-400",
      )}>
        <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-start gap-3">
          {/* Left: info */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold tabular-nums text-foreground">
                {formatPrNumber(pr.pr_no)}
              </span>
              <span
                className="inline-flex items-center gap-1 px-2 h-[18px] rounded text-[10px] font-medium uppercase tracking-wider"
                style={{ backgroundColor: s.bg, color: s.fg }}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                {s.label}
              </span>
              <span className="text-[10px] text-muted-foreground border border-border rounded px-1.5 py-0.5">
                {TYPE_LABEL[pr.pr_type]}
              </span>
              {isActionable && (
                <span className="inline-flex items-center gap-1 px-2 h-5 rounded-full text-[10px] font-semibold bg-red-100 text-red-600">
                  <AlertCircle size={10} strokeWidth={2} />
                  Action needed
                </span>
              )}
            </div>

            {pr.title && (
              <p className="mt-1 text-[13px] text-foreground font-medium truncate">{pr.title}</p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              {pr.prepared_by_name && (
                <span>By {pr.prepared_by_name}</span>
              )}
              {pr.raised_at && (
                <span className="flex items-center gap-1">
                  <Clock size={10} strokeWidth={1.5} />
                  {formatDate(pr.raised_at)}
                </span>
              )}
              {pr.awaiting_role && (
                <span className="text-amber-600">
                  With: {pr.awaiting_role.replace(/_/g, " ")}
                </span>
              )}
            </div>
          </div>

          {/* Right: amount + actions */}
          <div className="flex flex-row sm:flex-col items-center sm:items-end gap-2 flex-shrink-0">
            <p className="text-[15px] font-semibold font-mono tabular-nums text-foreground">
              {formatINR(pr.total_amount)}
            </p>
            <div className="flex items-center gap-2">
              {isActionable && (
                <Button
                  size="sm"
                  className="h-7 px-3 text-[12px] bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => { setAcceptPR(pr); setAcceptNote(""); setAcceptError(null); }}
                >
                  <CheckCircle size={12} strokeWidth={2} className="mr-1" />
                  Accept
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-3 text-[12px]"
                onClick={() => { setTalkPR(pr); setTalkMessage(""); setTalkError(null); setTalkSuccess(false); }}
              >
                <MessageSquare size={12} strokeWidth={1.5} className="mr-1" />
                Talk to Us
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 sm:px-6 py-4 border-b bg-white flex items-center gap-3 flex-shrink-0">
        <button
          onClick={() => router.push("/producer/pr-inbox")}
          className="flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronLeft size={14} strokeWidth={1.5} />
          PR Inbox
        </button>
        <span className="text-muted-foreground/50">/</span>
        <div className="flex items-center gap-2">
          <Inbox size={16} className="text-primary" />
          <span className="text-[15px] font-semibold text-foreground">
            {project ? project.name : "…"}
          </span>
          {project && (
            <span className="text-[11px] text-muted-foreground font-mono">{project.code}</span>
          )}
        </div>
        <button
          onClick={load}
          className="ml-auto text-muted-foreground hover:text-foreground transition-colors"
          title="Refresh"
        >
          <RefreshCw size={14} strokeWidth={1.5} />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-gray-50">
        {loading ? (
          <div className="flex items-center justify-center h-40 text-gray-400 text-sm">Loading…</div>
        ) : prs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-3 text-muted-foreground">
            <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center">
              <CheckCircle size={18} strokeWidth={2} className="text-emerald-600" />
            </div>
            <p className="text-[13px]">No active PRs for this project.</p>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-4">
            {/* Action-needed group */}
            {actionPRs.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <AlertCircle size={13} strokeWidth={2} className="text-red-500" />
                  <h2 className="text-[11px] font-semibold uppercase tracking-wide text-red-600">
                    Action needed · {actionPRs.length}
                  </h2>
                </div>
                <div className="space-y-2">
                  {actionPRs.map((pr) => <PRCard key={pr.id} pr={pr} />)}
                </div>
              </div>
            )}

            {/* In-progress group */}
            {restPRs.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-2 h-2 rounded-full bg-muted-foreground/50" />
                  <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    In progress · {restPRs.length}
                  </h2>
                </div>
                <div className="space-y-2">
                  {restPRs.map((pr) => <PRCard key={pr.id} pr={pr} />)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Accept Dialog */}
      <Dialog open={!!acceptPR} onOpenChange={(open) => { if (!open) setAcceptPR(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Accept PR {acceptPR ? formatPrNumber(acceptPR.pr_no) : ""}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-[13px] text-muted-foreground">
              This will approve the PR and advance it to the next step in the chain.
            </p>
            <div>
              <label className="text-[12px] font-medium text-foreground block mb-1">
                Note <span className="text-muted-foreground font-normal">(optional)</span>
              </label>
              <textarea
                value={acceptNote}
                onChange={(e) => setAcceptNote(e.target.value)}
                placeholder="Add a comment for your approval…"
                rows={3}
                className="w-full text-[13px] border border-border rounded-md px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            {acceptError && (
              <p className="text-[12px] text-red-600">{acceptError}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAcceptPR(null)} disabled={accepting}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={handleAccept}
              disabled={accepting}
            >
              {accepting ? "Accepting…" : "Confirm Accept"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Talk to Us Dialog */}
      <Dialog open={!!talkPR} onOpenChange={(open) => { if (!open) { setTalkPR(null); setTalkSuccess(false); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Message Accounts Team
              {talkPR ? ` · ${formatPrNumber(talkPR.pr_no)}` : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {talkSuccess ? (
              <div className="flex flex-col items-center gap-3 py-4">
                <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center">
                  <CheckCircle size={18} strokeWidth={2} className="text-emerald-600" />
                </div>
                <p className="text-[13px] text-foreground font-medium">Message sent to Accounts team</p>
                <p className="text-[12px] text-muted-foreground text-center">
                  They will see your note when they open this PR.
                </p>
              </div>
            ) : (
              <>
                <p className="text-[13px] text-muted-foreground">
                  Your message will be visible to the Accounts team on this PR.
                </p>
                <div>
                  <label className="text-[12px] font-medium text-foreground block mb-1">
                    Message
                  </label>
                  <textarea
                    value={talkMessage}
                    onChange={(e) => setTalkMessage(e.target.value)}
                    placeholder="Type your message or query about this PR…"
                    rows={4}
                    className="w-full text-[13px] border border-border rounded-md px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                {talkError && (
                  <p className="text-[12px] text-red-600">{talkError}</p>
                )}
              </>
            )}
          </div>
          <DialogFooter>
            {talkSuccess ? (
              <Button variant="outline" size="sm" onClick={() => { setTalkPR(null); setTalkSuccess(false); }}>
                Close
              </Button>
            ) : (
              <>
                <Button variant="outline" size="sm" onClick={() => setTalkPR(null)} disabled={talking}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleTalkSend}
                  disabled={talking || !talkMessage.trim()}
                >
                  {talking ? "Sending…" : "Send Message"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
