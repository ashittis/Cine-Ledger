"use client";

import { useMemo } from "react";
import type { BudgetRow } from "@/app/components/shared/BudgetTabSheet";
import type { ProjectLocation } from "@/app/hooks/useProjectLocations";
import { SheetViewport } from "@/app/components/shared/sheet/SheetViewport";
import { useResizableColumns } from "@/app/components/shared/sheet/useResizableColumns";
import { useResizableRows } from "@/app/components/shared/sheet/useResizableRows";

const fmt = (n: number) =>
  n === 0 ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

interface Props {
  /** All rows for this tab (already filtered to the tab's heads). */
  rows: BudgetRow[];
  locations: ProjectLocation[];
}

/**
 * Read-only matrix for location-aware tabs (Shooting / Art / Action / Songs).
 * Rows = heads, Columns = locations + Total. Mirrors the Excel "Shooting Top
 * Sheet". Computed client-side from the rows already loaded for the tab.
 */
export function BudgetTopSheet({ rows, locations }: Props) {
  const { headNames, matrix, locTotals, grand } = useMemo(() => {
    const headNames = Array.from(new Set(rows.map((r) => r.head_of_expense))).sort();
    const locNames = locations.map((l) => l.name);
    const matrix: Record<string, Record<string, number>> = {};
    const locTotals: Record<string, number> = {};
    for (const ln of locNames) locTotals[ln] = 0;
    for (const h of headNames) {
      matrix[h] = {};
      for (const ln of locNames) matrix[h][ln] = 0;
    }
    let grand = 0;
    for (const r of rows) {
      const amt = Number(r.budgeted_amount) || 0;
      const loc = r.location || "";
      if (!matrix[r.head_of_expense]) continue;
      if (!(loc in matrix[r.head_of_expense])) continue;
      matrix[r.head_of_expense][loc] += amt;
      locTotals[loc] += amt;
      grand += amt;
    }
    return { headNames, matrix, locTotals, grand };
  }, [rows, locations]);

  const columnIds = useMemo(
    () => ["head", ...locations.map((l) => `loc:${l.name}`), "total"],
    [locations],
  );
  const colResize = useResizableColumns({
    storageKey: "budget-top-sheet",
    columnIds,
    defaultWidths: { head: 200, total: 130 },
  });
  const rowResize = useResizableRows({
    storageKey: "budget-top-sheet",
    defaultHeight: 32,
  });

  if (locations.length === 0) {
    return (
      <div className="p-6 text-[12px] text-muted-foreground">
        Add a location first to see the Top Sheet matrix.
      </div>
    );
  }

  const dayHeader = (l: ProjectLocation) =>
    `Shoot ${l.shoot_days} · Light ${l.light_days} · Travel ${l.travel_days} · Break ${l.break_days}`;

  return (
    <SheetViewport storageKey="budget-top-sheet">
    <div className="p-6 overflow-x-auto">
      <div className="inline-block min-w-full bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
        <table className="w-full text-[12px]">
          <colgroup>{colResize.Colgroup}</colgroup>
          <thead className="sticky top-0 z-10">
            <tr className="bg-secondary border-b border-border">
              <th className="relative text-left px-4 py-2 text-[10px] uppercase tracking-[0.06em] font-semibold text-muted-foreground bg-secondary">
                Account Group
                <span {...colResize.getHandleProps("head")}
                  className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-emerald-600/40" />
              </th>
              {locations.map((l) => (
                <th key={l.name} className="relative text-right px-4 py-2 text-[10px] uppercase tracking-[0.06em] font-semibold text-muted-foreground bg-secondary" title={dayHeader(l)}>
                  {l.name}
                  <span {...colResize.getHandleProps(`loc:${l.name}`)}
                    className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-emerald-600/40" />
                </th>
              ))}
              <th className="relative text-right px-4 py-2 text-[10px] uppercase tracking-[0.06em] font-semibold text-muted-foreground bg-secondary">
                Total
                <span {...colResize.getHandleProps("total")}
                  className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-emerald-600/40" />
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {headNames.map((h) => {
              const total = locations.reduce((s, l) => s + matrix[h][l.name], 0);
              const rProps = rowResize.getRowProps(h);
              return (
                <tr key={h} className="hover:bg-secondary/30 transition-colors" style={rProps.style}>
                  <td className="relative px-4 py-2 font-medium text-foreground whitespace-nowrap">
                    {h}
                    <span {...rowResize.getHandleProps(h)}
                      className="absolute left-0 right-0 bottom-0 h-1 cursor-row-resize hover:bg-emerald-600/40 z-10" />
                  </td>
                  {locations.map((l) => (
                    <td key={l.name} className="px-4 py-2 text-right font-mono tabular-nums text-foreground">
                      {fmt(matrix[h][l.name])}
                    </td>
                  ))}
                  <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold text-foreground">
                    {fmt(total)}
                  </td>
                </tr>
              );
            })}
            {headNames.length === 0 && (
              <tr>
                <td colSpan={locations.length + 2} className="px-4 py-6 text-center text-muted-foreground">
                  No budget lines for this tab yet.
                </td>
              </tr>
            )}
          </tbody>
          {headNames.length > 0 && (
            <tfoot>
              <tr className="bg-secondary/30 border-t-2 border-border">
                <td className="px-4 py-2 font-semibold uppercase tracking-wide text-[11px]">Total</td>
                {locations.map((l) => (
                  <td key={l.name} className="px-4 py-2 text-right font-mono tabular-nums font-semibold">
                    {fmt(locTotals[l.name])}
                  </td>
                ))}
                <td className="px-4 py-2 text-right font-mono tabular-nums font-bold text-foreground">
                  {fmt(grand)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
    </SheetViewport>
  );
}
