"use client";

import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { formatINR, formatINROrDash } from "@/app/lib/formatters";
import { FileSpreadsheet } from "lucide-react";
import { cn } from "@/app/components/ui/utils";
import { SheetViewport } from "@/app/components/shared/sheet/SheetViewport";

/** One aggregated row — a budget-line particular that has at least one
 * stamped-but-unreleased entry on the project. */
export interface PendingPRAggregateRow {
  budget_line_id: string | null;
  head_of_expense: string | null;
  sub_head_of_expense: string | null;
  particular_name: string | null;
  vendor_name: string | null;
  budgeted: string;   // Decimal-as-string from the API
  paid: string;       // released only
  pending: string;
  remaining: string;  // budgeted - paid - pending
  pending_entry_count: number;
}

interface Props {
  rows: PendingPRAggregateRow[];
  stickyLeft?: string;
}

const COLS: { id: string; label: string; w: number; align: "left" | "right" | "center" }[] = [
  { id: "head",        label: "Head",        w: 200, align: "left"   },
  { id: "particular",  label: "Particular",  w: 240, align: "left"   },
  { id: "budgeted",    label: "Budgeted",    w: 140, align: "right"  },
  { id: "paid",        label: "Paid",        w: 140, align: "right"  },
  { id: "pending",     label: "Pending",     w: 140, align: "right"  },
  { id: "remaining",   label: "Remaining",   w: 140, align: "right"  },
  { id: "count",       label: "# Entries",   w: 90,  align: "center" },
];

export function PendingPRTable({ rows, stickyLeft }: Props) {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
        <FileSpreadsheet size={20} strokeWidth={1.5} className="opacity-50" />
        <p className="text-[13px] font-medium mt-3 text-foreground">No pending payment requisitions</p>
        <p className="text-[11px] mt-1">Particulars with unreleased payments will appear here</p>
      </div>
    );
  }

  const totals = rows.reduce(
    (acc, r) => {
      acc.budgeted  += Number(r.budgeted);
      acc.paid      += Number(r.paid);
      acc.pending   += Number(r.pending);
      acc.remaining += Number(r.remaining);
      return acc;
    },
    { budgeted: 0, paid: 0, pending: 0, remaining: 0 },
  );

  return (
    <>
      <SheetViewport storageKey="pending-pr-table">
        <div className="pb-20">
          <div className="overflow-x-auto">
            <table className="w-full" style={{ minWidth: COLS.reduce((s, c) => s + c.w, 0) }}>
              <colgroup>
                {COLS.map((c) => <col key={c.id} style={{ width: c.w }} />)}
              </colgroup>
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b border-border">
                  {COLS.map((c) => (
                    <th
                      key={c.id}
                      className={cn(
                        "px-3 h-8 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-card whitespace-nowrap",
                        c.align === "right" ? "text-right"
                          : c.align === "center" ? "text-center"
                          : "text-left",
                      )}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const remaining = Number(row.remaining);
                  return (
                    <tr
                      key={row.budget_line_id ?? "__unlinked__"}
                      className="border-b border-border hover:bg-secondary/30 transition-colors"
                    >
                      <td className="px-3 py-2.5 text-[12px] text-muted-foreground truncate">
                        {row.head_of_expense || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-[13px] text-foreground">
                        <div className="flex flex-col leading-tight">
                          <span className="truncate font-medium">
                            {row.particular_name || "—"}
                          </span>
                          {row.vendor_name && (
                            <span className="truncate text-[11px] text-muted-foreground">
                              {row.vendor_name}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <AmountDisplay
                          amount={row.budgeted}
                          size="sm"
                          muted={!Number(row.budgeted)}
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <AmountDisplay
                          amount={row.paid}
                          size="sm"
                          muted={!Number(row.paid)}
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <AmountDisplay
                          amount={row.pending}
                          size="sm"
                          className="font-medium"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span
                          className={cn(
                            "font-mono tabular-nums text-[12px] font-medium",
                            remaining < 0 ? "text-danger" : "text-foreground",
                          )}
                        >
                          {formatINROrDash(row.remaining)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center text-[12px] font-mono tabular-nums text-muted-foreground">
                        {row.pending_entry_count}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </SheetViewport>

      {/* Sticky totals strip — particulars-level aggregates only. */}
      <div
        className={cn(
          "fixed bottom-0 right-0 bg-foreground text-background px-6 h-11 flex items-center gap-6 text-[12px] z-10 border-t border-border overflow-x-auto",
          stickyLeft ?? "left-[220px]",
        )}
      >
        <span className="text-background/60 font-mono tabular-nums whitespace-nowrap">
          {rows.length} {rows.length === 1 ? "particular" : "particulars"}
        </span>
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="text-background/60">Budgeted</span>
          <span className="font-mono tabular-nums">{formatINR(totals.budgeted)}</span>
        </div>
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="text-background/60">Paid</span>
          <span className="font-mono tabular-nums">{formatINR(totals.paid)}</span>
        </div>
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="text-background/60">Pending</span>
          <span className="font-mono tabular-nums">{formatINR(totals.pending)}</span>
        </div>
        <div className="flex items-center gap-1.5 ml-auto whitespace-nowrap">
          <span className="text-background/60">Remaining</span>
          <span
            className={cn(
              "font-mono tabular-nums font-semibold text-[14px]",
              totals.remaining < 0 && "text-danger",
            )}
          >
            {formatINR(totals.remaining)}
          </span>
        </div>
      </div>
    </>
  );
}
