import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { todayISO } from "@/app/lib/formatters";
import { ExpenseSheetTable } from "@/app/components/shared/ExpenseSheetTable";
import type { EntryRow } from "@/app/components/shared/ExpenseSheetTable";
import { DateTimeline } from "@/app/components/shared/DateTimeline";
import { Button } from "@/app/components/ui/button";
import { ChevronLeft, ClipboardCheck } from "lucide-react";

interface Project { id: string; name: string; code: string }
interface DateEntry { date: string }

export function AccountantProjectSheet() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    api.get<Project>(`/projects/${projectId}`)
      .then(setProject)
      .catch(() => navigate("/accountant"));
    // Auto-select most recent date if today has no entries
    api.get<DateEntry[]>(`/projects/${projectId}/entry-dates`)
      .then((dates) => {
        if (dates.length > 0 && dates[0].date !== todayISO()) {
          setSelectedDate(dates[0].date);
        }
      })
      .catch(() => {});
  }, [projectId]);

  const loadEntries = useCallback(() => {
    if (!projectId) return;
    setLoading(true);
    api.get<{ entries: EntryRow[] }>(
      `/projects/${projectId}/entries?date_from=${selectedDate}&date_to=${selectedDate}&limit=200`
    )
      .then((d) => setEntries(d.entries))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectId, selectedDate]);

  useEffect(() => { loadEntries(); }, [loadEntries]);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-5 py-3.5 border-b bg-white flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/accountant")}
            className="flex items-center gap-1 text-gray-400 hover:text-[#1A2B4A] transition-colors"
          >
            <ChevronLeft size={16} />
            <span className="text-sm">Projects</span>
          </button>
          {project && (
            <>
              <span className="text-gray-200">·</span>
              <div>
                <span className="text-base font-semibold text-[#1A2B4A]">{project.name}</span>
                <span className="text-xs text-gray-400 ml-2">{project.code}</span>
              </div>
            </>
          )}
        </div>
        <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5"
          onClick={() => navigate("/accountant/queue")}>
          <ClipboardCheck size={13} /> Review Queue
        </Button>
      </div>

      {/* Body: timeline + entries */}
      <div className="flex flex-1 overflow-hidden">
        {projectId && (
          <DateTimeline
            projectId={projectId}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
          />
        )}
        <div className="flex-1 overflow-y-auto bg-white">
          {loading ? (
            <div className="flex items-center justify-center h-32 text-gray-400 text-sm">Loading…</div>
          ) : (
            <ExpenseSheetTable
              entries={entries}
              stickyLeft="left-[27rem]"
              onRowClick={(entry) => navigate(`/accountant/entries/${entry.id}`)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
