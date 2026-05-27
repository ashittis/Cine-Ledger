"use client";

import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { cn } from "@/app/components/ui/utils";

export interface BudgetLineSearchRow {
  id: string;
  project_id: string;
  project_name: string;
  project_code: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  budgeted_amount: number | string;
  vendor_name: string;
  pan_number: string;
  gst_number: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  description: string;
}

interface Props {
  rows: BudgetLineSearchRow[];
  onRowClick: (row: BudgetLineSearchRow) => void;
}

const COLS = [
  { label: "Project", w: "w-32", align: "text-left" },
  { label: "Head", w: "w-40", align: "text-left" },
  { label: "Sub Head", w: "w-40", align: "text-left" },
  { label: "Particular", w: "w-44", align: "text-left" },
  { label: "Budgeted", w: "w-32", align: "text-right" },
  { label: "Vendor / Party", w: "w-40", align: "text-left" },
  { label: "PAN", w: "w-28", align: "text-left" },
  { label: "GST", w: "w-36", align: "text-left" },
  { label: "Beneficiary", w: "w-40", align: "text-left" },
  { label: "Account", w: "w-36", align: "text-left" },
  { label: "IFSC", w: "w-32", align: "text-left" },
];

export function BudgetLineSearchRows({ rows, onRowClick }: Props) {
  if (rows.length === 0) {
    return (
      <div className="px-6 py-12 text-center text-[12px] text-muted-foreground">
        No matching budget lines.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1200px]">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b border-border">
            {COLS.map((h) => (
              <th
                key={h.label}
                className={cn(
                  "px-3 h-8 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-card whitespace-nowrap",
                  h.w,
                  h.align,
                )}
              >
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className="group border-b border-border hover:bg-secondary/30 cursor-pointer transition-colors"
              onClick={() => onRowClick(row)}
            >
              <td className="px-3 py-2.5">
                <p className="text-[13px] font-medium text-foreground truncate max-w-[120px]">
                  {row.project_name}
                </p>
                <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
                  {row.project_code}
                </p>
              </td>
              <td className="px-3 py-2.5 text-[12px] text-muted-foreground truncate max-w-[160px]">
                {row.head_of_expense}
              </td>
              <td className="px-3 py-2.5 text-[12px] text-muted-foreground truncate max-w-[160px]">
                {row.sub_head_of_expense}
              </td>
              <td className="px-3 py-2.5 text-[13px] text-foreground font-medium truncate max-w-[180px]">
                {row.particular_name}
              </td>
              <td className="px-3 py-2.5 text-right">
                <AmountDisplay amount={row.budgeted_amount} size="sm" />
              </td>
              <td className="px-3 py-2.5 text-[13px] text-foreground truncate max-w-[160px]">
                {row.vendor_name || <span className="text-muted-foreground">—</span>}
              </td>
              <td className="px-3 py-2.5 text-[12px] text-muted-foreground font-mono tabular-nums truncate max-w-[120px]">
                {row.pan_number || "—"}
              </td>
              <td className="px-3 py-2.5 text-[12px] text-muted-foreground font-mono tabular-nums truncate max-w-[150px]">
                {row.gst_number || "—"}
              </td>
              <td className="px-3 py-2.5 text-[12px] text-foreground truncate max-w-[160px]">
                {row.bank_account_name || <span className="text-muted-foreground">—</span>}
              </td>
              <td className="px-3 py-2.5 text-[12px] text-muted-foreground font-mono tabular-nums truncate max-w-[140px]">
                {row.bank_account_number || "—"}
              </td>
              <td className="px-3 py-2.5 text-[12px] text-muted-foreground font-mono tabular-nums truncate max-w-[130px]">
                {row.ifsc_code || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
