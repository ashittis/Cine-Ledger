import { useEffect, useState } from "react";
import { api } from "@/app/lib/api";
import { formatINR, todayISO } from "@/app/lib/formatters";
import { cn } from "@/app/components/ui/utils";
import { ChevronUp, ChevronDown } from "lucide-react";

interface DateEntry {
  date: string;
  count: number;
  total_net_payable: number;
}

interface Props {
  projectId: string;
  selectedDate: string;
  onSelectDate: (d: string) => void;
  refreshKey?: number;
}

function formatDateLabel(dateStr: string): string {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function DateTimeline({ projectId, selectedDate, onSelectDate, refreshKey }: Props) {
  const [dates, setDates] = useState<DateEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const today = todayISO();

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api.get<DateEntry[]>(`/projects/${projectId}/entry-dates`)
      .then(setDates)
      .catch(() => setDates([]))
      .finally(() => setLoading(false));
  }, [projectId, refreshKey]);

  const currentIndex = dates.findIndex((d) => d.date === selectedDate);
  const canNewer = currentIndex > 0;
  const canOlder = currentIndex < dates.length - 1;

  return (
    <div className="w-52 flex-shrink-0 flex flex-col border-r bg-white h-full">
      {/* Header with prev/next */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b bg-gray-50 flex-shrink-0">
        <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">Timeline</span>
        <div className="flex gap-0.5">
          <button
            onClick={() => canNewer && onSelectDate(dates[currentIndex - 1].date)}
            disabled={!canNewer}
            className="p-1 rounded hover:bg-gray-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title="Newer date"
          >
            <ChevronUp size={13} className="text-gray-500" />
          </button>
          <button
            onClick={() => canOlder && onSelectDate(dates[currentIndex + 1].date)}
            disabled={!canOlder}
            className="p-1 rounded hover:bg-gray-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title="Older date"
          >
            <ChevronDown size={13} className="text-gray-500" />
          </button>
        </div>
      </div>

      {/* Date list */}
      <div className="flex-1 overflow-y-auto">
        {loading && (
          <div className="flex items-center justify-center py-8">
            <div className="text-xs text-gray-400">Loading…</div>
          </div>
        )}
        {!loading && dates.length === 0 && (
          <div className="px-3 py-6 text-center">
            <p className="text-xs text-gray-400">No entries yet</p>
            <p className="text-[10px] text-gray-300 mt-1">Add entries to see dates here</p>
          </div>
        )}
        {dates.map((entry) => {
          const isSelected = entry.date === selectedDate;
          const isToday = entry.date === today;
          return (
            <button
              key={entry.date}
              onClick={() => onSelectDate(entry.date)}
              className={cn(
                "w-full text-left px-3 py-2.5 border-l-2 transition-colors",
                isSelected
                  ? "border-l-[#2563EB] bg-blue-50/70"
                  : "border-l-transparent hover:bg-gray-50"
              )}
            >
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <span className={cn(
                  "text-xs font-medium leading-tight",
                  isSelected ? "text-[#2563EB]" : "text-[#1A2B4A]"
                )}>
                  {formatDateLabel(entry.date)}
                </span>
                {isToday && (
                  <span className="text-[8px] font-bold bg-[#2563EB] text-white px-1 py-0.5 rounded leading-none flex-shrink-0">
                    TODAY
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-gray-400">
                  {entry.count} {entry.count === 1 ? "entry" : "entries"}
                </span>
                <span className={cn(
                  "text-[10px] font-mono",
                  isSelected ? "text-[#2563EB] font-semibold" : "text-gray-500"
                )}>
                  {formatINR(entry.total_net_payable)}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
