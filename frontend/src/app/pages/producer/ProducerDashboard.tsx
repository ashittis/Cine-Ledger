import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { formatINR, todayISO } from "@/app/lib/formatters";
import { Progress } from "@/app/components/ui/progress";
import { HelloBar } from "@/app/components/shared/HelloBar";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from "recharts";
import {
  FileSpreadsheet, TrendingUp, FolderOpen, Clock,
  ChevronRight, IndianRupee, CheckCircle,
} from "lucide-react";

interface Project {
  id: string; name: string; code: string;
  budget_total: number; total_spent: number; entry_count: number;
}
interface EntryListResponse { total: number; total_net_payable: number }
interface StatusStat { status: string; count: number; total_net_payable: number }
interface CategoryStat { category: string; total_net_payable: number }
interface EntryStats { by_status: StatusStat[]; by_category: CategoryStat[] }

const STATUS_DISPLAY: Record<string, { label: string; color: string }> = {
  pending:          { label: "Pending",          color: "#F59E0B" },
  under_review:     { label: "Under Review",     color: "#2563EB" },
  approved:         { label: "Approved",          color: "#16A34A" },
  flagged:          { label: "Flagged",           color: "#DC2626" },
  payment_released: { label: "Payment Released",  color: "#14532D" },
};

export function ProducerDashboard() {
  const navigate = useNavigate();
  const [projects, setProjects]       = useState<Project[]>([]);
  const [entryStats, setEntryStats]   = useState<EntryStats>({ by_status: [], by_category: [] });
  const [releasedToday, setReleasedToday] = useState(0);

  useEffect(() => {
    api.get<Project[]>("/projects").then(setProjects).catch(() => {});
    api.get<EntryStats>("/entries/stats").then(setEntryStats).catch(() => {});
    api.get<EntryListResponse>(`/entries?status=payment_released&date_from=${todayISO()}`)
      .then((d) => setReleasedToday(d.total_net_payable)).catch(() => {});
  }, []);

  const totalSpent  = projects.reduce((s, p) => s + Number(p.total_spent), 0);
  const totalBudget = projects.reduce((s, p) => s + Number(p.budget_total), 0);

  const underReviewCount = entryStats.by_status.find((s) => s.status === "under_review")?.count ?? 0;
  const statusTotal      = entryStats.by_status.reduce((s, r) => s + r.count, 0);

  const categoryChartData = entryStats.by_category.map((c) => ({
    name:   c.category.length > 22 ? c.category.slice(0, 20) + "…" : c.category,
    amount: Number(c.total_net_payable),
  }));

  const projectChartData = projects.map((p) => ({
    name:   p.code,
    spent:  Number(p.total_spent),
    budget: Number(p.budget_total),
  }));

  const kpis = [
    {
      label:   "Total Budget",
      value:   formatINR(totalBudget),
      icon:    IndianRupee,
      iconBg:  "bg-blue-50",
      iconCls: "text-blue-600",
      sub:     `across ${projects.length} project${projects.length !== 1 ? "s" : ""}`,
    },
    {
      label:   "Total Spent",
      value:   formatINR(totalSpent),
      icon:    TrendingUp,
      iconBg:  "bg-purple-50",
      iconCls: "text-purple-600",
      sub:     totalBudget > 0 ? `${((totalSpent / totalBudget) * 100).toFixed(1)}% of budget` : "—",
    },
    {
      label:   "Under Review",
      value:   underReviewCount,
      icon:    Clock,
      iconBg:  "bg-amber-50",
      iconCls: "text-amber-600",
      sub:     "entries awaiting accountant",
    },
    {
      label:   "Released Today",
      value:   formatINR(releasedToday),
      icon:    CheckCircle,
      iconBg:  "bg-green-50",
      iconCls: "text-green-600",
      sub:     "payments released today",
    },
  ];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6 overflow-y-auto h-full">
      <HelloBar />

      {/* KPI cards */}
      <div className="grid grid-cols-4 gap-4">
        {kpis.map((s) => (
          <div key={s.label} className="bg-white rounded-xl shadow-sm p-5">
            <div className={`w-9 h-9 rounded-lg ${s.iconBg} flex items-center justify-center mb-3`}>
              <s.icon size={16} className={s.iconCls} />
            </div>
            <p className="text-xs text-[#6B778C] font-medium">{s.label}</p>
            <p className="text-2xl font-semibold text-[#172B4D] font-mono mt-1">{s.value}</p>
            <p className="text-xs text-[#6B778C] mt-1">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* 2-col analytics */}
      <div className="grid grid-cols-2 gap-5">
        {/* Spend by Category */}
        <div className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="text-sm font-semibold text-[#172B4D] mb-4">Spend by Category</h3>
          {categoryChartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={categoryChartData} layout="vertical" margin={{ left: 8, right: 24 }}>
                <XAxis type="number" tick={{ fontSize: 10 }}
                  tickFormatter={(v) => `₹${(v / 100000).toFixed(0)}L`} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={110} />
                <Tooltip formatter={(v: number) => formatINR(v)} />
                <Bar dataKey="amount" fill="#2563EB" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-sm text-[#6B778C] text-center py-16">No entries yet</p>
          )}
        </div>

        {/* Status overview */}
        <div className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="text-sm font-semibold text-[#172B4D] mb-5">Status Overview</h3>
          <div className="space-y-4">
            {Object.entries(STATUS_DISPLAY).map(([key, cfg]) => {
              const row   = entryStats.by_status.find((s) => s.status === key);
              const count = row?.count ?? 0;
              const pct   = statusTotal > 0 ? (count / statusTotal) * 100 : 0;
              return (
                <div key={key}>
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: cfg.color }} />
                      <span className="text-xs text-[#42526E]">{cfg.label}</span>
                    </div>
                    <span className="text-xs font-semibold text-[#172B4D] font-mono">{count}</span>
                  </div>
                  <div className="h-1.5 bg-[#F4F5F7] rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%`, backgroundColor: cfg.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Budget vs Spend — full width */}
      {projectChartData.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="text-sm font-semibold text-[#172B4D] mb-4">Budget vs. Spend by Project</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={projectChartData} margin={{ left: 20 }}>
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 10 }}
                tickFormatter={(v) => `₹${(v / 10000000).toFixed(1)}Cr`} />
              <Tooltip formatter={(v: number) => formatINR(v)} />
              <Bar dataKey="budget" name="Budget" fill="#E2E8F0" radius={[4, 4, 0, 0]} />
              <Bar dataKey="spent"  name="Spent"  fill="#2563EB" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Projects grid */}
      <div>
        <h2 className="text-sm font-semibold text-[#172B4D] mb-3">
          Your Projects
          <span className="ml-2 text-[#6B778C] font-normal">({projects.length})</span>
        </h2>
        <div className="grid grid-cols-3 gap-4">
          {projects.map((p) => {
            const pct  = Math.min((Number(p.total_spent) / Number(p.budget_total)) * 100, 100);
            const over = pct >= 90;
            return (
              <div key={p.id}
                className="bg-white rounded-xl shadow-sm border border-transparent hover:border-[#2563EB] hover:shadow-md transition-all cursor-pointer group p-4"
                onClick={() => navigate(`/producer/projects/${p.id}`)}>
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="font-semibold text-[#172B4D] text-sm">{p.name}</p>
                    <p className="text-xs text-[#6B778C]">{p.code}</p>
                  </div>
                  <ChevronRight size={16}
                    className="text-[#DFE1E6] group-hover:text-[#2563EB] mt-0.5 transition-colors" />
                </div>
                <Progress value={pct}
                  className={`h-2 mb-2 ${over ? "[&>div]:bg-red-500" : "[&>div]:bg-[#2563EB]"}`} />
                <div className="flex justify-between text-xs">
                  <span className={`font-mono font-medium ${over ? "text-red-600" : "text-[#172B4D]"}`}>
                    {formatINR(p.total_spent)}
                  </span>
                  <span className="text-[#6B778C]">{pct.toFixed(0)}% of {formatINR(p.budget_total)}</span>
                </div>
                <div className="flex items-center justify-between mt-3 pt-3 border-t border-[#F4F5F7]">
                  <span className="text-xs text-[#6B778C]">{p.entry_count} entries</span>
                  <button
                    className="text-xs text-[#2563EB] hover:underline flex items-center gap-1"
                    onClick={(e) => { e.stopPropagation(); navigate(`/projects/${p.id}/sheet/${todayISO()}`); }}>
                    <FileSpreadsheet size={11} /> Today's Sheet
                  </button>
                </div>
              </div>
            );
          })}
          {projects.length === 0 && (
            <div className="col-span-3 bg-white rounded-xl shadow-sm p-10 text-center">
              <FolderOpen size={32} className="mx-auto mb-3 text-[#DFE1E6]" />
              <p className="text-sm text-[#6B778C]">No projects yet — ask your admin to create one.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
