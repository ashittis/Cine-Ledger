"use client";

import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Edit2, ListOrdered, Lock, Download } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/app/lib/api";
import type { ShootDay } from "./ShootScheduleGrid";
import { ShootScheduleGrid } from "./ShootScheduleGrid";

interface Props {
  projectId: string;
  scheduleId: string;
  days: ShootDay[];
  onRefresh: () => Promise<void>;
  /** When false, the user sees the read-only DETHADI view with no Edit Days button. */
  canEdit: boolean;
}

const DOW_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function dowLabel(iso: string): string {
  // Derive day-of-week locally so we don't depend on whether the server
  // backfilled day_of_week (the GET endpoint backfills, but defending against
  // stale rows is cheap).
  try {
    const d = new Date(iso);
    return DOW_SHORT[(d.getDay() + 6) % 7] || "";
  } catch {
    return "";
  }
}

const todayISO = () => new Date().toISOString().slice(0, 10);

export function ScheduleIndexTab({
  projectId, scheduleId, days, onRefresh, canEdit,
}: Props) {
  const [editing, setEditing] = useState(false);

  // Edit mode reuses the legacy ShootScheduleGrid (column resize, undo,
  // Add Day / Add Multiple Days, lock toggle). Cashier/EP never enter this.
  if (editing) {
    return (
      <div className="p-4 flex flex-col h-full">
        <div className="flex items-center gap-2 mb-2 flex-shrink-0">
          <Button
            size="sm" variant="outline"
            onClick={async () => {
              await onRefresh();
              setEditing(false);
            }}
          >
            ← Back to Schedule Index
          </Button>
          <span className="text-[12px] text-muted-foreground">
            Add / edit / lock shoot days. Returns to read-only Schedule
            Index when you save and exit.
          </span>
        </div>
        <div className="flex-1 min-h-0">
          <ShootScheduleGrid
            projectId={projectId}
            scheduleId={scheduleId}
            days={days}
            readOnly={false}
            onRefresh={onRefresh}
          />
        </div>
      </div>
    );
  }

  // ── Read-only DETHADI ──────────────────────────────────────────────────
  let cum = 0;
  const enriched = days.map((d) => {
    cum += Number(d.no_of_call_sheets) || 0;
    return { ...d, _cum: cum };
  });
  const today = todayISO();

  return (
    <div className="p-4">
      <div className="flex items-center gap-3 mb-3">
        <ListOrdered size={14} className="text-muted-foreground" />
        <h2 className="text-[13px] font-semibold tracking-[-0.01em]">
          Schedule Index
        </h2>
        <span className="text-[11px] text-muted-foreground">
          Auto-generated from {days.length} shoot day{days.length !== 1 ? "s" : ""}.
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button
            size="sm" variant="outline"
            onClick={() => api.download(
              `/projects/${projectId}/shoot-schedules/${scheduleId}/schedule-index.xlsx`,
              `schedule-index.xlsx`,
            ).catch((e) => toast.error(e instanceof Error ? e.message : "Download failed"))}
            title="Export this Schedule Index as .xlsx"
          >
            <Download size={12} /> Export
          </Button>
          {canEdit && (
            <Button
              size="sm" variant="outline"
              onClick={() => setEditing(true)}
            >
              <Edit2 size={12} /> Edit Days
            </Button>
          )}
        </div>
      </div>

      {days.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-[12px] border border-dashed border-border rounded-lg">
          No shoot days yet.
          {canEdit && (
            <div className="mt-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                <Edit2 size={12} /> Add days
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 z-10">
              <tr className="text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2 w-14 bg-secondary/95 backdrop-blur">Day #</th>
                <th className="px-3 py-2 w-28 bg-secondary/95 backdrop-blur">Date</th>
                <th className="px-3 py-2 w-14 bg-secondary/95 backdrop-blur">Day</th>
                <th className="px-3 py-2 bg-secondary/95 backdrop-blur">Location</th>
                <th className="px-3 py-2 w-28 bg-secondary/95 backdrop-blur">Call Sheet</th>
                <th className="px-3 py-2 w-20 text-right bg-secondary/95 backdrop-blur">No of CS</th>
                <th className="px-3 py-2 w-20 text-right bg-secondary/95 backdrop-blur">Total CS</th>
                <th className="px-3 py-2 w-28 text-right bg-secondary/95 backdrop-blur">Total Spent</th>
                <th className="px-3 py-2 bg-secondary/95 backdrop-blur">Remarks</th>
                <th className="px-3 py-2 w-10 bg-secondary/95 backdrop-blur"></th>
              </tr>
            </thead>
            <tbody>
              {enriched.map((d) => {
                const isToday = d.shoot_date === today;
                const isPast = d.shoot_date < today;
                let rowBg = "";
                if (d.is_locked) rowBg = "bg-emerald-50/50";
                else if (isToday) rowBg = "bg-blue-50/60";
                else if (isPast) rowBg = "bg-amber-50/30";
                return (
                  <tr
                    key={d.id}
                    className={`border-t border-border ${rowBg}`}
                  >
                    <td className="px-3 py-1.5 font-mono tabular-nums text-muted-foreground text-center">
                      {d.day_number}
                    </td>
                    <td className="px-3 py-1.5 font-mono tabular-nums">{d.shoot_date}</td>
                    <td className="px-3 py-1.5 text-muted-foreground text-[11px]">
                      {d.day_of_week || dowLabel(d.shoot_date)}
                    </td>
                    <td className="px-3 py-1.5 truncate max-w-[260px]">
                      {d.location || <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-1.5 text-muted-foreground">
                      {d.call_sheet_time || "—"}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                      {Number(d.no_of_call_sheets) % 1
                        ? Number(d.no_of_call_sheets).toFixed(1)
                        : Number(d.no_of_call_sheets)}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums text-muted-foreground">
                      {d._cum % 1 ? d._cum.toFixed(1) : d._cum}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                      {Number(d.actual_total || 0) === 0
                        ? <span className="text-muted-foreground">—</span>
                        : new Intl.NumberFormat("en-IN", {
                            style: "currency", currency: "INR", maximumFractionDigits: 0,
                          }).format(Number(d.actual_total))}
                    </td>
                    <td className="px-3 py-1.5 truncate max-w-[280px] text-muted-foreground">
                      {d.remarks || ""}
                    </td>
                    <td className="px-3 py-1.5 text-center">
                      {d.is_locked && (
                        <Lock size={11} className="inline text-emerald-600" />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
