"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/app/lib/api";
import { formatDateForApi, todayISO } from "@/app/lib/formatters";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { Calendar } from "@/app/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { cn } from "@/app/components/ui/utils";
import { ChevronUp, ChevronDown, Calendar as CalendarIcon } from "lucide-react";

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
  const [calendarOpen, setCalendarOpen] = useState(false);
  const today = todayISO();

  // Set of YYYY-MM-DD strings with entries — used to highlight dates in the calendar.
  const activeDateSet = useMemo(
    () => new Set(dates.map((d) => d.date)),
    [dates],
  );

  const selectedAsDate = useMemo(() => {
    if (!selectedDate) return undefined;
    const [y, m, d] = selectedDate.split("-").map(Number);
    if (!y || !m || !d) return undefined;
    return new Date(y, m - 1, d);
  }, [selectedDate]);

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
    <div className="w-52 flex-shrink-0 flex flex-col border-r border-border bg-card h-full">
      <div className="flex items-center justify-between px-3 h-9 border-b border-border bg-secondary/30 flex-shrink-0">
        <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-[0.06em]">
          Timeline
        </span>
        <div className="flex gap-0.5">
          <button
            onClick={() => canNewer && onSelectDate(dates[currentIndex - 1].date)}
            disabled={!canNewer}
            className="h-5 w-5 rounded hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center justify-center"
            title="Newer date"
          >
            <ChevronUp size={11} strokeWidth={1.5} className="text-muted-foreground" />
          </button>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <button
                className="h-5 w-5 rounded hover:bg-secondary transition-colors flex items-center justify-center"
                title="Pick a date"
                aria-label="Pick a date"
              >
                <CalendarIcon size={11} strokeWidth={1.5} className="text-muted-foreground" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" sideOffset={6} className="w-auto p-0">
              <Calendar
                mode="single"
                selected={selectedAsDate}
                onSelect={(d) => {
                  if (d) {
                    onSelectDate(formatDateForApi(d));
                    setCalendarOpen(false);
                  }
                }}
                modifiers={{ hasEntries: (d) => activeDateSet.has(formatDateForApi(d)) }}
                modifiersClassNames={{ hasEntries: "font-semibold text-primary" }}
                disabled={(d) => d > new Date()}
              />
            </PopoverContent>
          </Popover>
          <button
            onClick={() => canOlder && onSelectDate(dates[currentIndex + 1].date)}
            disabled={!canOlder}
            className="h-5 w-5 rounded hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center justify-center"
            title="Older date"
          >
            <ChevronDown size={11} strokeWidth={1.5} className="text-muted-foreground" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && (
          <div className="flex items-center justify-center py-8">
            <div className="text-[11px] text-muted-foreground">Loading…</div>
          </div>
        )}
        {!loading && dates.length === 0 && (
          <div className="px-3 py-6 text-center">
            <p className="text-[11px] text-muted-foreground">No entries yet</p>
            <p className="text-[10px] text-muted-foreground/70 mt-1">
              Add entries to see dates here
            </p>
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
                "relative w-full text-left px-3 py-2.5 border-b border-border last:border-b-0 transition-colors",
                isSelected
                  ? "bg-secondary/60"
                  : "hover:bg-secondary/30"
              )}
            >
              {isSelected && (
                <span
                  aria-hidden
                  className="absolute left-0 top-2 bottom-2 w-[2px] rounded-r bg-primary"
                />
              )}
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <span className={cn(
                  "text-[12px] font-medium",
                  isSelected ? "text-foreground" : "text-foreground"
                )}>
                  {formatDateLabel(entry.date)}
                </span>
                {isToday && (
                  <span className="text-[9px] font-semibold bg-primary text-primary-foreground px-1 h-4 rounded inline-flex items-center leading-none flex-shrink-0">
                    TODAY
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground">
                  {entry.count} {entry.count === 1 ? "entry" : "entries"}
                </span>
                <AmountDisplay
                  amount={entry.total_net_payable}
                  size="sm"
                  className="text-[10px]"
                  muted={!isSelected}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
