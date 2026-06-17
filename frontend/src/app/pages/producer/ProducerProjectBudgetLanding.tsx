"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { formatINR } from "@/app/lib/formatters";
import { ChevronLeft, Layers, CalendarDays, ChevronRight, ChevronDown } from "lucide-react";

interface Project {
  id: string;
  name: string;
  code: string;
  budget_total: number;
  total_spent: number;
  entry_count: number;
}

interface EntryItem {
  id: string;
  entry_number: number;
  entry_date: string;
  vendor_name: string;
  description: string;
  net_payable: number;
  head_of_expense?: string | null;
  status: string;
}

interface Props {
  projectId: string;
}

export function ProducerProjectBudgetLanding({ projectId }: Props) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);

  const [dailyOpen, setDailyOpen] = useState(false);
  const [entries, setEntries] = useState<EntryItem[] | null>(null);
  const [entriesLoading, setEntriesLoading] = useState(false);

  useEffect(() => {
    api.get<Project>(`/projects/${projectId}`)
      .then((d) => setProject(d))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectId]);

  const toggleDaily = useCallback(() => {
    setDailyOpen((v) => !v);
    if (entries !== null || entriesLoading) return;
    setEntriesLoading(true);
    api.get<{ entries: EntryItem[]; total: number }>(`/entries?project_id=${projectId}&limit=50`)
      .then((d) => setEntries(d.entries || []))
      .catch(() => setEntries([]))
      .finally(() => setEntriesLoading(false));
  }, [projectId, entries, entriesLoading]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400 text-sm">Loading…</div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gray-50">
      {/* Header */}
      <div className="px-4 sm:px-6 py-4 border-b bg-white flex items-center gap-3 flex-shrink-0">
        <button
          onClick={() => router.push("/producer/budget-breakdown")}
          className="flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronLeft size={14} strokeWidth={1.5} />
          All Projects
        </button>
        <span className="text-muted-foreground/40">/</span>
        <span className="text-[14px] font-semibold text-foreground">{project?.name ?? "…"}</span>
        {project && (
          <span className="text-[11px] text-muted-foreground font-mono">{project.code}</span>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-xl mx-auto space-y-3">

          {/* Movie Budget row — click to navigate to full breakdown */}
          <div
            onClick={() => router.push(`/producer/budget-breakdown/${projectId}/movie-budget`)}
            className="group bg-white border border-border rounded-2xl overflow-hidden shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer"
          >
            <div className="flex items-center gap-3 px-5 py-5">
              <Layers size={18} strokeWidth={1.5} className="text-primary flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-semibold text-foreground">Movie Budget</p>
                {project && (
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Budget: {formatINR(project.budget_total)} · Spent: {formatINR(project.total_spent)}
                  </p>
                )}
              </div>
              <ChevronRight
                size={16}
                strokeWidth={1.5}
                className="text-muted-foreground opacity-60 group-hover:opacity-100 transition-opacity flex-shrink-0"
              />
            </div>
          </div>

          {/* Daily Budget row — expand inline */}
          <div className="bg-white border border-border rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-shadow">
            <button
              className="w-full flex items-center gap-3 px-5 py-5 hover:bg-gray-50/80 transition-colors text-left"
              onClick={toggleDaily}
            >
              <CalendarDays size={18} strokeWidth={1.5} className="text-amber-500 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-semibold text-foreground">Daily Budget</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {project?.entry_count ?? 0} {(project?.entry_count ?? 0) === 1 ? "entry" : "entries"} added
                </p>
              </div>
              {dailyOpen
                ? <ChevronDown size={16} strokeWidth={1.5} className="text-muted-foreground flex-shrink-0" />
                : <ChevronRight size={16} strokeWidth={1.5} className="text-muted-foreground flex-shrink-0" />
              }
            </button>

            {dailyOpen && (
              <div className="border-t border-border/40 px-5 pb-5 pt-3">
                {entriesLoading ? (
                  <p className="text-[12px] text-muted-foreground py-2">Loading entries…</p>
                ) : !entries || entries.length === 0 ? (
                  <p className="text-[12px] text-muted-foreground py-2">No entries added yet.</p>
                ) : (
                  <div className="space-y-2">
                    {entries.slice(0, 20).map((e) => (
                      <div
                        key={e.id}
                        className="flex items-center justify-between bg-gray-50 rounded-xl px-3 py-2.5 border border-border"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-medium text-foreground truncate">{e.vendor_name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {e.head_of_expense || e.description || e.entry_date}
                          </p>
                        </div>
                        <p className="text-[12px] font-mono font-semibold text-foreground ml-3 flex-shrink-0 tabular-nums">
                          {formatINR(e.net_payable)}
                        </p>
                      </div>
                    ))}
                    {entries.length > 20 && (
                      <p className="text-[11px] text-muted-foreground text-center pt-1">
                        +{entries.length - 20} more entries
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
