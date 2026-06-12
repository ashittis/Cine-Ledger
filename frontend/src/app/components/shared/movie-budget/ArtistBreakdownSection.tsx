"use client";

import { useMemo } from "react";

export interface ArtistBreakdownItem {
  budget_line_id: string;
  artist_name: string;
  sub_head_of_expense: string | null;
  budgeted_amount: number;
  spent: number;
  remaining: number;
}

const fmtINR = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 2,
  }).format(Number(n) || 0);

interface Props {
  items: ArtistBreakdownItem[];
}

/**
 * Read-only roster of the project's registered artists: every vendor
 * registered under head "Main Talent" lands here automatically, with
 * budgeted / spent (PAID PRs against that vendor) / remaining. Register or
 * edit artists from Vendor Registration — this list has no manual rows.
 */
export function ArtistBreakdownSection({ items }: Props) {
  const totals = useMemo(
    () => items.reduce(
      (acc, i) => ({
        budgeted: acc.budgeted + (Number(i.budgeted_amount) || 0),
        spent: acc.spent + (Number(i.spent) || 0),
      }),
      { budgeted: 0, spent: 0 },
    ),
    [items],
  );

  return (
    <section className="bg-card border border-border rounded-lg overflow-hidden">
      <header className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-orange-50/60">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-foreground">
          Artist Breakdown
        </h3>
        <span
          className="text-[11px] text-muted-foreground"
          title="Artists land here automatically when a vendor is registered under head 'Main Talent'. Spent = PAID PRs against that vendor."
        >
          Auto-filled from Vendor Registration
        </span>
      </header>
      {items.length === 0 ? (
        <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">
          No artists registered yet — register a vendor under head
          <strong> Main Talent</strong> in Vendor Registration and they appear
          here automatically.
        </p>
      ) : (
        <table className="w-full text-[12px]">
          <thead>
            <tr className="bg-secondary/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-1.5 w-12">S.No</th>
              <th className="px-3 py-1.5">Artist</th>
              <th className="px-3 py-1.5">Sub Head</th>
              <th className="px-3 py-1.5 text-right w-40">Budgeted</th>
              <th className="px-3 py-1.5 text-right w-40">Spent</th>
              <th className="px-3 py-1.5 text-right w-40">Remaining</th>
            </tr>
          </thead>
          <tbody>
            {items.map((a, i) => (
              <tr key={a.budget_line_id} className="border-t border-border/60">
                <td className="px-3 py-1.5 font-mono text-muted-foreground">{i + 1}</td>
                <td className="px-3 py-1.5 font-medium">{a.artist_name}</td>
                <td className="px-3 py-1.5 text-muted-foreground">{a.sub_head_of_expense ?? "—"}</td>
                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                  {Number(a.budgeted_amount) ? fmtINR(Number(a.budgeted_amount)) : "—"}
                </td>
                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                  {Number(a.spent) ? fmtINR(Number(a.spent)) : "—"}
                </td>
                <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${Number(a.remaining) < 0 ? "text-red-600 font-semibold" : ""}`}>
                  {fmtINR(Number(a.remaining) || 0)}
                </td>
              </tr>
            ))}
            <tr className="border-t border-border bg-orange-50 font-semibold">
              <td className="px-3 py-1.5" />
              <td className="px-3 py-1.5">TOTAL</td>
              <td className="px-3 py-1.5" />
              <td className="px-3 py-1.5 text-right font-mono tabular-nums">{fmtINR(totals.budgeted)}</td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums">{fmtINR(totals.spent)}</td>
              <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${totals.budgeted - totals.spent < 0 ? "text-red-600" : ""}`}>
                {fmtINR(totals.budgeted - totals.spent)}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </section>
  );
}
