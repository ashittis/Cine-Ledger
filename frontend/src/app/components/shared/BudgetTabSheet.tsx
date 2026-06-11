"use client";

import { useMemo } from "react";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import type { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { Trash2 } from "lucide-react";

type ProjectTaxonomy = ReturnType<typeof useProjectTaxonomy>;

const inr = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(n) || 0);

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

export const UNIT_OPTIONS = [
  "Day", "Package", "LS", "Trip", "Flat", "Month", "Monthly",
] as const;

export interface BudgetRow {
  _key: number;
  id?: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  location: string | null;
  unit: string | null;
  no_of_units: number | null;
  qty_per_units: number | null;
  rate: number | null;
  budgeted_amount: number | null;
  vendor_name: string;
  description: string;
  pan_number: string;
  gst_number: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  paid_amount: number | null;
  balance: number | null;
  entry_count: number;
  extra: Record<string, unknown>;
}

interface Props {
  rows: BudgetRow[];
  /** Heads this tab is responsible for — used when adding new rows to auto-set head. */
  heads: string[];
  /** Active location for this view; null when the tab isn't by_location. */
  location: string | null;
  taxonomy: ProjectTaxonomy;
  onCellChange: (rowKey: string | number, field: string, value: unknown) => void;
  onDeleteRow: (row: BudgetRow) => void;
  storageKey: string;
  extraCols?: SheetColumn<BudgetRow>[];
}

/**
 * Reusable per-tab budget editor. Columns are SVC-format:
 *   Sub-Head | Particular | Unit | No of Units | Qty | Rate | Amount |
 *   Paid | Balance | Vendor | PAN | GST | Beneficiary | Account | IFSC | Notes
 *
 * Amount is shown as a regular editable number cell so the user can override
 * the computed value for flat-fee / package lines. When left at the derived
 * value (units × qty × rate), it's still stored as budgeted_amount — the
 * backend re-derives if any of (units, qty, rate) change.
 *
 * Rows are grouped by `sub_head_of_expense` via EditableSheet.sectionOf so
 * sub-head section headers render between groups.
 */
export function BudgetTabSheet({
  rows, taxonomy, onCellChange, onDeleteRow, storageKey, extraCols = [],
}: Props) {
  const columns = useMemo<SheetColumn<BudgetRow>[]>(() => [
    {
      key: "sub_head_of_expense", header: "Sub-Head", type: "select", width: 200,
      placeholder: "Select…",
      options: (r) => taxonomy.getSubheads(r.head_of_expense),
      locked: (r) => !!r.id,
      cellClass: "font-medium",
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown
          bare
          value={typeof value === "string" ? value : ""}
          options={taxonomy.getSubheads(row.head_of_expense)}
          onChange={(next) => onChange(next)}
          onAdd={
            row.head_of_expense
              ? async (name) => { await taxonomy.addSubhead(row.head_of_expense, name); }
              : undefined
          }
          placeholder={row.head_of_expense ? "Select…" : "Head missing"}
          addLabel="sub head"
          disabled={!row.head_of_expense}
        />
      ),
    },
    {
      key: "particular_name", header: "Particular", type: "text", width: 220,
      placeholder: "e.g. Story work / Research",
      locked: (r) => !!r.id,
      cellClass: "font-semibold",
    },
    {
      key: "unit", header: "Unit", type: "select", width: 100,
      placeholder: "—",
      options: () => [...UNIT_OPTIONS],
    },
    { key: "no_of_units", header: "No of Units", type: "number", width: 100, placeholder: "0" },
    { key: "qty_per_units", header: "Qty Per Units", type: "number", width: 110, placeholder: "0" },
    { key: "rate", header: "Rate", type: "number", money: true, width: 110, placeholder: "0.00" },
    {
      key: "budgeted_amount", header: "Amount", type: "number", money: true, width: 140,
      placeholder: "0.00",
      cellClass: (r) => {
        // Italic + dim when Amount matches the auto-computed product (i.e. user
        // has not overridden). When user types a custom Amount, show plain text.
        const derived = num(r.no_of_units) * num(r.qty_per_units) * num(r.rate);
        const stored = num(r.budgeted_amount);
        const isDerived = derived > 0 && Math.abs(derived - stored) < 0.005;
        return isDerived
          ? "font-semibold italic text-muted-foreground bg-secondary/40"
          : "font-semibold";
      },
    },
    {
      key: "paid", header: "Paid", type: "computed", width: 130,
      format: (v) => v === null || v === undefined ? "—" : inr(v),
      compute: (r) => r.paid_amount,
    },
    {
      key: "balance", header: "Balance", type: "computed", width: 140,
      cellClass: "font-semibold",
      format: (v) => v === null || v === undefined ? "—" : inr(v),
      compute: (r) => (r.id ? num(r.budgeted_amount) - num(r.paid_amount) : null),
    },
    { key: "vendor_name", header: "Vendor / Party", type: "text", width: 180, placeholder: "Type…" },
    { key: "description", header: "Notes", type: "text", width: 220, placeholder: "Remarks…" },
    { key: "pan_number", header: "PAN", type: "text", width: 130 },
    { key: "gst_number", header: "GST No.", type: "text", width: 160 },
    { key: "bank_account_name", header: "Beneficiary", type: "text", width: 160 },
    { key: "bank_account_number", header: "Account No.", type: "text", width: 150 },
    { key: "ifsc_code", header: "IFSC", type: "text", width: 130 },
    ...extraCols,
    {
      key: "_actions", header: "", type: "action", width: 48,
      render: (r) => (
        <button
          onClick={() => onDeleteRow(r)}
          className="h-6 w-6 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive inline-flex items-center justify-center"
          title="Delete line"
        >
          <Trash2 size={12} strokeWidth={1.5} />
        </button>
      ),
    },
  ], [taxonomy, onDeleteRow, extraCols]);

  return (
    <EditableSheet<BudgetRow>
      columns={columns}
      rows={rows}
      rowKey={(r) => r._key}
      onCellChange={onCellChange}
      sectionOf={(r) => r.sub_head_of_expense || "—"}
      storageKey={storageKey}
    />
  );
}
