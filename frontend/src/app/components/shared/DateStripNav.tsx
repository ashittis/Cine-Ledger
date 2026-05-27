"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/app/lib/api";
import { formatDateForApi, todayISO } from "@/app/lib/formatters";
import { Calendar } from "@/app/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { cn } from "@/app/components/ui/utils";
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from "lucide-react";

interface DateEntry {
  date: string;
  count: number;
}

interface Props {
  projectId: string;
  selectedDate: string;
  onSelectDate: (d: string) => void;
  refreshKey?: number;
}

function parseISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function addDays(iso: string, days: number): string {
  const d = parseISO(iso);
  d.setDate(d.getDate() + days);
  return formatDateForApi(d);
}

function shortLabel(iso: string): { weekday: string; date: string } {
  const d = parseISO(iso);
  return {
    weekday: d.toLocaleDateString("en-IN", { weekday: "short" }),
    date: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
  };
}

export function DateStripNav({ projectId, selectedDate, onSelectDate, refreshKey }: Props) {
  const [dates, setDates] = useState<DateEntry[]>([]);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const today = todayISO();

  // Map date → entry count for chip dots and calendar highlights.
  const countByDate = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of dates) m.set(d.date, d.count);
    return m;
  }, [dates]);

  const selectedAsDate = useMemo(() => parseISO(selectedDate), [selectedDate]);

  useEffect(() => {
    if (!projectId) return;
    api
      .get<DateEntry[]>(`/projects/${projectId}/entry-dates`)
      .then(setDates)
      .catch(() => setDates([]));
  }, [projectId, refreshKey]);

  const prev = addDays(selectedDate, -1);
  const next = addDays(selectedDate, 1);
  const canGoForward = next <= today;

  const Chip = ({ date, active }: { date: string; active?: boolean }) => {
    const { weekday, date: dateLabel } = shortLabel(date);
    const count = countByDate.get(date) ?? 0;
    const isToday = date === today;
    return (
      <button
        onClick={() => onSelectDate(date)}
        className={cn(
          "relative flex flex-col items-center justify-center px-3 h-9 min-w-[96px] rounded-md border transition-colors whitespace-nowrap",
          active
            ? "border-foreground bg-foreground text-background"
            : "border-border bg-card hover:bg-secondary text-foreground",
        )}
        title={`${weekday} ${dateLabel}${count > 0 ? ` · ${count} entr${count === 1 ? "y" : "ies"}` : ""}${isToday ? " (Today)" : ""}`}
      >
        <span className={cn(
          "text-[10px] uppercase tracking-wide leading-none",
          active ? "text-background/70" : "text-muted-foreground",
        )}>
          {isToday ? "Today" : weekday}
        </span>
        <span className="text-[12px] font-semibold leading-tight mt-0.5">{dateLabel}</span>
        {count > 0 && (
          <span
            aria-hidden
            className={cn(
              "absolute top-1 right-1.5 h-1.5 w-1.5 rounded-full",
              active ? "bg-background" : "bg-primary",
            )}
            title={`${count} entr${count === 1 ? "y" : "ies"}`}
          />
        )}
      </button>
    );
  };

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={() => onSelectDate(prev)}
        className="h-9 w-7 rounded-md border border-border bg-card hover:bg-secondary flex items-center justify-center transition-colors"
        title="Previous day"
      >
        <ChevronLeft size={14} strokeWidth={1.5} className="text-muted-foreground" />
      </button>

      <Chip date={prev} />
      <Chip date={selectedDate} active />
      <Chip date={next} />

      <button
        onClick={() => canGoForward && onSelectDate(next)}
        disabled={!canGoForward}
        className="h-9 w-7 rounded-md border border-border bg-card hover:bg-secondary flex items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        title="Next day"
      >
        <ChevronRight size={14} strokeWidth={1.5} className="text-muted-foreground" />
      </button>

      <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
        <PopoverTrigger asChild>
          <button
            className="h-9 w-7 rounded-md border border-border bg-card hover:bg-secondary flex items-center justify-center transition-colors ml-0.5"
            title="Pick a date"
            aria-label="Pick a date"
          >
            <CalendarIcon size={13} strokeWidth={1.5} className="text-muted-foreground" />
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
            modifiers={{ hasEntries: (d) => countByDate.has(formatDateForApi(d)) }}
            modifiersClassNames={{ hasEntries: "font-semibold text-primary" }}
            disabled={(d) => d > new Date()}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
