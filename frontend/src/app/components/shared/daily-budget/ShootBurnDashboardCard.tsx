"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { formatINRShort as fmtINRShort } from "@/app/lib/formatters";
import { CalendarRange, ChevronRight } from "lucide-react";
import { useProjectStream } from "@/app/hooks/useProjectStream";

interface ProjectMeta { id: string; name: string; code: string; }

interface BurnSummary {
  schedule: { id: string; project_id: string; schedule_name: string };
  days: unknown[];
  project_allocated_total: number;
  project_actual_total: number;
  project_remaining: number;
  project_burn_pct: number;
  days_completed: number;
  days_total: number;
}

interface ProjectBurnRow {
  project: ProjectMeta;
  summary: BurnSummary | null;
}


export function ShootBurnDashboardCard() {
  const router = useRouter();
  const [rows, setRows] = useState<ProjectBurnRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const projects = await api.get<ProjectMeta[]>("/projects");
        // Fan out — projects without a schedule auto-seed one on the first GET,
        // so we always get a 0-state summary back rather than 404.
        const results = await Promise.all(projects.map(async (p) => {
          try {
            const summary = await api.get<BurnSummary>(
              `/projects/${p.id}/daily-budget/summary`,
            );
            return { project: p, summary };
          } catch {
            return { project: p, summary: null };
          }
        }));
        if (!cancelled) setRows(results);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Only show projects that actually have at least one shoot day allocated —
  // otherwise the card is noise.
  const active = rows.filter((r) => r.summary && r.summary.days_total > 0);

  if (loading) {
    return (
      <div className="bg-card border border-border rounded-lg p-4">
        <div className="flex items-center gap-2 mb-2">
          <CalendarRange size={13} className="text-muted-foreground" />
          <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
            Shoot Burn — Live
          </h2>
        </div>
        <p className="text-[11px] text-muted-foreground py-3">Loading…</p>
      </div>
    );
  }

  if (active.length === 0) {
    return (
      <div className="bg-card border border-border rounded-lg p-4">
        <div className="flex items-center gap-2 mb-2">
          <CalendarRange size={13} className="text-muted-foreground" />
          <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
            Shoot Burn — Live
          </h2>
        </div>
        <p className="text-[11px] text-muted-foreground py-3">
          No active shoot schedules yet. Producers can set up shoot days from any
          project's <strong>Daily Budget</strong> page.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-lg">
      <div className="flex items-center gap-2 px-4 h-10 border-b border-border">
        <CalendarRange size={13} className="text-muted-foreground" />
        <h2 className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
          Shoot Burn — Live
        </h2>
        <span className="text-[11px] text-muted-foreground ml-2">
          {active.length} project{active.length !== 1 ? "s" : ""} in production
        </span>
      </div>
      <div>
        {active.map(({ project, summary }) => (
          <BurnRow
            key={project.id}
            project={project}
            initialSummary={summary!}
            onClick={() => router.push(`/producer/projects/${project.id}`)}
          />
        ))}
      </div>
    </div>
  );
}


/** One row in the dashboard card. Lives in its own component so it can
 * subscribe to that single project's SSE channel and re-fetch only its
 * own burn summary when a cashier saves a daily sheet upstream. */
interface BurnRowProps {
  project: ProjectMeta;
  initialSummary: BurnSummary;
  onClick: () => void;
}
function BurnRow({ project, initialSummary, onClick }: BurnRowProps) {
  const [summary, setSummary] = useState<BurnSummary>(initialSummary);

  // Subscribe to the project's estimated-budget channel — any daily-sheet
  // save / lock / rename event triggers a refetch of THIS card's summary.
  // Cap protection: this hook only runs for projects already in the
  // `active` filter (days_total > 0), keeping the SSE open count low.
  useProjectStream(
    project.id, "estimated-budget",
    useCallback(() => {
      void (async () => {
        try {
          const s = await api.get<BurnSummary>(
            `/projects/${project.id}/daily-budget/summary`, { fresh: true },
          );
          setSummary(s);
        } catch { /* soft-fail */ }
      })();
    }, [project.id]),
  );

  const pct = Number(summary.project_burn_pct) || 0;
  const band =
    pct >= 90 ? "bg-red-500" :
    pct >= 70 ? "bg-amber-500" :
                 "bg-emerald-500";
  const labelBand =
    pct >= 90 ? "text-red-700" :
    pct >= 70 ? "text-amber-700" :
                 "text-emerald-700";

  return (
    <div
      onClick={onClick}
      className="grid grid-cols-[minmax(0,1fr)_120px_120px_180px_40px] items-center h-14 px-4 border-b border-border last:border-b-0 hover:bg-secondary/40 cursor-pointer group"
    >
      <div className="min-w-0 pr-3">
        <p className="text-[13px] font-medium text-foreground truncate">
          {project.name}
        </p>
        <p className="text-[11px] text-muted-foreground truncate">
          {project.code} · Days {summary.days_completed}/{summary.days_total}
        </p>
      </div>
      <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
        {fmtINRShort(Number(summary.project_allocated_total))}
      </span>
      <span className="text-[11px] font-mono tabular-nums">
        {fmtINRShort(Number(summary.project_actual_total))}
      </span>
      <div className="flex items-center gap-2 pr-3">
        <div className="flex-1 h-1.5 rounded-full bg-secondary overflow-hidden">
          <div
            className={`h-full ${band} transition-all duration-300`}
            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
          />
        </div>
        <span className={`text-[11px] font-mono tabular-nums w-10 text-right ${labelBand}`}>
          {pct.toFixed(0)}%
        </span>
      </div>
      <ChevronRight size={14} className="text-muted-foreground opacity-0 group-hover:opacity-100" />
    </div>
  );
}
