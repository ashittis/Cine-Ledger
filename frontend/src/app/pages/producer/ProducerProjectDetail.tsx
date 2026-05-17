import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { formatINR, todayISO, formatEntryNumber } from "@/app/lib/formatters";
import { StatusBadge } from "@/app/components/shared/StatusBadge";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { Progress } from "@/app/components/ui/progress";
import { Button } from "@/app/components/ui/button";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend
} from "recharts";
import { ChevronLeft, FileSpreadsheet } from "lucide-react";

interface Project {
  id: string; name: string; code: string;
  budget_total: number; total_spent: number; entry_count: number;
}
interface EntryRow {
  id: string; entry_number: number; entry_date: string;
  vendor_name: string; category: string; description: string;
  net_payable: number; status: string; amount_to_be_paid: number;
}

const STATUS_COLORS: Record<string, string> = {
  pending: "#F59E0B", under_review: "#3B82F6",
  approved: "#16A34A", flagged: "#EF4444", payment_released: "#14532D",
};

export function ProducerProjectDetail() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!projectId) return;
    Promise.all([
      api.get<Project>(`/projects/${projectId}`),
      api.get<{ entries: EntryRow[] }>(`/projects/${projectId}/entries?limit=200`),
    ]).then(([proj, data]) => {
      setProject(proj);
      setEntries(data.entries);
    }).catch(() => navigate("/producer"))
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading || !project) return <div className="flex items-center justify-center h-64 text-gray-400 text-sm">Loading…</div>;

  const budgetPct = Math.min((Number(project.total_spent) / Number(project.budget_total)) * 100, 100);
  const isOverBudget = budgetPct >= 90;

  // Category breakdown
  const categoryMap: Record<string, number> = {};
  entries.forEach((e) => {
    categoryMap[e.category] = (categoryMap[e.category] || 0) + Number(e.net_payable);
  });
  const categoryData = Object.entries(categoryMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, amount]) => ({ name: name.length > 18 ? name.slice(0, 16) + "…" : name, amount }));

  // Status distribution
  const statusMap: Record<string, number> = {};
  entries.forEach((e) => { statusMap[e.status] = (statusMap[e.status] || 0) + 1; });
  const statusData = Object.entries(statusMap).map(([name, value]) => ({ name, value }));

  return (
    <div className="flex flex-col h-full overflow-y-auto bg-gray-50">
      {/* Header */}
      <div className="px-5 py-4 border-b bg-white flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate("/producer")} className="text-gray-400 hover:text-[#1A2B4A]">
            <ChevronLeft size={20} />
          </button>
          <div>
            <h1 className="text-base font-semibold text-[#1A2B4A]">{project.name}</h1>
            <p className="text-xs text-gray-400">{project.code}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs"
          onClick={() => navigate(`/projects/${projectId}/sheet/${todayISO()}`)}>
          <FileSpreadsheet size={13} /> Today's Sheet
        </Button>
      </div>

      <div className="p-5 space-y-5 max-w-6xl mx-auto w-full">
        {/* Budget bar */}
        <div className="bg-white rounded-xl border p-4">
          <div className="flex justify-between items-center mb-2">
            <span className="text-sm font-medium text-[#1A2B4A]">Budget Utilisation</span>
            <span className={`text-sm font-semibold font-mono ${isOverBudget ? "text-red-600" : "text-[#1A2B4A]"}`}>
              {formatINR(project.total_spent)} / {formatINR(project.budget_total)}
            </span>
          </div>
          <Progress value={budgetPct} className={`h-3 ${isOverBudget ? "[&>div]:bg-red-500" : "[&>div]:bg-[#2563EB]"}`} />
          <p className="text-xs text-gray-400 mt-1">{budgetPct.toFixed(1)}% utilised · {entries.length} entries</p>
        </div>

        {/* Charts */}
        <div className="grid grid-cols-2 gap-5">
          {/* Category spend */}
          <div className="bg-white rounded-xl border p-4">
            <h3 className="text-sm font-semibold text-[#1A2B4A] mb-4">Spend by Category</h3>
            {categoryData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={categoryData} layout="vertical" margin={{ left: 8, right: 20 }}>
                  <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(0)}L`} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={100} />
                  <Tooltip formatter={(v: number) => formatINR(v)} />
                  <Bar dataKey="amount" fill="#2563EB" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <p className="text-sm text-gray-400 text-center py-8">No entries yet</p>}
          </div>

          {/* Status distribution */}
          <div className="bg-white rounded-xl border p-4">
            <h3 className="text-sm font-semibold text-[#1A2B4A] mb-4">Entry Status Distribution</h3>
            {statusData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={statusData} cx="50%" cy="50%" outerRadius={75} dataKey="value" label={({ name, value }) => `${value}`}>
                    {statusData.map((entry, index) => (
                      <Cell key={index} fill={STATUS_COLORS[entry.name] || "#94A3B8"} />
                    ))}
                  </Pie>
                  <Legend formatter={(v) => v.replace("_", " ")} />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            ) : <p className="text-sm text-gray-400 text-center py-8">No entries yet</p>}
          </div>
        </div>

        {/* Recent entries */}
        <div className="bg-white rounded-xl border overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#1A2B4A]">All Entries ({entries.length})</h3>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b">
                <th className="text-left px-4 py-2 text-xs text-gray-400 font-medium">#</th>
                <th className="text-left px-4 py-2 text-xs text-gray-400 font-medium">DESCRIPTION</th>
                <th className="text-left px-4 py-2 text-xs text-gray-400 font-medium">CATEGORY</th>
                <th className="text-right px-4 py-2 text-xs text-gray-400 font-medium">NET PAYABLE</th>
                <th className="text-left px-4 py-2 text-xs text-gray-400 font-medium">STATUS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {entries.map((e) => (
                <tr key={e.id} className="hover:bg-gray-50/50 cursor-pointer"
                  onClick={() => navigate(`/entries/${e.id}`)}>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-400">{formatEntryNumber(e.entry_number)}</td>
                  <td className="px-4 py-2.5 max-w-[240px]">
                    <p className="truncate font-medium text-[#1A2B4A] text-xs">{e.description}</p>
                    <p className="text-xs text-gray-400">{e.vendor_name}</p>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-500">{e.category}</td>
                  <td className="px-4 py-2.5 text-right"><AmountDisplay amount={e.net_payable} className="text-sm font-semibold" /></td>
                  <td className="px-4 py-2.5"><StatusBadge status={e.status as any} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
