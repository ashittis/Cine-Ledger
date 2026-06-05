"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { Button } from "@/app/components/ui/button";
import {
  CalendarRange, Plus, ChevronRight, FileText,
} from "lucide-react";
import { toast } from "sonner";
import { NewScheduleDialog } from "@/app/components/shared/daily-budget/NewScheduleDialog";
import { SCHEDULE_EDIT_ROLES } from "@/app/lib/roles";
import { useProjectStream } from "@/app/hooks/useProjectStream";

interface ScheduleCard {
  id: string;
  project_id: string;
  schedule_name: string;
  days_count: number;
  estimated_grand_total: number;
  given_grand_total: number;
}


const fmtINRShort = (n: number) => {
  if (!n) return "₹0";
  if (n >= 1_00_00_000) return `₹${(n / 1_00_00_000).toFixed(2)} Cr`;
  if (n >= 1_00_000) return `₹${(n / 1_00_000).toFixed(2)} L`;
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 0,
  }).format(n);
};

function burnTone(estimated: number, given: number): {
  pct: number; band: string; label: string;
} {
  if (estimated <= 0) return { pct: 0, band: "bg-secondary", label: "text-muted-foreground" };
  const pct = (given / estimated) * 100;
  if (pct >= 100) return { pct: 100, band: "bg-red-500", label: "text-red-700" };
  if (pct >= 90)  return { pct, band: "bg-red-500", label: "text-red-700" };
  if (pct >= 70)  return { pct, band: "bg-amber-500", label: "text-amber-700" };
  return { pct, band: "bg-emerald-500", label: "text-emerald-700" };
}

export function DailyBudgetPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { projectId } = useParams() as { projectId: string };
  const backHref = user?.role === "accounts_team" ? "/accounts-team" : "/accountant";
  const roleSeg = user?.role === "accounts_team" ? "accounts-team" : "accountant";
  const canEdit = !!user && SCHEDULE_EDIT_ROLES.has(user.role);

  const [schedules, setSchedules] = useState<ScheduleCard[] | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    try {
      const list = await api.get<ScheduleCard[]>(
        `/projects/${projectId}/shoot-schedules`, { fresh: true },
      );
      setSchedules(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load schedules");
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  // Live-refresh the cards when ANY estimated-budget event fires for this
  // project — picks up cross-tab schedule renames, location updates, day
  // locks, and live GIVEN/REMAINING changes from daily-sheet saves.
  useProjectStream(
    projectId, "estimated-budget",
    useCallback(() => { void load(); }, [load]),
  );

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />

      <div className="px-6 py-5 border-b border-border bg-card flex items-center gap-3 flex-shrink-0">
        <CalendarRange size={16} className="text-muted-foreground" />
        <div className="flex-1 min-w-0">
          <h1 className="text-[15px] font-semibold tracking-[-0.01em]">
            Shoot Schedules
          </h1>
          <p className="text-[11px] text-muted-foreground">
            One Estimated Budget per schedule. Daily sheets draw GIVEN /
            REMAINING from it per line item, live across roles.
          </p>
        </div>
        {canEdit && (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus size={12} /> New Schedule
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {schedules === null ? (
          <div className="text-center text-muted-foreground text-[12px] py-10">
            Loading…
          </div>
        ) : schedules.length === 0 ? (
          <div className="max-w-md mx-auto text-center py-16 space-y-3">
            <CalendarRange size={36} className="mx-auto text-muted-foreground/50" />
            <h2 className="text-[14px] font-semibold">No schedules yet</h2>
            <p className="text-[12px] text-muted-foreground">
              Create your first schedule (e.g. <em>Hyderabad Schedule</em>) to
              set up an estimated budget and start logging daily actuals.
            </p>
            {canEdit && (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus size={12} /> New Schedule
              </Button>
            )}
          </div>
        ) : (
          <div className="grid gap-3 max-w-4xl">
            {schedules.map((s) => {
              const est = Number(s.estimated_grand_total) || 0;
              const given = Number(s.given_grand_total) || 0;
              const remaining = est - given;
              const t = burnTone(est, given);
              return (
                <button
                  key={s.id}
                  onClick={() =>
                    router.push(
                      `/${roleSeg}/projects/${projectId}/daily-budget/${s.id}`,
                    )
                  }
                  className="bg-card border border-border rounded-lg p-4 text-left hover:border-foreground/30 hover:shadow-sm transition-all group"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="text-[14px] font-semibold tracking-[-0.01em] truncate">
                          {s.schedule_name}
                        </h3>
                        <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground bg-secondary/60 px-1.5 py-px rounded">
                          <FileText size={9} /> {s.days_count} day{s.days_count !== 1 ? "s" : ""}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-4 mt-3">
                        <div>
                          <p className="text-[10px] uppercase text-muted-foreground tracking-wide">
                            Estimated
                          </p>
                          <p className="font-mono tabular-nums text-[13px] font-semibold mt-0.5">
                            {fmtINRShort(est)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-muted-foreground tracking-wide">
                            Given
                          </p>
                          <p className="font-mono tabular-nums text-[13px] mt-0.5">
                            {fmtINRShort(given)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-muted-foreground tracking-wide">
                            Remaining
                          </p>
                          <p className={`font-mono tabular-nums text-[13px] font-semibold mt-0.5 ${
                            remaining < 0 ? "text-red-700" : "text-emerald-700"
                          }`}>
                            {fmtINRShort(remaining)}
                          </p>
                        </div>
                      </div>
                      {est > 0 && (
                        <div className="mt-3 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-secondary overflow-hidden">
                            <div
                              className={`h-full ${t.band} transition-all duration-300`}
                              style={{ width: `${Math.min(100, Math.max(0, t.pct))}%` }}
                            />
                          </div>
                          <span className={`text-[11px] font-mono tabular-nums w-12 text-right ${t.label}`}>
                            {t.pct.toFixed(0)}%
                          </span>
                        </div>
                      )}
                    </div>
                    <ChevronRight size={16} className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 mt-1" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <NewScheduleDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        projectId={projectId}
        roleSeg={roleSeg as "accountant" | "accounts_team"}
        onCreated={load}
      />
    </div>
  );
}
