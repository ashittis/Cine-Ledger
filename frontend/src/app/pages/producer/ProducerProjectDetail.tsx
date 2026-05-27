"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { formatINR, todayISO, formatEntryNumber, formatDate } from "@/app/lib/formatters";
import { StatusBadge } from "@/app/components/shared/StatusBadge";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { Progress } from "@/app/components/ui/progress";
import { Button } from "@/app/components/ui/button";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from "recharts";
import {
  ChevronLeft, FileSpreadsheet, IndianRupee, TrendingUp,
  Wallet, AlertTriangle,
} from "lucide-react";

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

export function ProducerProjectDetail() {
  const { projectId } = useParams() as { projectId: string };
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [entries, setEntries]   = useState<EntryRow[]>([]);
  const [loading, setLoading]   = useState(true);

  useEffect(() => {
    if (!projectId) return;
    Promise.all([
      api.get<Project>(`/projects/${projectId}`),
      api.get<{ entries: EntryRow[] }>(`/projects/${projectId}/entries?limit=200`),
    ]).then(([proj, data]) => {
      setProject(proj);
      setEntries(data.entries);
    }).catch(() => router.push("/producer"))
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading || !project) return (
    <div className="flex items-center justify-center h-64 text-muted-foreground text-[12px]">Loading…</div>
  );

  const budgetTotal = Number(project.budget_total);
  const totalSpent  = Number(project.total_spent);
  const remaining   = budgetTotal - totalSpent;
  const budgetPct   = budgetTotal > 0 ? Math.min((totalSpent / budgetTotal) * 100, 100) : 0;
  const isOver      = budgetPct >= 90;
  const isLow       = remaining / budgetTotal < 0.15;

  // Category breakdown from entries
  const categoryMap: Record<string, number> = {};
  entries.forEach((e) => {
    categoryMap[e.category] = (categoryMap[e.category] || 0) + Number(e.net_payable);
  });
  const categoryData = Object.entries(categoryMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, amount]) => ({
      name: name.length > 20 ? name.slice(0, 18) + "…" : name,
      amount,
    }));

  // Status pipeline derived from entries
  const statusAmounts: Record<string, { count: number; amount: number }> = {};
  entries.forEach((e) => {
    if (!statusAmounts[e.status]) statusAmounts[e.status] = { count: 0, amount: 0 };
    statusAmounts[e.status].count  += 1;
    statusAmounts[e.status].amount += Number(e.net_payable);
  });

  const kpis = [
    {
      label:   "Total Budget",
      value:   formatINR(budgetTotal),
      icon:    IndianRupee,
      iconBg:  "bg-blue-50",
      iconCls: "text-blue-600",
      sub:     `for ${project.name}`,
      alert:   false,
    },
    {
      label:   "Total Spent",
      value:   formatINR(totalSpent),
      icon:    TrendingUp,
      iconBg:  isOver ? "bg-red-50" : "bg-purple-50",
      iconCls: isOver ? "text-red-600" : "text-purple-600",
      sub:     `${budgetPct.toFixed(1)}% of budget consumed`,
      alert:   isOver,
    },
    {
      label:   "Remaining Budget",
      value:   formatINR(remaining),
      icon:    Wallet,
      iconBg:  isLow ? "bg-red-50" : "bg-green-50",
      iconCls: isLow ? "text-red-600" : "text-green-600",
      sub:     isLow ? "critical — budget almost exhausted" : "available to spend",
      alert:   isLow,
    },
  ];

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
            <p className="text-xs text-gray-400">{project.code} · {entries.length} entries</p>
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

      <div className="p-4 md:p-6 space-y-5 w-full">

        {/* ── 3 KPI cards ── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {kpis.map((k) => (
            <div
              key={k.label}
              className={`bg-white rounded-xl shadow-sm p-5 border ${k.alert ? "border-red-200" : "border-transparent"}`}
            >
              <div className={`w-9 h-9 rounded-lg ${k.iconBg} flex items-center justify-center mb-3`}>
                <k.icon size={16} className={k.iconCls} />
              </div>
              <p className="text-xs text-muted-foreground font-medium">{k.label}</p>
              <p className={`text-2xl font-semibold font-mono mt-1 ${k.alert ? "text-red-600" : "text-foreground"}`}>
                {k.value}
              </p>
              <p className="text-xs text-muted-foreground mt-1">{k.sub}</p>
            </div>
          ))}
        </div>

        {/* ── Budget utilisation bar ── */}
        <div className="bg-white rounded-xl shadow-sm p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-sm font-semibold text-foreground">Budget Utilisation</span>
            <span className={`text-sm font-semibold font-mono ${isOver ? "text-red-600" : "text-foreground"}`}>
              {formatINR(totalSpent)} / {formatINR(budgetTotal)}
            </span>
          </div>
          <Progress
            value={budgetPct}
            className={`h-3 ${isOver ? "[&>div]:bg-red-500" : budgetPct >= 70 ? "[&>div]:bg-amber-400" : "[&>div]:bg-blue-500"}`}
          />
          <div className="flex justify-between mt-2 text-xs text-muted-foreground">
            <span>{budgetPct.toFixed(1)}% utilised</span>
            <span className={isLow ? "text-red-500 font-medium" : ""}>
              {formatINR(remaining)} remaining
            </span>
          </div>
        </div>

        {/* ── Category chart + Entry Pipeline ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

          {/* Spend by Category */}
          <div className="bg-white rounded-xl shadow-sm p-5">
            <h3 className="text-sm font-semibold text-foreground mb-4">Spend by Category</h3>
            {categoryData.length > 0 ? (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={categoryData} layout="vertical" margin={{ left: 8, right: 24 }}>
                  <XAxis type="number" tick={{ fontSize: 10 }}
                    tickFormatter={(v) => `₹${(v / 100000).toFixed(0)}L`} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={110} />
                  <Tooltip formatter={(v: number) => formatINR(v)} />
                  <Bar dataKey="amount" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-20">No entries yet</p>
            )}
          </div>

          {/* Entry Pipeline */}
          <div className="bg-white rounded-xl shadow-sm flex flex-col">
            <div className="px-5 pt-5 pb-3 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Entry Pipeline</h3>
              <span className="text-xs text-muted-foreground">{entries.length} total entries</span>
            </div>
            <div className="flex-1 px-5 py-4 space-y-2">
              {Object.entries(STATUS_DISPLAY).map(([key, cfg]) => {
                const row      = statusAmounts[key];
                const count    = row?.count  ?? 0;
                const amount   = row?.amount ?? 0;
                const isFlagged = key === "flagged" && count > 0;
                return (
                  <div
                    key={key}
                    className={`flex items-center justify-between rounded-lg px-3 py-2.5 ${isFlagged ? "bg-red-50" : "hover:bg-secondary/40"}`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: cfg.color }} />
                      <span className={`text-sm ${isFlagged ? "font-semibold text-red-700" : "text-foreground"}`}>
                        {cfg.label}
                      </span>
                      {isFlagged && <AlertTriangle size={13} className="text-red-500" />}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-muted-foreground font-mono">{formatINR(amount)}</span>
                      <span className="text-sm font-semibold font-mono w-8 text-right"
                        style={{ color: cfg.color }}>{count}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="px-5 pb-4 pt-1 border-t border-border">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Total Entries</span>
                <span className="font-semibold font-mono text-foreground">{entries.length}</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Entries Table ── */}
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">All Entries ({entries.length})</h3>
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
