"use client";

export interface ArtistBreakdownItem {
  budget_line_id: string;
  artist_name: string;
  sub_head_of_expense: string | null;
  budgeted_amount: number;
  spent: number;
  remaining: number;
}

export interface ArtistSubHeadGroup {
  sub_head: string;
  budgeted_amount: number;
  spent: number;
  remaining: number;
  artists: ArtistBreakdownItem[];
}

export interface ArtistBreakdownData {
  groups: ArtistSubHeadGroup[];
  total_budgeted: number;
  total_spent: number;
  total_remaining: number;
}

const fmtINR = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 2,
  }).format(Number(n) || 0);

const cell = (n: number, dash = true) =>
  dash && !Number(n) ? "—" : fmtINR(Number(n) || 0);

interface Props {
  data: ArtistBreakdownData;
}

/**
 * Read-only artist breakdown grouped by Main Talent sub-head. Each sub-head
 * (Director, Lead Female Artist, …) shows a COMBINED budget (Σ vendor budgets)
 * and the registered artists beneath it, each with their own released spend.
 * Two artists under one sub (e.g. two Lead Females) appear as two rows under a
 * single budget. Budget comes from Vendor Registration (matched head+sub);
 * spend is base-only released, so Remaining never goes negative.
 */
export function ArtistBreakdownSection({ data }: Props) {
  const hasAny = data.groups.length > 0;

  return (
    <section className="bg-card border border-border rounded-lg overflow-hidden">
      <header className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-orange-50/60">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-foreground">
          Artist Breakdown
        </h3>
        <span
          className="text-[11px] text-muted-foreground"
          title="Grouped by sub-head. Budget = Σ vendor budgets registered under Main Talent / that sub-head. Spent = base released to each artist (no GST/TDS)."
        >
          Auto-filled from Vendor Registration
        </span>
      </header>
      {!hasAny ? (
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
              <th className="px-3 py-1.5 text-right w-40">Budgeted</th>
              <th className="px-3 py-1.5 text-right w-40">Spent</th>
              <th className="px-3 py-1.5 text-right w-40">Remaining</th>
            </tr>
          </thead>
          <tbody>
            {data.groups.map((g) => (
              <SubHeadGroup key={g.sub_head} group={g} />
            ))}
            <tr className="border-t-2 border-border bg-orange-100 font-semibold">
              <td className="px-3 py-2" />
              <td className="px-3 py-2 uppercase tracking-wide">Consolidated total</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{cell(data.total_budgeted, false)}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{cell(data.total_spent, false)}</td>
              <td className={`px-3 py-2 text-right font-mono tabular-nums ${data.total_remaining < 0 ? "text-red-600" : ""}`}>
                {cell(data.total_remaining, false)}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </section>
  );
}

function SubHeadGroup({ group }: { group: ArtistSubHeadGroup }) {
  return (
    <>
      {/* Sub-head heading row carries the combined budget. */}
      <tr className="border-t border-border bg-amber-50/70 font-semibold">
        <td className="px-3 py-1.5" />
        <td className="px-3 py-1.5 uppercase tracking-wide">{group.sub_head}</td>
        <td className="px-3 py-1.5 text-right font-mono tabular-nums">{cell(group.budgeted_amount)}</td>
        <td className="px-3 py-1.5 text-right font-mono tabular-nums">{cell(group.spent)}</td>
        <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${group.remaining < 0 ? "text-red-600" : ""}`}>
          {cell(group.remaining, false)}
        </td>
      </tr>
      {group.artists.map((a, i) => (
        <tr key={a.budget_line_id} className="border-t border-border/40">
          <td className="px-3 py-1.5 font-mono text-muted-foreground">{i + 1}</td>
          <td className="px-3 py-1.5 pl-6">{a.artist_name}</td>
          {/* Budget is allocated at the sub-head level (combined) — leave the
              per-artist budget blank so it doesn't read as a separate pot. */}
          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-muted-foreground/60">—</td>
          <td className="px-3 py-1.5 text-right font-mono tabular-nums">{cell(a.spent)}</td>
          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-muted-foreground/60">—</td>
        </tr>
      ))}
    </>
  );
}
