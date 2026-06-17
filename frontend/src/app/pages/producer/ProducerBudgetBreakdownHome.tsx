"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { budgetTone, budgetTonePct } from "@/app/lib/formatters";
import { Layers, ChevronRight } from "lucide-react";
import { cn } from "@/app/components/ui/utils";

const formatINR = (n: number | null | undefined) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    Number(n) || 0,
  );

interface Project {
  id: string;
  name: string;
  code: string;
  budget_total: number;
  total_spent: number;
  entry_count: number;
}

const PROJECT_HUES = [
  { full: "#6366f1" },
  { full: "#f59e0b" },
  { full: "#10b981" },
  { full: "#3b82f6" },
  { full: "#ec4899" },
  { full: "#8b5cf6" },
];

export function ProducerBudgetBreakdownHome() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<Project[]>("/projects")
      .then((data) => setProjects(data || []))
      .catch(() => setProjects([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-4 border-b bg-white flex items-center gap-3 flex-shrink-0">
        <Layers size={18} className="text-primary" />
        <h1 className="text-[15px] font-semibold text-foreground">Budget Breakdown</h1>
        <span className="text-[12px] text-muted-foreground">— select a project</span>
      </div>

      <div className="flex-1 overflow-y-auto p-5 bg-gray-50">
        {loading ? (
          <div className="flex items-center justify-center h-40 text-gray-400 text-sm">Loading…</div>
        ) : projects.length === 0 ? (
          <div className="flex items-center justify-center h-40 text-gray-400 text-sm">
            No projects found.
          </div>
        ) : (
          <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-3">
            {projects.map((p, idx) => {
              const pct = Number(p.budget_total) > 0
                ? Math.min((Number(p.total_spent) / Number(p.budget_total)) * 100, 100)
                : 0;
              const tone = budgetTone(Number(p.total_spent), Number(p.budget_total));
              const ratePct = budgetTonePct(Number(p.total_spent), Number(p.budget_total));
              const barColor =
                tone === "red" ? "var(--danger)"
                : tone === "amber" ? "var(--warning)"
                : "var(--primary)";
              const hue = PROJECT_HUES[idx % PROJECT_HUES.length];

              return (
                <div
                  key={p.id}
                  onClick={() => router.push(`/producer/budget-breakdown/${p.id}`)}
                  className="group relative bg-card border border-border rounded-xl overflow-hidden hover:border-border-strong hover:shadow-sm transition-all cursor-pointer"
                >
                  <div className="absolute left-0 top-0 bottom-0 w-1 rounded-l-xl" style={{ backgroundColor: hue.full }} />

                  <div className="pl-5 pr-4 pt-4 pb-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold text-foreground tracking-[-0.01em] truncate">{p.name}</h3>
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

                    <div className="mt-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-[0.05em] text-muted-foreground font-medium">Budget Burn</span>
                        <span className={cn(
                          "text-[11px] font-mono font-semibold tabular-nums",
                          tone === "red" ? "text-danger" : tone === "amber" ? "text-warning" : "text-muted-foreground",
                        )}>
                          {ratePct}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: barColor }} />
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <div>
                        <p className="text-[10px] text-muted-foreground">Budget</p>
                        <p className="text-[13px] font-semibold font-mono tabular-nums text-foreground mt-0.5 truncate">{formatINR(p.budget_total)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Spent</p>
                        <p className={cn("text-[13px] font-semibold font-mono tabular-nums mt-0.5 truncate", tone === "red" ? "text-danger" : tone === "amber" ? "text-warning" : "text-foreground")}>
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
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
