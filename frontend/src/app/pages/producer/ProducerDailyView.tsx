"use client";

import { useEffect, useState, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { formatINR, formatEntryNumber } from "@/app/lib/formatters";
import { StatusBadge } from "@/app/components/shared/StatusBadge";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { Button } from "@/app/components/ui/button";
import { Calendar } from "@/app/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
} from "recharts";
import {
  ChevronLeft, ChevronRight, Calendar as CalendarIcon,
  AlertTriangle, ArrowUpDown, ChevronDown, ChevronUp,
} from "lucide-react";

// ── Colour palette (same as dashboard) ─────────────────────────────────────
const PALETTE = [
  { hex: "#7C3AED", text: "text-violet-600"  },
  { hex: "#059669", text: "text-emerald-600" },
  { hex: "#F97316", text: "text-orange-600"  },
  { hex: "#0284C7", text: "text-sky-600"     },
  { hex: "#E11D48", text: "text-rose-600"    },
  { hex: "#D97706", text: "text-amber-600"   },
];

const STATUS_COLORS: Record<string, string> = {
  pending: "#F59E0B", under_review: "#2563EB",
  approved: "#16A34A", flagged: "#DC2626", payment_released: "#14532D",
};

// ── Interfaces ──────────────────────────────────────────────────────────────
interface Project { id: string; name: string; code: string }
interface DayEntry {
  id: string; entry_number: number; project_id: string;
  vendor_name: string; category: string; department: string;
  description: string; net_payable: number; amount_to_be_paid: number;
  status: string; entry_date: string;
}
interface EntriesResponse { entries: DayEntry[]; total: number; total_net_payable: number }

type SortKey = "amount" | "project" | "status" | "vendor";

// ── Helpers ─────────────────────────────────────────────────────────────────
function parseDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);   // local midnight — no UTC shift
}
// Use local year/month/day to avoid UTC-offset issues with toISOString()
function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function shiftDate(dateStr: string, days: number): string {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
}
function displayDate(dateStr: string): string {
  return parseDate(dateStr).toLocaleDateString("en-IN", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
}
function isToday(dateStr: string): boolean {
  return dateStr === toLocalDateStr(new Date());
}

// ── Component ────────────────────────────────────────────────────────────────
export function ProducerDailyView() {
  const params = useParams() as { date?: string };
  const date = params.date ?? toLocalDateStr(new Date());
  const router = useRouter();

  const [projects,   setProjects]   = useState<Project[]>([]);
  const [entries,    setEntries]    = useState<DayEntry[]>([]);
  const [dayTotal,   setDayTotal]   = useState(0);
  const [loading,    setLoading]    = useState(true);
  const [calOpen,    setCalOpen]    = useState(false);

  // ── Filters & sort ──────────────────────────────────────────────────────
  const [projectFilter, setProjectFilter] = useState("all");
  const [deptFilter,    setDeptFilter]    = useState("all");
  const [statusFilter,  setStatusFilter]  = useState("all");
  const [sortBy,        setSortBy]        = useState<SortKey>("amount");
  const [sortDir,       setSortDir]       = useState<"desc" | "asc">("desc");

  // ── Fetch data ───────────────────────────────────────────────────────────
  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.get<Project[]>("/projects"),
      api.get<EntriesResponse>(`/entries?date_from=${date}&date_to=${date}&limit=500`),
    ]).then(([projs, data]) => {
      setProjects(projs);
      setEntries(data.entries ?? []);
      setDayTotal(data.total_net_payable ?? 0);
    }).catch(() => {
      setEntries([]);
      setDayTotal(0);
    }).finally(() => setLoading(false));
  }, [date]);

  // Reset filters when date changes
  useEffect(() => {
    setProjectFilter("all");
    setDeptFilter("all");
    setStatusFilter("all");
  }, [date]);

  // ── Derived ─────────────────────────────────────────────────────────────
  const projectMap = useMemo(() =>
    Object.fromEntries(projects.map((p, i) => [p.id, { ...p, palette: PALETTE[i % PALETTE.length] }])),
    [projects]
  );

  const allDepts = useMemo(() => {
    const s = new Set(entries.map((e) => e.department || e.category));
    return Array.from(s).sort();
  }, [entries]);

  const allStatuses = useMemo(() => {
    return Array.from(new Set(entries.map((e) => e.status))).sort();
  }, [entries]);

  const filtered = useMemo(() => {
    let arr = entries;
    if (projectFilter !== "all") arr = arr.filter((e) => e.project_id === projectFilter);
    if (deptFilter    !== "all") arr = arr.filter((e) => (e.department || e.category) === deptFilter);
    if (statusFilter  !== "all") arr = arr.filter((e) => e.status === statusFilter);
    return arr.sort((a, b) => {
      let diff = 0;
      if (sortBy === "amount")  diff = Number(b.net_payable) - Number(a.net_payable);
      if (sortBy === "vendor")  diff = a.vendor_name.localeCompare(b.vendor_name);
      if (sortBy === "project") diff = (projectMap[a.project_id]?.name ?? "").localeCompare(projectMap[b.project_id]?.name ?? "");
      if (sortBy === "status")  diff = a.status.localeCompare(b.status);
      return sortDir === "asc" ? -diff : diff;
    });
  }, [entries, projectFilter, deptFilter, statusFilter, sortBy, sortDir, projectMap]);

  const handleSort = (key: SortKey) => {
    if (sortBy === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortBy(key); setSortDir("desc"); }
  };

  // ── By-project breakdown ─────────────────────────────────────────────────
  const byProject = useMemo(() => {
    const map: Record<string, number> = {};
    entries.forEach((e) => { map[e.project_id] = (map[e.project_id] || 0) + Number(e.net_payable); });
    return Object.entries(map)
      .map(([id, amount]) => ({ id, amount, proj: projectMap[id] }))
      .filter((x) => x.proj)
      .sort((a, b) => b.amount - a.amount);
  }, [entries, projectMap]);

  // ── By-department breakdown ───────────────────────────────────────────────
  const byDept = useMemo(() => {
    // D2 fallback: department → head_of_expense → category → "Uncategorized".
    const map: Record<string, number> = {};
    entries.forEach((e) => {
      const key = (e as any).department || (e as any).head_of_expense || (e as any).category || "Uncategorized";
      map[key] = (map[key] || 0) + Number(e.net_payable);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, amount]) => ({ name, amount }));
  }, [entries]);

  const maxProjectSpend = byProject[0]?.amount ?? 1;
  const topDept = byDept[0]?.name ?? "—";
  const projectsActive = byProject.length;

  const prevDay = shiftDate(date, -1);
  const nextDay = shiftDate(date, 1);
  const nextDisabled = nextDay > toLocalDateStr(new Date());

  // ── Sort header button ───────────────────────────────────────────────────
  const SortTh = ({ k, label, align = "left" }: { k: SortKey; label: string; align?: string }) => (
    <th
      className={`px-4 py-3 text-xs font-semibold text-muted-foreground cursor-pointer select-none hover:text-foreground bg-secondary/95 backdrop-blur ${align === "right" ? "text-right" : "text-left"}`}
      onClick={() => handleSort(k)}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {sortBy === k
          ? sortDir === "desc" ? <ChevronDown size={11} /> : <ChevronUp size={11} />
          : <ArrowUpDown size={11} className="opacity-30" />}
      </span>
    </th>
  );

  // ────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full overflow-y-auto bg-secondary">

      {/* ── Header ── */}
      <div className="bg-white border-b border-border px-4 md:px-6 py-4 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/producer")}
            className="p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronLeft size={20} />
          </button>
          <div>
            <h1 className="text-lg font-bold text-foreground">Daily Spend Report</h1>
            <p className="text-sm text-muted-foreground">{displayDate(date)}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Prev */}
          <Button
            variant="outline" size="sm"
            className="h-9 px-3 gap-1"
            onClick={() => router.push(`/producer/daily/${prevDay}`)}
          >
            <ChevronLeft size={15} /> Prev Day
          </Button>

          {/* Date picker */}
          <Popover open={calOpen} onOpenChange={setCalOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-9 gap-2 font-semibold">
                <CalendarIcon size={14} />
                {isToday(date) ? "Today" : parseDate(date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="center">
              <Calendar
                mode="single"
                selected={parseDate(date)}
                onSelect={(d) => { if (d) { router.push(`/producer/daily/${toLocalDateStr(d)}`); setCalOpen(false); } }}
                disabled={(d) => d > new Date()}
              />
            </PopoverContent>
          </Popover>

          {/* Next */}
          <Button
            variant="outline" size="sm"
            className="h-9 px-3 gap-1"
            disabled={nextDisabled}
            onClick={() => router.push(`/producer/daily/${nextDay}`)}
          >
            Next Day <ChevronRight size={15} />
          </Button>
        </div>
      </div>

      <div className="p-4 md:p-6 space-y-5 flex-1">

        {loading ? (
          <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">Loading…</div>
        ) : (
          <>
            {/* ── 4 Summary Cards ── */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              {[
                { label: "Total Spend",       value: formatINR(dayTotal),      sub: `${entries.length} entries`, accent: "border-l-blue-500",   valCls: "text-foreground" },
                { label: "Entries Logged",    value: String(entries.length),   sub: "across all projects",       accent: "border-l-purple-500", valCls: "text-foreground" },
                { label: "Productions Active",value: String(projectsActive),   sub: "with activity today",       accent: "border-l-emerald-500",valCls: "text-foreground" },
                { label: "Top Department",    value: topDept || "—",           sub: byDept[0] ? formatINR(byDept[0].amount) : "no data", accent: "border-l-amber-500", valCls: "text-foreground text-xl" },
              ].map((k) => (
                <div key={k.label} className={`bg-white rounded-xl shadow-sm p-5 border-l-4 ${k.accent}`}>
                  <p className="text-sm font-semibold text-muted-foreground mb-2">{k.label}</p>
                  <p className={`text-3xl font-bold font-mono leading-tight ${k.valCls}`}>{k.value}</p>
                  <p className="text-sm text-muted-foreground mt-1">{k.sub}</p>
                </div>
              ))}
            </div>

            {entries.length === 0 ? (
              <div className="bg-white rounded-xl shadow-sm p-16 text-center">
                <CalendarIcon size={36} className="mx-auto mb-4 text-muted-foreground/50" />
                <p className="text-xl font-bold text-muted-foreground">No entries on this date</p>
                <p className="text-sm text-muted-foreground mt-2">Use Prev / Next to navigate to a day with activity</p>
              </div>
            ) : (
              <>
                {/* ── Charts ── */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

                  {/* By Project */}
                  <div className="bg-white rounded-xl shadow-sm p-6">
                    <h3 className="text-base font-bold text-foreground mb-5">Spend by Production</h3>
                    <div className="space-y-4">
                      {byProject.map(({ id, amount, proj }) => (
                        <div key={id}>
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: proj!.palette.hex }} />
                              <span className="text-sm font-semibold text-foreground">{proj!.name}</span>
                              <span className="text-xs text-muted-foreground">{proj!.code}</span>
                            </div>
                            <span className="text-sm font-bold font-mono" style={{ color: proj!.palette.hex }}>
                              {formatINR(amount)}
                            </span>
                          </div>
                          <div className="h-3 bg-secondary rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{ width: `${(amount / maxProjectSpend) * 100}%`, backgroundColor: proj!.palette.hex }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* By Department */}
                  <div className="bg-white rounded-xl shadow-sm p-6">
                    <h3 className="text-base font-bold text-foreground mb-5">Spend by Department</h3>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={byDept} layout="vertical" margin={{ left: 8, right: 24 }}>
                        <XAxis type="number" tick={{ fontSize: 10 }}
                          tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}K`} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={110} />
                        <Tooltip formatter={(v: number) => formatINR(v)} />
                        <Bar dataKey="amount" radius={[0, 6, 6, 0]}>
                          {byDept.map((_, i) => (
                            <Cell key={i} fill={PALETTE[i % PALETTE.length].hex} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* ── Filters + Table ── */}
                <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                  {/* Filter bar */}
                  <div className="px-5 py-4 border-b border-border flex flex-wrap items-center gap-3">
                    <span className="text-sm font-bold text-foreground">
                      {filtered.length} {filtered.length === 1 ? "entry" : "entries"}
                    </span>
                    <div className="flex flex-wrap gap-2 ml-auto">
                      {/* Project filter */}
                      <select
                        value={projectFilter}
                        onChange={(e) => setProjectFilter(e.target.value)}
                        className="h-8 px-3 text-xs border border-border rounded-lg bg-white text-foreground font-medium"
                      >
                        <option value="all">All Productions</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>

                      {/* Dept filter */}
                      <select
                        value={deptFilter}
                        onChange={(e) => setDeptFilter(e.target.value)}
                        className="h-8 px-3 text-xs border border-border rounded-lg bg-white text-foreground font-medium"
                      >
                        <option value="all">All Departments</option>
                        {allDepts.map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>

                      {/* Status filter */}
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="h-8 px-3 text-xs border border-border rounded-lg bg-white text-foreground font-medium"
                      >
                        <option value="all">All Statuses</option>
                        {allStatuses.map((s) => (
                          <option key={s} value={s}>{s.replace("_", " ")}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[700px]">
                      <thead className="sticky top-0 z-10">
                        <tr className="border-b border-border">
                          <th className="text-left px-5 py-3 text-xs text-muted-foreground font-semibold bg-secondary/95 backdrop-blur">#</th>
                          <SortTh k="project" label="Production" />
                          <SortTh k="vendor"  label="Vendor / Description" />
                          <th className="text-left px-4 py-3 text-xs text-muted-foreground font-semibold bg-secondary/95 backdrop-blur">Dept</th>
                          <th className="text-left px-4 py-3 text-xs text-muted-foreground font-semibold bg-secondary/95 backdrop-blur">Category</th>
                          <SortTh k="amount" label="Net Payable" align="right" />
                          <SortTh k="status" label="Status" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {filtered.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-5 py-10 text-center text-sm text-muted-foreground">
                              No entries match the current filters
                            </td>
                          </tr>
                        ) : (
                          filtered.map((e) => {
                            const proj = projectMap[e.project_id];
                            const isFlagged = e.status === "flagged";
                            return (
                              <tr
                                key={e.id}
                                className={`hover:bg-secondary/40 cursor-pointer transition-colors ${isFlagged ? "bg-red-50/50" : ""}`}
                                onClick={() => router.push(`/entries/${e.id}`)}
                              >
                                <td className="px-5 py-3.5 font-mono text-xs text-muted-foreground">
                                  {formatEntryNumber(e.entry_number)}
                                </td>
                                <td className="px-4 py-3.5">
                                  {proj && (
                                    <div className="flex items-center gap-2">
                                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: proj.palette.hex }} />
                                      <span className="text-sm font-semibold text-foreground">{proj.code}</span>
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 max-w-[220px]">
                                  <p className="text-sm font-semibold text-foreground truncate">{e.vendor_name}</p>
                                  <p className="text-xs text-muted-foreground truncate">{e.description}</p>
                                </td>
                                <td className="px-4 py-3.5 text-xs text-foreground whitespace-nowrap">
                                  {e.department || "—"}
                                </td>
                                <td className="px-4 py-3.5 text-xs text-foreground">{e.category}</td>
                                <td className="px-4 py-3.5 text-right">
                                  <AmountDisplay amount={e.net_payable} className="text-sm font-bold" />
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="flex items-center gap-1">
                                    <StatusBadge status={e.status as any} />
                                    {isFlagged && <AlertTriangle size={12} className="text-red-500 flex-shrink-0" />}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                      {filtered.length > 0 && (
                        <tfoot>
                          <tr className="bg-secondary/40 border-t-2 border-border">
                            <td colSpan={5} className="px-5 py-3 text-sm font-bold text-foreground">
                              Total ({filtered.length} entries)
                            </td>
                            <td className="px-4 py-3 text-right text-sm font-bold font-mono text-foreground">
                              {formatINR(filtered.reduce((s, e) => s + Number(e.net_payable), 0))}
                            </td>
                            <td />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
