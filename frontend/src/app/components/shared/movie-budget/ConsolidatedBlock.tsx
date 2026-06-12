"use client";

import { useMemo } from "react";
import type { MBSection } from "./MovieBudgetSection";

const fmtINR = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 2,
  }).format(Number(n) || 0);

interface Props {
  /** The tab's LOCATION_BLOCK sections (saved state). */
  sections: MBSection[];
  /** PAID-PR spend per head → sub (from the workbook response). */
  spentByHeadSub: Record<string, Record<string, number>>;
}

interface ConsRow {
  acct: string | null;
  head: string;
  sub: string;
  total: number;
  spent: number;
}

/**
 * Read-only rollup across a tab's location blocks: each sub-head once, with
 * Total = Σ amounts across all blocks, Spent = PAID-PR spend for that
 * (head, sub), Remaining = Total − Spent. Rendered client-side — nothing is
 * stored. SPENT can only be consolidated: PRs carry head + sub-head, not the
 * location heading.
 */
export function ConsolidatedBlock({ sections, spentByHeadSub }: Props) {
  const { rows, totals } = useMemo(() => {
    const byKey = new Map<string, ConsRow>();
    for (const sec of sections) {
      for (const r of sec.rows) {
        if (r.row_type !== "DATA" || !r.head_of_expense || !r.sub_head_of_expense) continue;
        const key = `${r.head_of_expense}␟${r.sub_head_of_expense}`;
        const cur = byKey.get(key);
        const amt = Number(r.amount ?? 0) || 0;
        if (cur) {
          cur.total += amt;
        } else {
          byKey.set(key, {
            acct: r.acct_number ?? null,
            head: r.head_of_expense,
            sub: r.sub_head_of_expense,
            total: amt,
            spent: Number(spentByHeadSub[r.head_of_expense]?.[r.sub_head_of_expense] ?? 0) || 0,
          });
        }
      }
    }
    const rows = [...byKey.values()];
    const totals = rows.reduce(
      (acc, r) => ({ total: acc.total + r.total, spent: acc.spent + r.spent }),
      { total: 0, spent: 0 },
    );
    return { rows, totals };
  }, [sections, spentByHeadSub]);

  if (rows.length === 0) return null;

  return (
    <section className="bg-card border border-border rounded-lg overflow-hidden">
      <header className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-emerald-50/60">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-foreground">
          Consolidated Total — all locations
        </h3>
        <span
          className="text-[11px] text-muted-foreground"
          title="Spent is matched by head + sub-head from PAID PRs; PRs don't know location headings, so spend only exists at this consolidated level."
        >
          Total across blocks · Spent from PAID PRs
        </span>
      </header>
      <table className="w-full text-[12px]">
        <thead>
          <tr className="bg-secondary/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className="px-3 py-1.5 w-20">Code</th>
            <th className="px-3 py-1.5">Sub Head</th>
            <th className="px-3 py-1.5 text-right w-40">Total Amount</th>
            <th className="px-3 py-1.5 text-right w-40">Spent</th>
            <th className="px-3 py-1.5 text-right w-40">Remaining</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.head}-${r.sub}`} className="border-t border-border/60">
              <td className="px-3 py-1.5 font-mono text-muted-foreground">{r.acct ?? "—"}</td>
              <td className="px-3 py-1.5">{r.sub}</td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                {r.total ? fmtINR(r.total) : "—"}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                {r.spent ? fmtINR(r.spent) : "—"}
              </td>
              <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${r.total - r.spent < 0 ? "text-red-600 font-semibold" : ""}`}>
                {r.total || r.spent ? fmtINR(r.total - r.spent) : "—"}
              </td>
            </tr>
          ))}
          <tr className="border-t border-border bg-emerald-50 font-semibold">
            <td className="px-3 py-1.5" />
            <td className="px-3 py-1.5">TOTAL</td>
            <td className="px-3 py-1.5 text-right font-mono tabular-nums">{fmtINR(totals.total)}</td>
            <td className="px-3 py-1.5 text-right font-mono tabular-nums">{fmtINR(totals.spent)}</td>
            <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${totals.total - totals.spent < 0 ? "text-red-600" : ""}`}>
              {fmtINR(totals.total - totals.spent)}
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
