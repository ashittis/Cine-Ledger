"use client";

import { useEffect, useState, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/app/lib/api";
import {
  formatINR, todayISO, formatEntryNumber, formatDate,
  formatPrNumber, formatDateTime,
} from "@/app/lib/formatters";
import { StatusBadge } from "@/app/components/shared/StatusBadge";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { Progress } from "@/app/components/ui/progress";
import { Button } from "@/app/components/ui/button";
import { chartTokens } from "@/app/components/shared/ChartTheme";
import { ROLE_LABELS, type Role } from "@/app/lib/constants";
import { cn } from "@/app/components/ui/utils";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Cell,
} from "recharts";
import {
  ChevronLeft, FileSpreadsheet, IndianRupee, TrendingUp,
  Wallet, AlertTriangle, FileText, CheckCircle, Clock,
  ChevronRight,
} from "lucide-react";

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

interface Project {
  id: string; name: string; code: string;
  budget_total: number; total_spent: number; entry_count: number;
}
interface EntryRow {
  id: string; entry_number: number; entry_date: string;
  vendor_name: string; category: string; description: string;
  net_payable: number; status: string; amount_to_be_paid: number;
}

const STATUS_DISPLAY: Record<string, { label: string; color: string }> = {
  pending:          { label: "Pending",          color: "#F59E0B" },
  under_review:     { label: "Under Review",     color: "#2563EB" },
  approved:         { label: "Approved",          color: "#16A34A" },
  flagged:          { label: "Flagged",           color: "#DC2626" },
  payment_released: { label: "Payment Released",  color: "#14532D" },
};

const PR_STATUS_STYLE: Record<PRStatus, { label: string; bg: string; fg: string }> = {
  draft:          { label: "Draft",          bg: "var(--muted)",               fg: "var(--muted-foreground)" },
  in_approval:    { label: "In Approval",    bg: "var(--status-pending-bg)",   fg: "var(--status-pending-text)" },
  approved:       { label: "Approved",       bg: "var(--status-approved-bg)",  fg: "var(--status-approved-text)" },
  partially_paid: { label: "Partially Paid", bg: "var(--status-pending-bg)",   fg: "var(--status-pending-text)" },
  paid:           { label: "Paid",           bg: "var(--status-released-bg)",  fg: "var(--status-released-text)" },
  returned:       { label: "Returned",       bg: "var(--status-flagged-bg)",   fg: "var(--status-flagged-text)" },
};

const PR_TYPE_LABEL: Record<PRType, string> = {
  vendor_payment: "Vendor Payment",
  advance:        "Advance",
  fund_release:   "Fund Release",
  ho_expense:     "H/O Expense",
};

const CHART_COLORS = ["#3B82F6", "#10B981", "#A855F7", "#F59E0B", "#EC4899", "#0EA5E9"];

export function ProducerProjectDetail() {
  const { projectId } = useParams() as { projectId: string };
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [entries, setEntries]  = useState<EntryRow[]>([]);
  const [prs, setPrs]          = useState<PRListItem[]>([]);
  const [loading, setLoading]  = useState(true);

  useEffect(() => {
    if (!projectId) return;
    Promise.all([
      api.get<Project>(`/projects/${projectId}`),
      api.get<{ entries: EntryRow[] }>(`/projects/${projectId}/entries?limit=500`),
      api.get<PRListItem[]>(
        `/payment-requisitions/inbox/me?project_id=${encodeURIComponent(projectId)}`
      ).catch(() => [] as PRListItem[]),
    ]).then(([proj, data, prList]) => {
      setProject(proj);
      setEntries(data.entries ?? []);
      setPrs(prList ?? []);
    }).catch(() => router.push("/producer"))
      .finally(() => setLoading(false));
  }, [projectId]);

  // Date-wise spend chart data — group entries by date, sorted chronologically
  const dateSpend = useMemo(() => {
    const map: Record<string, number> = {};
    entries.forEach((e) => {
      map[e.entry_date] = (map[e.entry_date] || 0) + Number(e.net_payable);
    });
    return Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amount]) => ({
        label: new Date(date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
        amount,
      }));
  }, [entries]);

  // Category breakdown
  const categoryData = useMemo(() => {
    const map: Record<string, number> = {};
    entries.forEach((e) => {
      map[e.category] = (map[e.category] || 0) + Number(e.net_payable);
    });
    return Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, amount]) => ({
        name: name.length > 20 ? name.slice(0, 18) + "…" : name,
        amount,
      }));
  }, [entries]);

  // Status pipeline
  const statusAmounts = useMemo(() => {
    const map: Record<string, { count: number; amount: number }> = {};
    entries.forEach((e) => {
      if (!map[e.status]) map[e.status] = { count: 0, amount: 0 };
      map[e.status].count  += 1;
      map[e.status].amount += Number(e.net_payable);
    });
    return map;
  }, [entries]);

  if (loading || !project) return (
    <div className="flex flex-col h-full overflow-y-auto bg-background">
      <div className="px-6 py-3 border-b border-border bg-card flex items-center gap-3">
        <div className="w-7 h-7 bg-secondary rounded animate-pulse" />
        <div className="space-y-1">
          <div className="w-40 h-4 bg-secondary rounded animate-pulse" />
          <div className="w-24 h-3 bg-secondary rounded animate-pulse" />
        </div>
      </div>
      <div className="p-6 space-y-4 animate-pulse">
        <div className="grid grid-cols-4 gap-4">
          {[0,1,2,3].map(i => <div key={i} className="h-24 bg-secondary rounded-xl" />)}
        </div>
        <div className="h-64 bg-secondary rounded-xl" />
      </div>
    </div>
  );

  const budgetTotal = Number(project.budget_total);
  const totalSpent  = Number(project.total_spent);
  const remaining   = budgetTotal - totalSpent;
  const budgetPct   = budgetTotal > 0 ? Math.min((totalSpent / budgetTotal) * 100, 100) : 0;
  const isOver      = budgetPct >= 90;
  const isLow       = budgetTotal > 0 && remaining / budgetTotal < 0.15;

  const actionPRs     = prs.filter(p => p.requires_my_action);
  const inProgressPRs = prs.filter(p => !p.requires_my_action);
  const totalPRValue  = prs.reduce((s, p) => s + Number(p.total_amount), 0);
  const paidPRs       = prs.filter(p => p.status === "paid").length;

  return (
    <div className="flex flex-col h-full overflow-y-auto bg-background">

      {/* ── Header ── */}
      <div className="px-6 py-3 border-b border-border bg-card flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/producer")}
            className="h-7 w-7 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center"
          >
            <ChevronLeft size={14} strokeWidth={1.5} />
          </button>
          <div>
            <h1 className="text-base font-semibold text-foreground">{project.name}</h1>
            <p className="text-xs text-muted-foreground font-mono">{project.code} · {entries.length} entries</p>
          </div>
        </div>
        <Button
          variant="outline" size="sm"
          className="h-8 gap-1.5 text-xs"
          onClick={() => router.push(`/projects/${projectId}/sheet/${todayISO()}`)}
        >
          <FileSpreadsheet size={13} /> Today's Sheet
        </Button>
      </div>

      <div className="p-4 md:p-6 space-y-5 w-full max-w-full">

        {/* ── Action alert ── */}
        {actionPRs.length > 0 && (
          <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200">
            <AlertTriangle size={15} className="text-amber-600 flex-shrink-0" />
            <p className="text-[13px] text-amber-800 font-medium flex-1">
              {actionPRs.length} PR{actionPRs.length > 1 ? "s require" : " requires"} your approval
            </p>
            <a
              href="#prs-section"
              className="text-[11px] text-amber-700 underline underline-offset-2 hover:text-amber-900 flex-shrink-0"
            >
              View PRs ↓
            </a>
          </div>
        )}

        {/* ── 5 KPI cards ── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
          {[
            {
              label: "Total Budget",
              value: formatINR(budgetTotal),
              sub: `for ${project.name}`,
              icon: IndianRupee,
              tone: "info",
            },
            {
              label: "Total Spent",
              value: formatINR(totalSpent),
              sub: `${budgetPct.toFixed(1)}% consumed`,
              icon: TrendingUp,
              tone: isOver ? "danger" : "neutral",
            },
            {
              label: "Remaining",
              value: formatINR(remaining),
              sub: isLow ? "budget running low" : "available to spend",
              icon: Wallet,
              tone: isLow ? "danger" : "success",
            },
            {
              label: "PRs Raised",
              value: String(prs.length),
              sub: `${paidPRs} paid · ${actionPRs.length} need action`,
              icon: FileText,
              tone: actionPRs.length > 0 ? "warning" : "neutral",
            },
            {
              label: "PR Value",
              value: formatINR(totalPRValue),
              sub: "total across all PRs",
              icon: CheckCircle,
              tone: "neutral",
            },
          ].map((k) => {
            const styles = {
              info:    { bg: "bg-[#EFF6FF]", border: "border-[#BFDBFE]", accent: "bg-primary",    value: "text-foreground",  icon: "text-primary" },
              success: { bg: "bg-[#ECFDF5]", border: "border-[#A7F3D0]", accent: "bg-success",    value: "text-emerald-700", icon: "text-success" },
              warning: { bg: "bg-[#FFFBEB]", border: "border-[#FDE68A]", accent: "bg-warning",    value: "text-amber-700",   icon: "text-warning" },
              danger:  { bg: "bg-[#FEF2F2]", border: "border-[#FECACA]", accent: "bg-danger",     value: "text-danger",      icon: "text-danger" },
              neutral: { bg: "bg-card",      border: "border-border",    accent: "bg-foreground/30", value: "text-foreground", icon: "text-muted-foreground" },
            }[k.tone as "info"|"success"|"warning"|"danger"|"neutral"];
            return (
              <div key={k.label} className={cn(
                "relative overflow-hidden rounded-xl border p-4 flex flex-col gap-1.5",
                styles.bg, styles.border,
              )}>
                <span aria-hidden className={cn("absolute left-0 top-0 bottom-0 w-[3px]", styles.accent)} />
                <div className="flex items-center justify-between">
                  <p className="text-[10px] uppercase tracking-[0.05em] text-muted-foreground font-medium">
                    {k.label}
                  </p>
                  <k.icon size={12} strokeWidth={1.5} className={styles.icon} />
                </div>
                <p className={cn(
                  "text-[20px] font-semibold font-mono tabular-nums tracking-[-0.02em] leading-none",
                  styles.value
                )}>
                  {k.value}
                </p>
                <p className="text-[10px] text-muted-foreground">{k.sub}</p>
              </div>
            );
          })}
        </div>

        {/* ── Budget utilisation bar ── */}
        <div className="bg-card border border-border rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-[12px] font-semibold text-foreground">Budget Utilisation</span>
            <span className={cn(
              "text-[12px] font-semibold font-mono tabular-nums",
              isOver ? "text-danger" : "text-foreground"
            )}>
              {formatINR(totalSpent)} / {formatINR(budgetTotal)}
            </span>
          </div>
          <Progress
            value={budgetPct}
            className={cn("h-2.5", isOver ? "[&>div]:bg-red-500" : budgetPct >= 70 ? "[&>div]:bg-amber-400" : "[&>div]:bg-blue-500")}
          />
          <div className="flex justify-between mt-1.5 text-[11px] text-muted-foreground">
            <span>{budgetPct.toFixed(1)}% utilised</span>
            <span className={isLow ? "text-danger font-medium" : ""}>
              {formatINR(remaining)} remaining
            </span>
          </div>
        </div>

        {/* ── Date-wise spend chart + Entry pipeline ── */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">

          {/* Date-wise spend (3 cols) */}
          <div className="lg:col-span-3 bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-4 h-10 border-b border-border flex items-center justify-between">
              <h3 className="text-[12px] font-semibold text-foreground">Spend Over Time</h3>
              <span className="text-[11px] text-muted-foreground font-mono">
                {dateSpend.length} day{dateSpend.length !== 1 ? "s" : ""} with entries
              </span>
            </div>
            <div className="p-4">
              {dateSpend.length > 0 ? (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={dateSpend} margin={{ left: 0, right: 8, top: 4, bottom: 4 }}>
                    <CartesianGrid {...chartTokens.grid} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={chartTokens.axisTick}
                      axisLine={false}
                      tickLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      tick={chartTokens.axisTick}
                      tickFormatter={(v) => `₹${(v / 100000).toFixed(0)}L`}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      formatter={(v: number) => [formatINR(v), "Net Payable"]}
                      contentStyle={chartTokens.tooltip.contentStyle}
                      labelStyle={chartTokens.tooltip.labelStyle}
                      itemStyle={chartTokens.tooltip.itemStyle}
                      cursor={chartTokens.tooltip.cursor}
                    />
                    <Bar dataKey="amount" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex items-center justify-center h-48 text-muted-foreground text-[12px]">
                  No entries yet
                </div>
              )}
            </div>
          </div>

          {/* Entry pipeline (2 cols) */}
          <div className="lg:col-span-2 bg-card border border-border rounded-xl flex flex-col overflow-hidden">
            <div className="px-4 h-10 border-b border-border flex items-center justify-between">
              <h3 className="text-[12px] font-semibold text-foreground">Entry Pipeline</h3>
              <span className="text-[11px] text-muted-foreground font-mono">{entries.length} total</span>
            </div>
            <div className="flex-1 px-4 py-3 space-y-1.5">
              {Object.entries(STATUS_DISPLAY).map(([key, cfg]) => {
                const row     = statusAmounts[key];
                const count   = row?.count  ?? 0;
                const amount  = row?.amount ?? 0;
                const flagged = key === "flagged" && count > 0;
                return (
                  <div
                    key={key}
                    className={cn(
                      "flex items-center justify-between rounded-lg px-3 py-2",
                      flagged ? "bg-red-50" : count > 0 ? "bg-secondary/40" : "hover:bg-secondary/20"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: cfg.color }} />
                      <span className={cn(
                        "text-[12px]",
                        flagged ? "font-semibold text-danger" : count > 0 ? "font-medium text-foreground" : "text-muted-foreground"
                      )}>
                        {cfg.label}
                      </span>
                      {flagged && <AlertTriangle size={11} className="text-danger" />}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-muted-foreground font-mono">{formatINR(amount)}</span>
                      <span className="text-[13px] font-bold font-mono w-6 text-right" style={{ color: cfg.color }}>
                        {count}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── PR Section ── */}
        <div id="prs-section">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <FileText size={13} strokeWidth={1.5} className="text-muted-foreground" />
              <h3 className="text-[13px] font-semibold text-foreground">
                Payment Requisitions
              </h3>
              <span className="text-[11px] text-muted-foreground font-mono">
                {prs.length} total
              </span>
            </div>
            {prs.length > 0 && (
              <span className="text-[11px] text-muted-foreground font-mono">
                Total value: {formatINR(totalPRValue)}
              </span>
            )}
          </div>

          {prs.length === 0 ? (
            <div className="bg-card border border-border rounded-xl p-8 text-center text-[12px] text-muted-foreground">
              No payment requisitions on this project yet.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Action-needed PRs */}
              {actionPRs.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-amber-600 mb-2 px-1 flex items-center gap-1.5">
                    <Clock size={10} strokeWidth={2} /> Action needed · {actionPRs.length}
                  </p>
                  <div className="space-y-2">
                    {actionPRs.map(pr => (
                      <PRCard
                        key={pr.id}
                        pr={pr}
                        projectId={projectId}
                        actionNeeded
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* In-progress PRs */}
              {inProgressPRs.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-muted-foreground mb-2 px-1">
                    In progress / closed · {inProgressPRs.length}
                  </p>
                  <div className="space-y-2">
                    {inProgressPRs.map(pr => (
                      <PRCard
                        key={pr.id}
                        pr={pr}
                        projectId={projectId}
                        actionNeeded={false}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Spend by Category chart ── */}
        {categoryData.length > 0 && (
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-4 h-10 border-b border-border flex items-center">
              <h3 className="text-[12px] font-semibold text-foreground">Spend by Category</h3>
            </div>
            <div className="p-4">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={categoryData} layout="vertical" margin={{ left: 8, right: 24 }}>
                  <CartesianGrid {...chartTokens.grid} horizontal={false} />
                  <XAxis
                    type="number"
                    tick={chartTokens.axisTick}
                    tickFormatter={(v) => `₹${(v / 100000).toFixed(0)}L`}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tick={{ ...chartTokens.axisTick, fontFamily: "var(--font-sans)" }}
                    width={110}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(v: number) => formatINR(v)}
                    contentStyle={chartTokens.tooltip.contentStyle}
                    labelStyle={chartTokens.tooltip.labelStyle}
                    itemStyle={chartTokens.tooltip.itemStyle}
                    cursor={chartTokens.tooltip.cursor}
                  />
                  <Bar dataKey="amount" radius={[0, 4, 4, 0]}>
                    {categoryData.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* ── Entries Table ── */}
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="px-4 h-10 border-b border-border flex items-center justify-between">
            <h3 className="text-[12px] font-semibold text-foreground">All Entries ({entries.length})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-border">
                  <th className="text-left px-5 py-3 text-muted-foreground font-medium bg-secondary/95 backdrop-blur">#</th>
                  <th className="text-left px-3 py-3 text-muted-foreground font-medium bg-secondary/95 backdrop-blur">Date</th>
                  <th className="text-left px-3 py-3 text-muted-foreground font-medium bg-secondary/95 backdrop-blur">Description / Vendor</th>
                  <th className="text-left px-3 py-3 text-muted-foreground font-medium bg-secondary/95 backdrop-blur">Category</th>
                  <th className="text-right px-3 py-3 text-muted-foreground font-medium bg-secondary/95 backdrop-blur">Net Payable</th>
                  <th className="text-left px-5 py-3 text-muted-foreground font-medium bg-secondary/95 backdrop-blur">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {entries.map((e) => (
                  <tr
                    key={e.id}
                    className="hover:bg-secondary/40 cursor-pointer transition-colors"
                    onClick={() => router.push(`/entries/${e.id}`)}
                  >
                    <td className="px-5 py-3 font-mono text-muted-foreground">
                      {formatEntryNumber(e.entry_number)}
                    </td>
                    <td className="px-3 py-3 text-foreground whitespace-nowrap">
                      {formatDate(e.entry_date)}
                    </td>
                    <td className="px-3 py-3 max-w-[280px]">
                      <p className="truncate font-medium text-foreground">{e.description}</p>
                      <p className="text-muted-foreground">{e.vendor_name}</p>
                    </td>
                    <td className="px-3 py-3 text-foreground whitespace-nowrap">{e.category}</td>
                    <td className="px-3 py-3 text-right">
                      <AmountDisplay amount={e.net_payable} className="text-sm font-semibold" />
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={e.status as any} />
                    </td>
                  </tr>
                ))}
                {entries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-muted-foreground">
                      No entries yet for this project.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function PRCard({
  pr, projectId, actionNeeded,
}: {
  pr: PRListItem;
  projectId: string;
  actionNeeded: boolean;
}) {
  const s = PR_STATUS_STYLE[pr.status] ?? PR_STATUS_STYLE.draft;

  const currentlyWith =
    pr.status === "in_approval" && pr.awaiting_role
      ? `With: ${ROLE_LABELS[pr.awaiting_role] ?? pr.awaiting_role}`
      : pr.status === "approved"
        ? "Awaiting payment release"
        : pr.status === "returned"
          ? "Returned to preparer"
          : null;

  return (
    <Link href={`/producer/projects/${projectId}/pr/${pr.id}`} className="block">
      <div className={cn(
        "bg-card border rounded-xl p-4 hover:bg-secondary/20 transition-colors",
        actionNeeded ? "border-amber-200 border-l-4 border-l-amber-400" : "border-border",
      )}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[14px] font-semibold text-foreground tabular-nums">
                {formatPrNumber(pr.pr_no)}
              </span>
              {/* Status badge */}
              <span
                className="inline-flex items-center gap-1 px-2 h-5 rounded text-[10px] font-medium uppercase tracking-wider"
                style={{ backgroundColor: s.bg, color: s.fg }}
              >
                <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-current" />
                {s.label}
              </span>
              {/* PR type */}
              <span className="text-[10px] text-muted-foreground border border-border rounded px-1.5 py-0.5 uppercase tracking-wider">
                {PR_TYPE_LABEL[pr.pr_type]}
              </span>
              {actionNeeded && (
                <span className="inline-flex items-center gap-1 px-2 h-5 rounded text-[10px] font-semibold uppercase tracking-wider bg-amber-100 text-amber-700">
                  <Clock size={9} strokeWidth={2.5} /> Your turn
                </span>
              )}
            </div>
            {pr.title && (
              <p className="mt-1.5 text-[12px] text-foreground/90 truncate">{pr.title}</p>
            )}
            <p className="mt-1 text-[11px] text-muted-foreground">
              {currentlyWith && (
                <span className={cn("font-medium mr-1.5", actionNeeded ? "text-amber-600" : "text-muted-foreground")}>
                  {currentlyWith} ·
                </span>
              )}
              Prepared by {pr.prepared_by_name ?? "—"}
              {pr.raised_at && <> · raised {formatDateTime(pr.raised_at)}</>}
            </p>
          </div>
          <div className="text-right flex-shrink-0 flex items-center gap-2">
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Total</p>
              <p className="text-[15px] font-semibold font-mono tabular-nums">
                {formatINR(pr.total_amount)}
              </p>
            </div>
            <ChevronRight size={14} strokeWidth={1.5} className="text-muted-foreground" />
          </div>
        </div>
      </div>
    </Link>
  );
}
