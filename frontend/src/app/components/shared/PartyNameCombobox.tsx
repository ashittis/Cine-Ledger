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
  /** Clear the cell (only ever called with ""). Vendors must be registered —
   * free-typed names are NOT accepted. */
  onType: (name: string) => void;
  placeholder?: string;
  /** Borderless EditableSheet-cell look. */
  bare?: boolean;
}

const MAX_SUGGESTIONS = 50;

/**
 * Vendor picker for the PR sheet. SELECT-ONLY: it searches every registered
 * vendor (budget line) but does NOT let the user invent a new one by typing —
 * vendors must be created first in Vendor Registration. An empty box clears
 * the cell.
 */
export function PartyNameCombobox({
  value,
  lines,
  onPick,
  onType,
  placeholder = "Type vendor name…",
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

  // Select-only: typing never creates a vendor. Only an emptied box clears the
  // cell; any other typed text is ignored on close (the user must pick a match).
  const commitTyped = () => {
    if (query.trim() === "" && (value ?? "").trim() !== "") onType("");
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
              placeholder="Search registered vendors…"
              className="h-7 text-[12px]"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (filtered.length === 1) pick(filtered[0]);
                  // No single match → do nothing (vendors can't be created here).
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
                  ? <>No matching vendor. Register <span className="font-medium text-foreground">&quot;{query.trim()}&quot;</span> in Vendor Registration first.</>
                  : "No vendors registered yet."}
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
