"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { Input } from "@/app/components/ui/input";
import { Button } from "@/app/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/app/components/ui/select";
import { cn } from "@/app/components/ui/utils";
import { toast } from "sonner";
import { PHASES, DEFAULT_PHASE, type Phase } from "@/app/lib/expenseTaxonomy";

interface Props {
  value: string;
  onChange: (next: string) => void;
  options: string[];
  /** When provided, a sticky "+ Add new…" item appears at the bottom of the list.
   * For Head dropdowns (i.e. `requirePhaseOnAdd`), the second argument is the
   * production phase the user picked in the inline form. */
  onAdd?: (name: string, phase?: Phase) => Promise<void>;
  placeholder?: string;
  /** Shown above the input when "+ Add new…" is active. e.g. "New head of expense". */
  addLabel?: string;
  /** When true, the inline add form requires picking a production phase
   * before save (used for Head-of-Expense dropdowns). Sub-head dropdowns
   * leave this false — sub-heads inherit their parent head's phase. */
  requirePhaseOnAdd?: boolean;
  disabled?: boolean;
  className?: string;
  /** When true, opens with the trigger looking like a borderless EditableSheet cell. */
  bare?: boolean;
}

/**
 * Project-scoped taxonomy dropdown. Renders a typeahead list of existing options
 * plus an optional "+ Add new…" footer that lets the user create a value
 * inline. Designed to replace the native `<select>` on Head/Sub-Head fields.
 */
export function TaxonomyDropdown({
  value,
  onChange,
  options,
  onAdd,
  placeholder = "Select…",
  addLabel = "new value",
  requirePhaseOnAdd,
  disabled,
  className,
  bare,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhase, setNewPhase] = useState<Phase>(DEFAULT_PHASE);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const addInputRef = useRef<HTMLInputElement>(null);

  // Reset transient state when the popover closes.
  useEffect(() => {
    if (!open) {
      setQuery("");
      setAdding(false);
      setNewName("");
      setNewPhase(DEFAULT_PHASE);
    }
  }, [open]);

  useEffect(() => {
    if (adding) {
      // Pre-fill the input with whatever the user typed in the filter.
      setNewName((q) => (q ? q : query));
      requestAnimationFrame(() => addInputRef.current?.focus());
    }
  }, [adding]); // eslint-disable-line react-hooks/exhaustive-deps

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? options.filter((o) => o.toLowerCase().includes(normalizedQuery))
    : options;

  const handlePick = (opt: string) => {
    onChange(opt);
    setOpen(false);
  };

  const submitAdd = async () => {
    const name = newName.trim();
    if (!name) return;
    if (!onAdd) return;
    if (options.some((o) => o.toLowerCase() === name.toLowerCase())) {
      toast.error(`"${name}" already exists`);
      return;
    }
    setBusy(true);
    try {
      await onAdd(name, requirePhaseOnAdd ? newPhase : undefined);
      onChange(name);
      setOpen(false);
      toast.success(`Added "${name}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save";
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover open={open && !disabled} onOpenChange={(o) => !disabled && setOpen(o)}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            bare
              ? "w-full flex items-center justify-between gap-2 bg-transparent outline-none text-left text-[13px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              : "w-full h-8 px-2.5 flex items-center justify-between gap-2 rounded-md border border-border bg-card text-[13px] hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-60",
            className,
          )}
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value || placeholder}
          </span>
          <ChevronDown
            size={13}
            strokeWidth={1.5}
            className="text-muted-foreground flex-shrink-0"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="p-0 w-[var(--radix-popover-trigger-width)] min-w-[220px]"
        onOpenAutoFocus={(e) => {
          // Focus our own input rather than the first item.
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        {!adding ? (
          <div className="flex flex-col max-h-[300px]">
            <div className="px-2 pt-2 pb-1.5 border-b border-border">
              <Input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type to filter…"
                className="h-7 text-[12px]"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filtered.length === 1) {
                    handlePick(filtered[0]);
                  }
                }}
              />
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <p className="px-3 py-2 text-[12px] text-muted-foreground">
                  No matching options.
                </p>
              ) : (
                filtered.map((opt) => {
                  const isSelected = opt === value;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handlePick(opt)}
                      className={cn(
                        "w-full flex items-center gap-2 px-2.5 py-1.5 text-[12px] text-left hover:bg-secondary transition-colors",
                        isSelected && "bg-secondary/60 text-foreground font-medium",
                      )}
                    >
                      <span className="flex-1 truncate">{opt}</span>
                      {isSelected && (
                        <Check size={12} strokeWidth={1.5} className="text-primary flex-shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
            {onAdd && (
              <div className="border-t border-border">
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="w-full flex items-center gap-2 px-2.5 py-2 text-[12px] text-primary hover:bg-secondary transition-colors"
                >
                  <Plus size={12} strokeWidth={1.75} />
                  Add new {addLabel}…
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="p-3 space-y-2">
            <p className="text-[11px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
              New {addLabel}
            </p>
            <Input
              ref={addInputRef}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Name"
              className="h-8 text-[13px]"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void submitAdd();
                } else if (e.key === "Escape") {
                  setAdding(false);
                }
              }}
            />
            {requirePhaseOnAdd && (
              <div className="space-y-1">
                <p className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
                  Production Phase
                </p>
                <Select
                  value={newPhase}
                  onValueChange={(v) => setNewPhase(v as Phase)}
                >
                  <SelectTrigger className="h-8 text-[12px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PHASES.map((p) => (
                      <SelectItem key={p} value={p} className="text-[12px]">
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex items-center gap-2 justify-end pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setAdding(false)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={submitAdd}
                disabled={busy || !newName.trim()}
              >
                {busy ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
