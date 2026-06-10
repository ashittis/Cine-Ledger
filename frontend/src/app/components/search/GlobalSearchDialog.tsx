"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/app/components/ui/dialog";
import { SearchResultsTable, type SearchEntry, type VendorSummary } from "@/app/components/search/SearchResultsTable";
import { api } from "@/app/lib/api";

interface SearchResponse {
  budget_lines: unknown[];  // kept in payload for backwards-compat; unused
  entries: { entry: SearchEntry; project_name: string; project_code: string; code?: string | null }[];
  vendor_summaries: VendorSummary[];
  truncated: { budget_lines: boolean; entries: boolean };
}

const EMPTY: SearchResponse = {
  budget_lines: [],
  entries: [],
  vendor_summaries: [],
  truncated: { budget_lines: false, entries: false },
};

interface Props {
  open: boolean;
  onClose: () => void;
}

export function GlobalSearchDialog({ open, onClose }: Props) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [data, setData] = useState<SearchResponse>(EMPTY);
  const [loading, setLoading] = useState(false);

  // Reset state when reopened.
  useEffect(() => {
    if (open) {
      setQ("");
      setData(EMPTY);
      setLoading(false);
    }
  }, [open]);

  // Debounced search. Backend now only returns entries (budget-lines branch
  // removed) — frontend just renders the single result list.
  useEffect(() => {
    const needle = q.trim();
    if (needle.length < 2) {
      setData(EMPTY);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .get<SearchResponse>(
          `/search?q=${encodeURIComponent(needle)}&limit=20`,
          { fresh: true },
        )
        .then(setData)
        .catch(() => setData(EMPTY))
        .finally(() => setLoading(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  const entryCount = data.entries.length;
  const totalCount = entryCount + data.vendor_summaries.length;

  const handleEntryClick = (entry: SearchEntry) => {
    router.push(`/entries/${entry.id}`);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="sm:max-w-[1400px] max-h-[80vh] p-0 gap-0 flex flex-col overflow-hidden"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        {/* Search header */}
        <div className="flex items-center gap-3 h-12 px-4 border-b border-border flex-shrink-0">
          <Search size={15} strokeWidth={1.5} className="text-muted-foreground flex-shrink-0" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search vendors, particulars, descriptions, PAN…"
            className="flex-1 bg-transparent outline-none text-[13px] placeholder:text-muted-foreground"
          />
          <div className="flex items-center gap-3 flex-shrink-0">
            {q.length >= 2 && !loading && totalCount > 0 && (
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {totalCount} result{totalCount === 1 ? "" : "s"}
              </span>
            )}
            <kbd className="text-[10px] font-mono px-1 h-4 rounded bg-secondary text-muted-foreground border border-border flex items-center">
              esc
            </kbd>
            <button
              onClick={onClose}
              className="h-7 w-7 rounded hover:bg-secondary text-muted-foreground hover:text-foreground flex items-center justify-center"
              aria-label="Close"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          {q.trim().length < 2 ? (
            <div className="flex-1 flex items-center justify-center text-[12px] text-muted-foreground">
              Type at least 2 characters to search.
            </div>
          ) : loading ? (
            <div className="p-4 space-y-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-9 bg-secondary/40 rounded animate-pulse" />
              ))}
            </div>
          ) : totalCount === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[12px] text-muted-foreground">
              No matching Payment Requisitions.
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Single-section header (replaces the old Budget Lines /
                  Entries tab bar). The result list below mirrors the
                  Spreadsheet columns so the row can be scanned column-
                  for-column against the originating PR. */}
              <div className="border-b border-border bg-card h-9 px-4 flex items-center text-[12px] font-medium flex-shrink-0">
                Payment Requisition
                <span className="ml-1.5 text-muted-foreground font-mono tabular-nums">
                  {entryCount}
                  {data.truncated.entries && "+"}
                </span>
              </div>
              <SearchResultsTable
                entries={data.entries.map((r) => ({ ...r.entry, code: r.code ?? null }))}
                vendorSummaries={data.vendor_summaries}
                onRowClick={handleEntryClick}
              />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
