"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { Input } from "@/app/components/ui/input";
import { cn } from "@/app/components/ui/utils";
import type { BudgetLine } from "@/app/lib/expenseTaxonomy";

interface Props {
  value: string;
  /** All of the project's budget lines — suggestions span every Head/Sub. */
  lines: BudgetLine[];
  /** User picked an existing budget line — caller auto-loads its Head/Sub/etc. */
  onPick: (line: BudgetLine) => void;
  /** User committed free-typed text (no pick) — a new party name. */
  onType: (name: string) => void;
  placeholder?: string;
  /** Borderless EditableSheet-cell look. */
  bare?: boolean;
}

const MAX_SUGGESTIONS = 50;

/**
 * Free-type combobox for the Party Name (particular) cell. Unlike the taxonomy
 * dropdown it is ALWAYS enabled (no need to pick Head/Sub first), searches
 * across ALL budget lines, and lets the user commit a brand-new name by simply
 * typing it (no "Add new" button — the new budget line is created on Save).
 */
export function PartyNameCombobox({
  value,
  lines,
  onPick,
  onType,
  placeholder = "Type party name…",
  bare,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Seed the filter with the current value each time it opens.
  useEffect(() => {
    if (open) setQuery(value ?? "");
  }, [open, value]);

  const normalized = query.trim().toLowerCase();
  const filtered = (
    normalized
      ? lines.filter((l) => l.particular_name.toLowerCase().includes(normalized))
      : lines
  ).slice(0, MAX_SUGGESTIONS);

  const pick = (line: BudgetLine) => {
    onPick(line);
    setOpen(false);
  };

  // Commit whatever was typed (when it differs from the current value) so the
  // user can just type and click away. Empty string clears the cell.
  const commitTyped = () => {
    const next = query.trim();
    if (next !== (value ?? "").trim()) onType(next);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (!o) commitTyped();
        setOpen(o);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            bare
              ? "w-full flex items-center justify-between gap-2 bg-transparent outline-none text-left text-[13px] cursor-pointer"
              : "w-full h-8 px-2.5 flex items-center justify-between gap-2 rounded-md border border-border bg-card text-[13px] hover:border-border-strong",
          )}
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value || placeholder}
          </span>
          <ChevronDown size={13} strokeWidth={1.5} className="text-muted-foreground flex-shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="p-0 w-[var(--radix-popover-trigger-width)] min-w-[260px]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <div className="flex flex-col max-h-[320px]">
          <div className="px-2 pt-2 pb-1.5 border-b border-border">
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type to search or add new…"
              className="h-7 text-[12px]"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (filtered.length === 1) pick(filtered[0]);
                  else { commitTyped(); setOpen(false); }
                } else if (e.key === "Escape") {
                  setOpen(false);
                }
              }}
            />
          </div>
          <div className="flex-1 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-2 text-[12px] text-muted-foreground">
                {query.trim()
                  ? <>No match — press Enter to use <span className="font-medium text-foreground">&quot;{query.trim()}&quot;</span> as a new party.</>
                  : "No budget lines yet."}
              </p>
            ) : (
              filtered.map((l) => {
                const isSelected = l.particular_name === value;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => pick(l)}
                    className={cn(
                      "w-full flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-secondary transition-colors",
                      isSelected && "bg-secondary/60",
                    )}
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block text-[12px] text-foreground truncate">{l.particular_name}</span>
                      <span className="block text-[10px] text-muted-foreground truncate">
                        {l.head_of_expense} / {l.sub_head_of_expense}
                      </span>
                    </span>
                    {isSelected && <Check size={12} strokeWidth={1.5} className="text-primary flex-shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
