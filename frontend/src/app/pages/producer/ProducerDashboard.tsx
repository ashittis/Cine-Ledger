"use client";

import { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/app/lib/api";
import {
  formatINR, formatDateForApi, todayISO,
  budgetTone, budgetTonePct, formatPrNumber,
} from "@/app/lib/formatters";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { Button } from "@/app/components/ui/button";
import { Calendar } from "@/app/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { chartTokens } from "@/app/components/shared/ChartTheme";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell,
} from "recharts";
import {
  Calendar as CalendarIcon, ChevronUp, ChevronDown, ArrowUpDown, ChevronRight,
  TrendingUp, AlertTriangle, CheckCircle, FileSpreadsheet, IndianRupee,
  LayoutGrid, Inbox, AlertCircle,
} from "lucide-react";
import { cn } from "@/app/components/ui/utils";
import { ShootBurnDashboardCard } from "@/app/components/shared/daily-budget/ShootBurnDashboardCard";
import { HelloBar } from "@/app/components/shared/HelloBar";

const STATUS_ORDER = ["pending", "under_review", "approved", "flagged", "payment_released"] as const;
const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  under_review: "Under Review",
  approved: "Approved",
  flagged: "Flagged",
  payment_released: "Released",
};
const STATUS_DOT: Record<string, string> = {
  pending: "var(--status-pending-text)",
  under_review: "var(--status-under-review-text)",
  approved: "var(--status-approved-text)",
  flagged: "var(--status-flagged-text)",
  payment_released: "var(--success)",
};
const STATUS_TINT: Record<string, string> = {
  pending: "var(--status-pending-bg)",
  under_review: "var(--status-under-review-bg)",
  approved: "var(--status-approved-bg)",
  flagged: "var(--status-flagged-bg)",
  payment_released: "#ECFDF5",
};

const PROJECT_HUES = [
  { full: "#3B82F6", soft: "#BFDBFE" },
  { full: "#10B981", soft: "#A7F3D0" },
  { full: "#A855F7", soft: "#E9D5FF" },
  { full: "#F59E0B", soft: "#FDE68A" },
  { full: "#EC4899", soft: "#FBCFE8" },
  { full: "#0EA5E9", soft: "#BAE6FD" },
];

interface Project {
  id: string; name: string; code: string;
  budget_total: number; total_spent: number; entry_count: number;
  gross_released?: number; total_returned?: number; net_advance?: number;
  cash_spent?: number; cash_in_hand?: number;
}
interface DayEntry {
  id: string;
  project_id: string;
  category: string;
  department: string;
  head_of_expense?: string | null;
  net_payable: number;
}
type PRStatus = "draft" | "in_approval" | "approved" | "partially_paid" | "paid" | "returned";
interface PRItem {
  id: string;
  pr_no: number;
  status: PRStatus;
  title: string;
  total_amount: string;
  requires_my_action: boolean;
  prepared_by_name: string | null;
}
interface DayEntriesResponse { entries: DayEntry[]; total: number; total_net_payable: number }
interface StatusStat { status: string; count: number; total_net_payable: number }
interface CategoryStat { category: string; total_net_payable: number }
interface EntryStats { by_status: StatusStat[]; by_category: CategoryStat[] }

type SortKey = "burn" | "spent" | "budget" | "name";

function displayDate(d: Date): string {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
}
function isToday(d: Date): boolean {
  const t = new Date();
  return d.getDate() === t.getDate() && d.getMonth() === t.getMonth() && d.getFullYear() === t.getFullYear();
}

export function ProducerDashboard() {
  const router = useRouter();

  const [projects, setProjects] = useState<Project[]>([]);
  const [entryStats, setEntryStats] = useState<EntryStats>({ by_status: [], by_category: [] });
  const [releasedToday, setReleasedToday] = useState(0);
  const [prItems, setPrItems] = useState<PRItem[]>([]);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [dayEntries, setDayEntries] = useState<DayEntry[]>([]);
  const [dayTotal, setDayTotal] = useState(0);
  const [sortBy, setSortBy] = useState<SortKey>("burn");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get<Project[]>("/projects"),
      api.get<EntryStats>("/entries/stats"),
      api.get<{ total: number; total_net_payable: number }>(
        `/entries?status=payment_released&released_date_from=${todayISO()}&limit=500`
      ),
      api.get<PRItem[]>("/payment-requisitions/inbox/me").catch(() => []),
    ])
      .then(([projs, stats, released, prs]) => {
        setProjects(projs);
        setEntryStats(stats);
        setReleasedToday(released.total_net_payable ?? 0);
        setPrItems(Array.isArray(prs) ? prs : []);
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    const dateStr = formatDateForApi(selectedDate);
    api.get<DayEntriesResponse>(`/entries?date_from=${dateStr}&date_to=${dateStr}&limit=500`)
      .then((d) => { setDayEntries(d.entries ?? []); setDayTotal(d.total_net_payable ?? 0); })
      .catch(() => {});
  }, [selectedDate]);

  const totalBudget = projects.reduce((s, p) => s + Number(p.budget_total), 0);
  const totalSpent = projects.reduce((s, p) => s + Number(p.total_spent), 0);
  const spentPct = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;
  const flaggedCount = entryStats.by_status.find((s) => s.status === "flagged")?.count ?? 0;
  const statusTotal = entryStats.by_status.reduce((s, r) => s + r.count, 0);
  const totalNetAdvance  = projects.reduce((s, p) => s + Number(p.net_advance ?? 0), 0);
  const totalReturned    = projects.reduce((s, p) => s + Number(p.total_returned ?? 0), 0);
  const totalCashInHand  = projects.reduce((s, p) => s + Number(p.cash_in_hand ?? 0), 0);


  const dayByDept = useMemo(() => {
    const map: Record<string, number> = {};
    dayEntries.forEach((e) => {
      const key = e.department || e.head_of_expense || e.category || "Uncategorized";
      map[key] = (map[key] || 0) + Number(e.net_payable);
    });
    return Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7)
      .map(([name, amount]) => ({ name, amount }));
  }, [dayEntries]);

  const sortedProjects = useMemo(() => {
    return [...projects].sort((a, b) => {
      const pctA = Number(a.budget_total) > 0 ? Number(a.total_spent) / Number(a.budget_total) : 0;
      const pctB = Number(b.budget_total) > 0 ? Number(b.total_spent) / Number(b.budget_total) : 0;
      let diff = 0;
      if (sortBy === "budget") diff = Number(b.budget_total) - Number(a.budget_total);
      if (sortBy === "spent") diff = Number(b.total_spent) - Number(a.total_spent);
      if (sortBy === "burn") diff = pctB - pctA;
      if (sortBy === "name") diff = a.name.localeCompare(b.name);
      return sortDir === "asc" ? -diff : diff;
    });
  }, [projects, sortBy, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortBy === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortBy(key); setSortDir("desc"); }
  };

  const categoryChartData = entryStats.by_category
    .map((c) => ({
      name: c.category.length > 22 ? c.category.slice(0, 20) + "…" : c.category,
      amount: Number(c.total_net_payable),
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8);

  const projectChartData = sortedProjects.map((p, i) => ({
    name: p.code,
    budget: Number(p.budget_total),
    spent: Number(p.total_spent),
    hue: PROJECT_HUES[i % PROJECT_HUES.length],
  }));

  const SortBtn = ({ k, label }: { k: SortKey; label: string }) => (
    <button
      onClick={() => handleSort(k)}
      className={cn(
        "flex items-center gap-1 px-2 h-6 rounded-md text-[11px] font-medium transition-colors",
        sortBy === k
          ? "bg-foreground text-background"
          : "bg-secondary text-muted-foreground hover:text-foreground"
      )}
    >
      {label}
      {sortBy === k
        ? sortDir === "desc" ? <ChevronDown size={11} strokeWidth={1.5} /> : <ChevronUp size={11} strokeWidth={1.5} />
        : <ArrowUpDown size={11} strokeWidth={1.5} className="opacity-50" />}
    </button>
  );

  if (isLoading) {
    return (
      <div className="p-6 space-y-4 h-full overflow-y-auto animate-pulse">
        <div className="space-y-2">
          <div className="h-4 bg-secondary rounded w-40" />
          <div className="h-6 bg-secondary rounded w-72" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {[0, 1].map((i) => (
            <div key={i} className="bg-card border border-border rounded-xl p-5 space-y-4">
              <div className="h-4 bg-secondary rounded w-2/3" />
              <div className="h-3 bg-secondary rounded w-1/3" />
              <div className="h-2 bg-secondary rounded-full w-full" />
              <div className="flex gap-3">
                <div className="h-8 bg-secondary rounded flex-1" />
                <div className="h-8 bg-secondary rounded flex-1" />
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-card border border-border rounded-lg p-4 space-y-3">
              <div className="h-3 bg-secondary rounded w-2/3" />
              <div className="h-8 bg-secondary rounded w-4/5" />
              <div className="h-3 bg-secondary rounded w-1/2" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-5 h-full overflow-y-auto">
      {/* Header */}
      <div>
        <HelloBar />
      </div>

      {/* ── PRODUCTIONS GRID (hero — first section) ── */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <LayoutGrid size={13} strokeWidth={1.5} className="text-muted-foreground" />
            <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
              Productions
            </h2>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground font-medium mr-1">
              Sort
            </span>
            <SortBtn k="burn" label="Burn" />
            <SortBtn k="spent" label="Spent" />
            <SortBtn k="budget" label="Budget" />
            <SortBtn k="name" label="Name" />
          </div>
        </div>

        {sortedProjects.length === 0 ? (
          <div className="bg-card border border-border rounded-xl p-12 text-center text-[12px] text-muted-foreground">
            No projects yet — ask your admin to create one.
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {sortedProjects.map((p, idx) => {
              const pct = Number(p.budget_total) > 0
                ? Math.min((Number(p.total_spent) / Number(p.budget_total)) * 100, 100)
                : 0;
              const tone = budgetTone(Number(p.total_spent), Number(p.budget_total));
              const ratePct = budgetTonePct(Number(p.total_spent), Number(p.budget_total));
              const barColor =
                tone === "red" ? "var(--danger)" :
                  tone === "amber" ? "var(--warning)" :
                    "var(--primary)";
              const hue = PROJECT_HUES[idx % PROJECT_HUES.length];
              const sheetDate = formatDateForApi(selectedDate);

              return (
                <div
                  key={p.id}
                  className="group relative bg-card border border-border rounded-xl overflow-hidden hover:border-border-strong hover:shadow-sm transition-all cursor-pointer"
                  onClick={() => router.push(`/producer/projects/${p.id}`)}
                >
                  {/* Color accent bar */}
                  <div className="absolute left-0 top-0 bottom-0 w-1 rounded-l-xl" style={{ backgroundColor: hue.full }} />

                  <div className="pl-5 pr-4 pt-4 pb-4">
                    {/* Title row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold text-foreground tracking-[-0.01em] truncate">
                          {p.name}
                        </h3>
                        <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
                          {p.code} · {p.entry_count} {p.entry_count === 1 ? "entry" : "entries"}
                        </p>
                      </div>
                      <ChevronRight
                        size={15}
                        strokeWidth={1.5}
                        className="text-muted-foreground mt-0.5 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                      />
                    </div>

                    {/* Budget burn bar */}
                    <div className="mt-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-[0.05em] text-muted-foreground font-medium">
                          Budget Burn
                        </span>
                        <span
                          className={cn(
                            "text-[11px] font-mono font-semibold tabular-nums",
                            tone === "red" ? "text-danger" : tone === "amber" ? "text-warning" : "text-muted-foreground"
                          )}
                        >
                          {ratePct}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, backgroundColor: barColor }}
                        />
                      </div>
                    </div>

                    {/* Amounts row */}
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <div>
                        <p className="text-[10px] text-muted-foreground">Budget</p>
                        <p className="text-[13px] font-semibold font-mono tabular-nums text-foreground mt-0.5 truncate">
                          {formatINR(p.budget_total)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Spent</p>
                        <p className={cn(
                          "text-[13px] font-semibold font-mono tabular-nums mt-0.5 truncate",
                          tone === "red" ? "text-danger" : tone === "amber" ? "text-warning" : "text-foreground"
                        )}>
                          {formatINR(p.total_spent)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Remaining</p>
                        <p className="text-[13px] font-semibold font-mono tabular-nums text-foreground mt-0.5 truncate">
                          {formatINR(Number(p.budget_total) - Number(p.total_spent))}
                        </p>
                      </div>
                    </div>

                    {/* Quick action */}
                    <div className="mt-3 pt-3 border-t border-border flex items-center justify-between">
                      <button
                        className="flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                        onClick={(e) => {
                          e.stopPropagation();
                          router.push(`/projects/${p.id}/sheet/${sheetDate}`);
                        }}
                      >
                        <FileSpreadsheet size={12} strokeWidth={1.5} />
                        Today's Sheet
                      </button>
                      <span className="text-[11px] text-muted-foreground">
                        Open project →
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── PR Inbox ── */}
      {!isLoading && (() => {
        const actionPRs = prItems.filter((p) => p.requires_my_action);
        const allClear = prItems.length > 0 && actionPRs.length === 0;
        const hasPending = actionPRs.length > 0;
        const statusMap: Record<PRStatus, { label: string; bg: string; fg: string }> = {
          draft:          { label: "Draft",          bg: "var(--muted)",               fg: "var(--muted-foreground)" },
          in_approval:    { label: "In Approval",    bg: "var(--status-pending-bg)",   fg: "var(--status-pending-text)" },
          approved:       { label: "Approved",       bg: "var(--status-approved-bg)",  fg: "var(--status-approved-text)" },
          partially_paid: { label: "Partially Paid", bg: "var(--status-pending-bg)",   fg: "var(--status-pending-text)" },
          paid:           { label: "Paid",           bg: "var(--status-released-bg)",  fg: "var(--status-released-text)" },
          returned:       { label: "Returned",       bg: "var(--status-flagged-bg)",   fg: "var(--status-flagged-text)" },
        };
        return (
          <div>
            {/* Section header */}
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Inbox size={13} strokeWidth={1.5} className="text-muted-foreground" />
                <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
                  PR Inbox
                </h2>
                {hasPending && (
                  <span className="inline-flex items-center gap-1 px-2 h-5 rounded-full text-[10px] font-semibold bg-red-100 text-red-600">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                    {actionPRs.length} pending action
                  </span>
                )}
                {allClear && (
                  <span className="inline-flex items-center gap-1 px-2 h-5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700">
                    <CheckCircle size={10} strokeWidth={2} />
                    All clear
                  </span>
                )}
              </div>
              <Link
                href="/producer/inbox"
                className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors"
              >
                View all <ChevronRight size={11} strokeWidth={1.5} />
              </Link>
            </div>

            {prItems.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-6 text-center flex flex-col items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-emerald-100 flex items-center justify-center">
                  <CheckCircle size={14} strokeWidth={2} className="text-emerald-600" />
                </div>
                <p className="text-[12px] text-muted-foreground">No active PRs — inbox is empty.</p>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-xl overflow-hidden">
                {/* Action-needed rows first */}
                {actionPRs.length > 0 && (
                  <div className="border-b border-border">
                    <div className="px-4 py-2 bg-red-50 border-b border-red-100 flex items-center gap-1.5">
                      <AlertCircle size={11} strokeWidth={2} className="text-red-500" />
                      <span className="text-[10.5px] font-semibold uppercase tracking-wide text-red-600">
                        Action needed · {actionPRs.length}
                      </span>
                    </div>
                    {actionPRs.map((pr, i) => {
                      const s = statusMap[pr.status] ?? statusMap.draft;
                      return (
                        <Link key={pr.id} href={`/producer/pr/${pr.id}`} className="block">
                          <div
                            className={cn(
                              "flex items-center gap-3 px-4 py-3 hover:bg-red-50/60 transition-colors border-l-2 border-l-red-400",
                              i < actionPRs.length - 1 && "border-b border-border",
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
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
                              </div>
                              {pr.title && (
                                <p className="mt-0.5 text-[11.5px] text-foreground/80 truncate">{pr.title}</p>
                              )}
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="text-[13px] font-semibold tabular-nums">{formatINR(pr.total_amount)}</p>
                            </div>
                            <ChevronRight size={13} strokeWidth={1.5} className="text-muted-foreground flex-shrink-0" />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}

                {/* In-progress rows */}
                {prItems.filter((p) => !p.requires_my_action).length > 0 && (
                  <div>
                    <div className="px-4 py-2 bg-secondary/40 border-b border-border">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        In progress · {prItems.filter((p) => !p.requires_my_action).length}
                      </span>
                    </div>
                    {prItems.filter((p) => !p.requires_my_action).slice(0, 5).map((pr, i, arr) => {
                      const s = statusMap[pr.status] ?? statusMap.draft;
                      return (
                        <Link key={pr.id} href={`/producer/pr/${pr.id}`} className="block">
                          <div
                            className={cn(
                              "flex items-center gap-3 px-4 py-3 hover:bg-secondary/40 transition-colors",
                              i < arr.length - 1 && "border-b border-border",
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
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
                              </div>
                              {pr.title && (
                                <p className="mt-0.5 text-[11.5px] text-foreground/80 truncate">{pr.title}</p>
                              )}
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="text-[13px] font-semibold tabular-nums">{formatINR(pr.total_amount)}</p>
                            </div>
                            <ChevronRight size={13} strokeWidth={1.5} className="text-muted-foreground flex-shrink-0" />
                          </div>
                        </Link>
                      );
                    })}
                    {prItems.filter((p) => !p.requires_my_action).length > 5 && (
                      <div className="px-4 py-2.5 border-t border-border text-center">
                        <Link href="/producer/inbox" className="text-[11px] text-muted-foreground hover:text-foreground transition-colors">
                          +{prItems.filter((p) => !p.requires_my_action).length - 5} more · View all in inbox
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* ── Portfolio KPI strip ── */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {[
          {
            label: "Portfolio Budget",
            value: formatINR(totalBudget),
            sub: `${projects.length} production${projects.length !== 1 ? "s" : ""}`,
            tone: "info" as const,
            icon: IndianRupee,
          },
          {
            label: "Total Spent",
            value: formatINR(totalSpent),
            sub: `${spentPct.toFixed(1)}% consumed`,
            tone: spentPct >= 85 ? ("danger" as const) : spentPct >= 60 ? ("warning" as const) : ("neutral" as const),
            icon: TrendingUp,
          },
          {
            label: "Flagged Entries",
            value: String(flaggedCount),
            sub: flaggedCount > 0 ? "need attention" : "all clear",
            tone: flaggedCount > 0 ? ("danger" as const) : ("success" as const),
            icon: AlertTriangle,
          },
          {
            label: "Released Today",
            value: formatINR(releasedToday),
            sub: "payments disbursed",
            tone: "success" as const,
            icon: CheckCircle,
          },
        ].map((k) => {
          const toneStyles = {
            info: {
              bg: "bg-[#EFF6FF]",
              border: "border-[#BFDBFE]",
              accent: "bg-primary",
              value: "text-foreground",
              icon: "text-primary",
            },
            success: {
              bg: "bg-[#ECFDF5]",
              border: "border-[#A7F3D0]",
              accent: "bg-success",
              value: "text-emerald-700",
              icon: "text-success",
            },
            warning: {
              bg: "bg-[#FFFBEB]",
              border: "border-[#FDE68A]",
              accent: "bg-warning",
              value: "text-amber-700",
              icon: "text-warning",
            },
            danger: {
              bg: "bg-[#FEF2F2]",
              border: "border-[#FECACA]",
              accent: "bg-danger",
              value: "text-danger",
              icon: "text-danger",
            },
            neutral: {
              bg: "bg-card",
              border: "border-border",
              accent: "bg-foreground/40",
              value: "text-foreground",
              icon: "text-muted-foreground",
            },
          }[k.tone];
          return (
            <div
              key={k.label}
              className={cn(
                "relative overflow-hidden rounded-lg border p-4 flex flex-col gap-2",
                toneStyles.bg,
                toneStyles.border,
              )}
            >
              <span aria-hidden className={cn("absolute left-0 top-0 bottom-0 w-[3px]", toneStyles.accent)} />
              <div className="flex items-center justify-between">
                <p className="text-[11px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
                  {k.label}
                </p>
                <k.icon size={13} strokeWidth={1.5} className={toneStyles.icon} />
              </div>
              <p className={cn(
                "text-[26px] font-semibold font-mono tabular-nums tracking-[-0.02em] leading-none",
                toneStyles.value,
              )}>
                {k.value}
              </p>
              <p className="text-[11px] text-muted-foreground">{k.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Cash position — Plane B */}
      <div className="rounded-lg border border-dashed border-border bg-secondary/30 p-3">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground font-semibold">
            Cash position (portfolio-wide)
          </p>
          <p className="text-[10px] text-muted-foreground italic">
            Internal float between HO and cashiers — not part of budget burn.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-card border border-border rounded-md p-3">
            <p className="text-[11px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
              Released to Cashiers
            </p>
            <p className="text-[20px] font-semibold font-mono tabular-nums tracking-[-0.02em] mt-1 text-foreground">
              {formatINR(totalNetAdvance)}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              net advance held by cashiers (release − returns)
              {totalReturned > 0 && (
                <>
                  {" · "}
                  <span className="font-mono">of which returned: {formatINR(totalReturned)}</span>
                </>
              )}
            </p>
          </div>
          <div className="bg-card border border-border rounded-md p-3">
            <p className="text-[11px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
              Cash in Hand
            </p>
            <p className={cn(
              "text-[20px] font-semibold font-mono tabular-nums tracking-[-0.02em] mt-1",
              totalCashInHand < 0 ? "text-danger" : "text-foreground",
            )}>
              {formatINR(totalCashInHand)}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              float held by cashiers (released − spent)
            </p>
          </div>
        </div>
      </div>

      {/* Status pipeline */}
      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="px-4 h-10 border-b border-border flex items-center justify-between">
          <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
            Entry Pipeline
          </h2>
          <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
            {statusTotal} entries
          </span>
        </div>
        <div className="grid grid-cols-5">
          {STATUS_ORDER.map((status, i) => {
            const row = entryStats.by_status.find((s) => s.status === status);
            const count = row?.count ?? 0;
            const amount = row?.total_net_payable ?? 0;
            return (
              <div
                key={status}
                className={cn(
                  "relative px-4 py-3.5 transition-colors hover:bg-secondary/30",
                  i < STATUS_ORDER.length - 1 && "border-r border-border"
                )}
                style={count > 0 ? { backgroundColor: STATUS_TINT[status] } : undefined}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: STATUS_DOT[status] }}
                  />
                  <p
                    className="text-[11px] uppercase tracking-[0.04em] font-medium"
                    style={{ color: count > 0 ? STATUS_DOT[status] : "var(--muted-foreground)" }}
                  >
                    {STATUS_LABEL[status]}
                  </p>
                </div>
                <p
                  className="mt-1.5 text-[22px] font-semibold font-mono tabular-nums tracking-[-0.02em] leading-none"
                  style={{ color: count > 0 ? STATUS_DOT[status] : "var(--foreground)" }}
                >
                  {count}
                </p>
                <p className="mt-1 text-[11px] font-mono tabular-nums text-muted-foreground">
                  {formatINR(amount)}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Shoot Burn — live per-project bar */}
      <div className="mb-4">
        <ShootBurnDashboardCard />
      </div>

      {/* Daily Activity */}
      <div className="bg-card border border-border rounded-lg flex flex-col">
        <div className="px-4 h-10 border-b border-border flex items-center justify-between gap-2">
          <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
            Daily Activity
          </h2>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <button className="h-6 px-2 rounded-md border border-border bg-card flex items-center gap-1.5 text-[11px] text-foreground hover:border-border-strong transition-colors">
                <CalendarIcon size={11} strokeWidth={1.5} className="text-muted-foreground" />
                {isToday(selectedDate) ? "Today" : displayDate(selectedDate)}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(d) => { if (d) { setSelectedDate(d); setCalendarOpen(false); } }}
                disabled={(d) => d > new Date()}
              />
            </PopoverContent>
          </Popover>
        </div>

        {dayEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
            <CalendarIcon size={18} strokeWidth={1.5} />
            <p className="text-[12px] mt-2">No entries on this date</p>
          </div>
        ) : (
          <>
            <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground">
                {dayEntries.length} {dayEntries.length === 1 ? "entry" : "entries"}
              </span>
              <AmountDisplay amount={dayTotal} size="md" />
            </div>
            <div className="overflow-y-auto max-h-[280px]">
              {dayByDept.map((d) => (
                <div
                  key={d.name}
                  className="flex items-center gap-3 px-4 py-2.5 border-b border-border last:border-b-0 hover:bg-secondary/40"
                >
                  <div className="w-6 h-6 rounded-md bg-secondary text-foreground text-[10px] font-semibold flex items-center justify-center flex-shrink-0">
                    {d.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-foreground truncate">{d.name}</p>
                    <p className="text-[11px] text-muted-foreground">department</p>
                  </div>
                  <AmountDisplay amount={d.amount} size="sm" />
                </div>
              ))}
            </div>
            <div className="px-4 py-2.5 border-t border-border">
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-center text-[12px]"
                onClick={() => router.push(`/producer/daily/${formatDateForApi(selectedDate)}`)}
              >
                View full day sheet
                <ChevronRight size={12} strokeWidth={1.5} />
              </Button>
            </div>
          </>
        )}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="px-4 h-10 border-b border-border flex items-center">
            <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
              Spend by Category
            </h2>
          </div>
          <div className="p-4">
            {categoryChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={categoryChartData} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }}>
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
                    width={130}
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
                    {categoryChartData.map((_, i) => (
                      <Cell key={i} fill={PROJECT_HUES[i % PROJECT_HUES.length].full} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-48 text-muted-foreground text-[12px]">
                No entries yet
              </div>
            )}
          </div>
        </div>

        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="px-4 h-10 border-b border-border flex items-center justify-between">
            <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
              Budget vs. Spent
            </h2>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm border border-foreground/15 bg-foreground/10" />
                Budget
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-foreground/70" />
                Spent
              </span>
            </div>
          </div>
          <div className="p-4">
            {projectChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={projectChartData} margin={{ left: 8, right: 8, top: 4, bottom: 4 }} barGap={2}>
                  <CartesianGrid {...chartTokens.grid} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={chartTokens.axisTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={chartTokens.axisTick}
                    tickFormatter={(v) => `₹${(v / 10000000).toFixed(1)}Cr`}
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
                  <Bar dataKey="budget" radius={[4, 4, 0, 0]}>
                    {projectChartData.map((d, i) => (
                      <Cell key={`b-${i}`} fill={d.hue.soft} />
                    ))}
                  </Bar>
                  <Bar dataKey="spent" radius={[4, 4, 0, 0]}>
                    {projectChartData.map((d, i) => (
                      <Cell key={`s-${i}`} fill={d.hue.full} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-48 text-muted-foreground text-[12px]">
                No projects yet
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
