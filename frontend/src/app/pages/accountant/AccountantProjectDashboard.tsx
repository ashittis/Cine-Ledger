import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { formatINR, todayISO } from "@/app/lib/formatters";
import { Button } from "@/app/components/ui/button";
import { HelloBar } from "@/app/components/shared/HelloBar";
import { ClipboardCheck, ChevronRight, Clock, AlertCircle, CreditCard, FolderOpen } from "lucide-react";

interface Project {
  id: string; name: string; code: string;
  budget_total: number; total_spent: number; entry_count: number;
}
interface EntryListResponse { total: number; total_net_payable: number }
interface StatusStat { status: string; count: number; total_net_payable: number }
interface EntryStats { by_status: StatusStat[]; by_category: unknown[] }

export function AccountantProjectDashboard() {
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

  const pendingCount = entryStats.by_status.find((s) => s.status === "under_review")?.count ?? 0;
  const flaggedCount = entryStats.by_status.find((s) => s.status === "flagged")?.count ?? 0;
  const actionCount  = pendingCount + flaggedCount;

  const kpis = [
    {
      label:   "Pending Review",
      value:   pendingCount,
      icon:    Clock,
      iconBg:  "bg-amber-50",
      iconCls: "text-amber-600",
      sub:     "entries under review",
    },
    {
      label:   "Flagged",
      value:   flaggedCount,
      icon:    AlertCircle,
      iconBg:  "bg-red-50",
      iconCls: "text-red-600",
      sub:     "entries flagged for correction",
    },
    {
      label:   "Released Today",
      value:   formatINR(releasedToday),
      icon:    CreditCard,
      iconBg:  "bg-green-50",
      iconCls: "text-green-600",
      sub:     "payments released today",
    },
  ];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6 overflow-y-auto h-full">
      <HelloBar />

      {/* KPI cards */}
      <div className="grid grid-cols-3 gap-4">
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

      {/* Review queue CTA */}
      <div className="bg-white rounded-xl shadow-sm p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-[#172B4D]">
            {actionCount > 0
              ? `${actionCount} ${actionCount === 1 ? "entry needs" : "entries need"} your attention`
              : "Review queue is clear — all caught up!"}
          </h2>
          <p className="text-xs text-[#6B778C] mt-0.5">
            Review submitted expense entries and approve, flag, or release payment
          </p>
        </div>
        <Button
          onClick={() => navigate("/accountant/queue")}
          className="bg-[#2563EB] hover:bg-[#1D4ED8] gap-2 flex-shrink-0">
          <ClipboardCheck size={14} /> Go to Review Queue
          {actionCount > 0 && (
            <span className="bg-white/25 text-white text-xs px-1.5 py-0.5 rounded-full ml-1 font-semibold">
              {actionCount}
            </span>
          )}
        </Button>
      </div>

      {/* Projects grid */}
      <div>
        <h2 className="text-sm font-semibold text-[#172B4D] mb-3">
          Projects
          <span className="ml-2 text-[#6B778C] font-normal">({projects.length})</span>
        </h2>
        <div className="grid grid-cols-3 gap-4">
          {projects.map((p) => (
            <div key={p.id}
              className="bg-white rounded-xl shadow-sm border border-transparent hover:border-[#2563EB] hover:shadow-md transition-all cursor-pointer group p-4"
              onClick={() => navigate(`/accountant/projects/${p.id}`)}>
              <div className="flex items-start justify-between mb-3">
                <div>
                  <p className="font-semibold text-[#172B4D] text-sm">{p.name}</p>
                  <p className="text-xs text-[#6B778C]">{p.code}</p>
                </div>
                <ChevronRight size={16}
                  className="text-[#DFE1E6] group-hover:text-[#2563EB] mt-0.5 transition-colors" />
              </div>
              <div className="flex items-center justify-between mt-3 pt-3 border-t border-[#F4F5F7]">
                <span className="text-xs text-[#6B778C]">{p.entry_count} entries</span>
                <span className="text-xs font-mono font-medium text-[#172B4D]">
                  {formatINR(p.total_spent)}
                </span>
              </div>
            </div>
          ))}
          {projects.length === 0 && (
            <div className="col-span-3 bg-white rounded-xl shadow-sm p-10 text-center">
              <FolderOpen size={32} className="mx-auto mb-3 text-[#DFE1E6]" />
              <p className="text-sm text-[#6B778C]">No projects assigned yet.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
