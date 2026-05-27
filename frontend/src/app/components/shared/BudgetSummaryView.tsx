"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { api } from "@/app/lib/api";
import { Layers, ChevronRight, ChevronLeft, FolderOpen } from "lucide-react";
import { budgetTone, budgetTonePct, TONE_BG, TONE_TEXT } from "@/app/lib/formatters";
import { SheetViewport } from "@/app/components/shared/sheet/SheetViewport";
import { useResizableColumns } from "@/app/components/shared/sheet/useResizableColumns";
import { useResizableRows } from "@/app/components/shared/sheet/useResizableRows";

const SUMMARY_LEAF_COL_IDS = ["particular", "location", "budgeted", "paid", "balance", "entries"];
const SUMMARY_LEAF_COL_DEFAULTS: Record<string, number> = {
  particular: 200, location: 140, budgeted: 120, paid: 120, balance: 120, entries: 90,
};

interface SubHeadRollup {
  sub_head_of_expense: string;
  budgeted: number;
  paid: number;
  balance: number;
  line_count: number;
}
interface HeadRollup {
  head_of_expense: string;
  budgeted: number;
  paid: number;
  balance: number;
  sub_heads: SubHeadRollup[];
}
interface Summary {
  heads: HeadRollup[];
  total_budgeted: number;
  total_paid: number;
  total_balance: number;
}

interface BudgetLine {
  id: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  location: string | null;
  budgeted_amount: number;
  paid_amount: number;
  balance: number;
  entry_count: number;
}

const fmt = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n || 0);

interface Props {
  projectId: string;
  /** Bumped whenever the editor changes a row — triggers a refetch. */
  refreshKey: number;
}

/**
 * Drill-down Summary tab — mirrors the Budget Breakdown page UX so the same
 * mental model works inside the Total Movie Budget editor:
 *   Level 1  hero card + clickable Head cards (grid)
 *   Level 2  Sub-Head list for the selected Head (click drills again)
 *   Level 3  Particulars list for the selected Sub-Head (read-only table)
 *
 * Everything pulls from /budget-summary + /budget-lines — no client-side
 * aggregation beyond display formatting.
 */
export function BudgetSummaryView({ projectId, refreshKey }: Props) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [head, setHead] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [leafLines, setLeafLines] = useState<BudgetLine[]>([]);
  const [leafLoading, setLeafLoading] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api.get<Summary>(`/projects/${projectId}/budget-summary`)
      .then(setSummary)
      .catch(() => setSummary(null))
      .finally(() => setLoading(false));
  }, [projectId, refreshKey]);

  // Reset deeper levels when the user navigates back via tab-switch.
  useEffect(() => { setHead(null); setSub(null); }, [refreshKey]);

  const loadLeaf = useCallback(async () => {
    if (!projectId || !head || !sub) return;
    setLeafLoading(true);
    try {
      const data = await api.get<BudgetLine[]>(
        `/projects/${projectId}/budget-lines?head=${encodeURIComponent(head)}&sub_head=${encodeURIComponent(sub)}`,
      );
      setLeafLines(data);
    } catch {
      setLeafLines([]);
    } finally {
      setLeafLoading(false);
    }
  }, [projectId, head, sub]);

  useEffect(() => { if (head && sub) loadLeaf(); }, [head, sub, loadLeaf]);

  const headRow = useMemo(
    () => summary?.heads.find((h) => h.head_of_expense === head) ?? null,
    [summary, head],
  );
  const subRow = useMemo(
    () => headRow?.sub_heads.find((s) => s.sub_head_of_expense === sub) ?? null,
    [headRow, sub],
  );

  // ── States ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground text-[12px]">
        Loading summary…
      </div>
    );
  }
  if (!summary || summary.heads.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-2 text-muted-foreground">
        <FolderOpen size={32} className="opacity-40" />
        <p className="text-sm">No budget lines yet.</p>
        <p className="text-xs">Pick a template or add rows on any tab to see the rollup.</p>
      </div>
    );
  }

  return (
    <SheetViewport storageKey="budget-summary">
    <div className="bg-gray-50 min-h-[60vh]">
      {/* Breadcrumb */}
      <div className="px-6 py-3 border-b bg-white flex items-center gap-2 text-sm">
        <button
          onClick={() => { setHead(null); setSub(null); }}
          className={`flex items-center gap-1.5 ${head ? "text-gray-400 hover:text-foreground" : "font-semibold text-foreground"}`}
        >
          <Layers size={15} /> Summary
        </button>
        {head && (
          <>
            <ChevronRight size={14} className="text-gray-300" />
            <button
              onClick={() => setSub(null)}
              className={`${sub ? "text-gray-400 hover:text-foreground" : "font-semibold text-foreground"}`}
            >
              {head}
            </button>
          </>
        )}
        {sub && (
          <>
            <ChevronRight size={14} className="text-gray-300" />
            <span className="font-semibold text-foreground">{sub}</span>
          </>
        )}
      </div>

      <div className="p-5">
        <div className="max-w-5xl mx-auto space-y-4">
          {!head ? (
            <LevelHeads summary={summary} onPickHead={setHead} />
          ) : !sub ? (
            <LevelSubHeads
              head={head}
              headRow={headRow!}
              onBack={() => setHead(null)}
              onPickSub={setSub}
            />
          ) : (
            <LevelLeaf
              head={head!}
              sub={sub!}
              subRow={subRow}
              loading={leafLoading}
              lines={leafLines}
              onBack={() => setSub(null)}
            />
          )}
        </div>
      </div>
    </div>
    </SheetViewport>
  );
}

// ── Level 1: hero + head cards ───────────────────────────────────────────────
function LevelHeads({ summary, onPickHead }: { summary: Summary; onPickHead: (h: string) => void }) {
  return (
    <>
      {/* Hero — estimated / paid / remaining */}
      <div className="bg-white rounded-2xl border border-border shadow-sm p-6">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Estimated Cost</p>
        <p className="mt-1 text-3xl font-mono font-bold text-foreground">{fmt(summary.total_budgeted)}</p>
        <div className="mt-5 grid grid-cols-2 gap-6 border-t border-border pt-4">
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Paid so far</p>
            <p className="mt-1 text-xl font-mono font-semibold text-foreground">{fmt(summary.total_paid)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Remaining</p>
            <p className={`mt-1 text-xl font-mono font-semibold ${summary.total_balance < 0 ? "text-red-600" : "text-emerald-700"}`}>
              {fmt(summary.total_balance)}
            </p>
          </div>
        </div>
      </div>

      {/* Head cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {summary.heads.map((h) => {
          const lineCount = h.sub_heads.reduce((s, x) => s + x.line_count, 0);
          const tone = budgetTone(h.paid, h.budgeted);
          const pct = budgetTonePct(h.paid, h.budgeted);
          return (
            <button
              key={h.head_of_expense}
              onClick={() => onPickHead(h.head_of_expense)}
              className="text-left bg-white rounded-2xl border border-border shadow-sm p-5 flex flex-col gap-4 cursor-pointer hover:bg-secondary/30 transition-colors group"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[12px] uppercase tracking-[0.06em] font-semibold text-foreground truncate">
                  {h.head_of_expense}
                </h3>
                <ChevronRight size={16} className="text-muted-foreground/50 group-hover:text-primary flex-shrink-0" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {h.sub_heads.length} sub-head{h.sub_heads.length !== 1 ? "s" : ""} · {lineCount} particular{lineCount !== 1 ? "s" : ""}
                </p>
                <p className="mt-2 text-xl font-mono font-bold text-foreground">{fmt(h.budgeted)}</p>
                <p className="text-[11px] text-muted-foreground">Budgeted</p>
              </div>
              <div className="grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs">
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Paid</p>
                  <p className={`mt-0.5 font-mono tabular-nums font-semibold ${TONE_TEXT[tone]}`}>{fmt(h.paid)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Balance</p>
                  <p className={`mt-0.5 font-mono tabular-nums font-semibold ${h.balance < 0 ? "text-red-600" : "text-foreground"}`}>
                    {fmt(h.balance)}
                  </p>
                </div>
              </div>
              {tone !== "ok" && (
                <span className={`self-start text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${TONE_BG[tone]}`}>
                  {pct}% used
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}

// ── Level 2: sub-head list for a head ────────────────────────────────────────
function LevelSubHeads({
  head, headRow, onBack, onPickSub,
}: { head: string; headRow: HeadRollup; onBack: () => void; onPickSub: (s: string) => void }) {
  const hTone = budgetTone(headRow.paid, headRow.budgeted);
  const hPct = budgetTonePct(headRow.paid, headRow.budgeted);
  const subs = [...headRow.sub_heads].sort((a, b) =>
    a.sub_head_of_expense.localeCompare(b.sub_head_of_expense),
  );
  return (
    <section className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border bg-secondary/40 flex flex-wrap items-center gap-3">
        <button onClick={onBack} className="flex items-center gap-1 text-[11px] text-gray-400 hover:text-foreground">
          <ChevronLeft size={14} /> All heads
        </button>
        <h3 className="text-[12px] uppercase tracking-[0.06em] font-semibold text-foreground">{head}</h3>
        <span className="text-[11px] text-muted-foreground">
          {subs.length} sub-head{subs.length !== 1 ? "s" : ""}
        </span>
        <div className="ml-auto flex items-center gap-4 text-[11px]">
          <span className="text-muted-foreground">
            Budgeted <span className="font-mono tabular-nums text-foreground">{fmt(headRow.budgeted)}</span>
          </span>
          <span className="text-muted-foreground">
            Paid <span className={`font-mono tabular-nums ${TONE_TEXT[hTone]}`}>{fmt(headRow.paid)}</span>
          </span>
          <span className="text-muted-foreground">
            Balance <span className={`font-mono tabular-nums font-semibold ${headRow.balance < 0 ? "text-red-600" : "text-foreground"}`}>{fmt(headRow.balance)}</span>
          </span>
          {hTone !== "ok" && (
            <span className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${TONE_BG[hTone]}`}>
              {hPct}% used
            </span>
          )}
        </div>
      </header>
      {subs.length === 0 ? (
        <div className="px-5 py-10 text-center text-[12px] text-muted-foreground">
          No sub-heads yet under this head.
        </div>
      ) : (
        <div className="divide-y divide-border">
          {subs.map((s) => {
            const tone = budgetTone(s.paid, s.budgeted);
            const pct = budgetTonePct(s.paid, s.budgeted);
            return (
              <button
                key={s.sub_head_of_expense}
                onClick={() => onPickSub(s.sub_head_of_expense)}
                className="w-full text-left p-4 cursor-pointer group flex items-center justify-between gap-4 hover:bg-secondary/30 transition-colors"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground text-sm truncate">{s.sub_head_of_expense}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {s.line_count} particular{s.line_count !== 1 ? "s" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-5 text-xs">
                  <span className="text-muted-foreground">
                    Budgeted <span className="font-mono tabular-nums text-foreground">{fmt(s.budgeted)}</span>
                  </span>
                  <span className="text-muted-foreground">
                    Paid <span className={`font-mono tabular-nums ${TONE_TEXT[tone]}`}>{fmt(s.paid)}</span>
                  </span>
                  <span className="text-muted-foreground">
                    Balance <span className={`font-mono tabular-nums font-semibold ${s.balance < 0 ? "text-red-600" : "text-foreground"}`}>{fmt(s.balance)}</span>
                  </span>
                  {tone !== "ok" && (
                    <span className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${TONE_BG[tone]}`}>
                      {pct}% used
                    </span>
                  )}
                  <ChevronRight size={16} className="text-muted-foreground/50 group-hover:text-primary" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ── Level 3: particulars table for a sub-head ────────────────────────────────
function LevelLeaf({
  head, sub, subRow, loading, lines, onBack,
}: {
  head: string;
  sub: string;
  subRow: SubHeadRollup | null;
  loading: boolean;
  lines: BudgetLine[];
  onBack: () => void;
}) {
  const colResize = useResizableColumns({
    storageKey: "budget-summary-leaf",
    columnIds: SUMMARY_LEAF_COL_IDS,
    defaultWidths: SUMMARY_LEAF_COL_DEFAULTS,
  });
  const rowResize = useResizableRows({
    storageKey: "budget-summary-leaf",
    defaultHeight: 32,
  });
  return (
    <section className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border bg-secondary/40 flex flex-wrap items-center gap-3">
        <button onClick={onBack} className="flex items-center gap-1 text-[11px] text-gray-400 hover:text-foreground">
          <ChevronLeft size={14} /> Sub-heads
        </button>
        <h3 className="text-[12px] uppercase tracking-[0.06em] font-semibold text-foreground">{sub}</h3>
        <span className="text-[11px] text-muted-foreground">under {head}</span>
        {subRow && (
          <div className="ml-auto flex items-center gap-4 text-[11px]">
            <span className="text-muted-foreground">
              Budgeted <span className="font-mono tabular-nums text-foreground">{fmt(subRow.budgeted)}</span>
            </span>
            <span className="text-muted-foreground">
              Paid <span className="font-mono tabular-nums text-foreground">{fmt(subRow.paid)}</span>
            </span>
            <span className="text-muted-foreground">
              Balance <span className={`font-mono tabular-nums font-semibold ${subRow.balance < 0 ? "text-red-600" : "text-foreground"}`}>{fmt(subRow.balance)}</span>
            </span>
          </div>
        )}
      </header>
      {loading ? (
        <div className="px-5 py-8 text-center text-[12px] text-muted-foreground">Loading particulars…</div>
      ) : lines.length === 0 ? (
        <div className="px-5 py-10 text-center text-[12px] text-muted-foreground">
          No particulars yet under this sub-head.
        </div>
      ) : (
        <table className="w-full text-[12px]">
          <colgroup>{colResize.Colgroup}</colgroup>
          <thead className="sticky top-0 z-10">
            <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {[
                { id: "particular", label: "Particular", align: "text-left" },
                { id: "location", label: "Location", align: "text-left" },
                { id: "budgeted", label: "Budgeted", align: "text-right" },
                { id: "paid", label: "Paid", align: "text-right" },
                { id: "balance", label: "Balance", align: "text-right" },
                { id: "entries", label: "Entries", align: "text-right" },
              ].map((h) => (
                <th key={h.id} className={`relative ${h.align} px-4 py-2 font-medium bg-secondary/95 backdrop-blur`}>
                  {h.label}
                  <span
                    {...colResize.getHandleProps(h.id)}
                    className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-emerald-600/40"
                    title="Drag to resize column"
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {lines.map((l) => {
              const rProps = rowResize.getRowProps(l.id);
              return (
                <tr key={l.id} className="hover:bg-secondary/20 transition-colors" style={rProps.style}>
                  <td className="relative px-4 py-2 font-medium text-foreground">
                    {l.particular_name}
                    <span
                      {...rowResize.getHandleProps(l.id)}
                      className="absolute left-0 right-0 bottom-0 h-1 cursor-row-resize hover:bg-emerald-600/40 z-10"
                      title="Drag to resize row height"
                    />
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{l.location || "—"}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{fmt(Number(l.budgeted_amount))}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{fmt(Number(l.paid_amount))}</td>
                  <td className={`px-4 py-2 text-right font-mono tabular-nums font-semibold ${Number(l.balance) < 0 ? "text-red-600" : "text-foreground"}`}>
                    {fmt(Number(l.balance))}
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-muted-foreground">{l.entry_count}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
