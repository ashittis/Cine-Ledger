"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { type BudgetLine, PHASES, type Phase } from "@/app/lib/expenseTaxonomy";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { ChevronRight, ChevronLeft, Layers, FolderOpen } from "lucide-react";
import { budgetTone, budgetTonePct, TONE_BG, TONE_TEXT } from "@/app/lib/formatters";
import { extraColumnsToSheetCols, type ExtraColumnDef } from "@/app/components/shared/AddColumnDialog";

const fmt = (n: number | null) =>
  n === null || n === undefined ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(n) || 0);

interface SubHeadRollup { sub_head_of_expense: string; budgeted: number; paid: number; balance: number; line_count: number; }
interface HeadRollup { head_of_expense: string; budgeted: number; paid: number; balance: number; sub_heads: SubHeadRollup[]; }
interface Summary { heads: HeadRollup[]; total_budgeted: number; total_paid: number; total_balance: number; }
interface Project { id: string; name: string; code: string; budget_total?: number; total_spent?: number; extra_columns?: ExtraColumnDef[]; }

export function BudgetBreakdown() {
  const { user } = useAuth();
  const { projectId } = useParams() as { projectId: string };
  const roleBase = user?.role === "accounts_team" ? "/accounts-team" : "/accountant";
  const backHref = roleBase;
  const taxonomy = useProjectTaxonomy(projectId);

  const [summary, setSummary] = useState<Summary | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [head, setHead] = useState<string | null>(null);

  const [lines, setLines] = useState<BudgetLine[]>([]);
  const [leafLoading, setLeafLoading] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api.get<Summary>(`/projects/${projectId}/budget-summary`)
      .then(setSummary)
      .catch(() => setSummary(null))
      .finally(() => setLoading(false));
    api.get<Project>(`/projects/${projectId}`).then(setProject).catch(() => setProject(null));
  }, [projectId]);

  const loadLeaf = useCallback(() => {
    if (!projectId || !head) return;
    setLeafLoading(true);
    api.get<BudgetLine[]>(`/projects/${projectId}/budget-lines?head=${encodeURIComponent(head)}`)
      .then((bl) => {
        bl.sort((a, b) =>
          a.sub_head_of_expense.localeCompare(b.sub_head_of_expense) ||
          a.particular_name.localeCompare(b.particular_name),
        );
        setLines(bl);
      })
      .catch(() => setLines([]))
      .finally(() => setLeafLoading(false));
  }, [projectId, head]);

  useEffect(() => { if (head) loadLeaf(); }, [head, loadLeaf]);

  const extraCols = useMemo(
    () => (project?.extra_columns ?? []).filter((c) => c.target === "budget_lines"),
    [project],
  );
  const extraSheetCols = useMemo(
    () => extraColumnsToSheetCols<BudgetLine & { extra?: Record<string, unknown> }>(extraCols)
      .map((c) => ({ ...c, locked: () => true })),
    [extraCols],
  );

  const leafColumns = useMemo<SheetColumn<BudgetLine>[]>(() => [
    { key: "particular_name", header: "Particular", type: "text", width: 220,
      locked: () => true, cellClass: "font-semibold" },
    { key: "vendor_name", header: "Vendor / Party", type: "text", width: 200, locked: () => true },
    { key: "budgeted", header: "Budgeted", type: "computed", width: 150, format: fmt,
      compute: (r) => Number(r.budgeted_amount) },
    { key: "paid", header: "Paid", type: "computed", width: 140, format: fmt,
      compute: (r) => Number(r.paid_amount) },
    // Cash Ledger spends — non-PR CASH-mode entries the Accountant typed
    // against this line. Informational only (doesn't reduce budget).
    { key: "float_spends", header: "Float spends (info)", type: "computed", width: 160, format: fmt,
      cellClass: "text-muted-foreground italic",
      compute: (r) => Number((r as BudgetLine & { float_spend_amount?: number }).float_spend_amount ?? 0) },
    { key: "balance", header: "Balance", type: "computed", width: 150, format: fmt,
      cellClass: "bg-[#eef2ff] font-semibold",
      compute: (r) => Number(r.balance) },
    { key: "entry_count", header: "Entries", type: "computed", width: 90,
      format: (v) => (v === null ? "—" : String(v)), compute: (r) => Number(r.entry_count) },
    { key: "pan_number", header: "PAN", type: "text", width: 130, locked: () => true },
    { key: "gst_number", header: "GST No.", type: "text", width: 170, locked: () => true },
    { key: "bank_account_name", header: "Beneficiary", type: "text", width: 170, locked: () => true },
    { key: "bank_account_number", header: "Account No.", type: "text", width: 160, locked: () => true },
    { key: "ifsc_code", header: "IFSC", type: "text", width: 140, locked: () => true },
    { key: "description", header: "Description / Notes", type: "text", width: 260, locked: () => true },
    ...(extraSheetCols as SheetColumn<BudgetLine>[]),
  ], [extraSheetCols]);

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />

      {/* Breadcrumb */}
      <div className="px-6 py-3 border-b bg-white flex items-center gap-2 text-sm flex-shrink-0">
        <button onClick={() => { setHead(null); setPhase(null); }}
          className={`flex items-center gap-1.5 ${phase || head ? "text-gray-400 hover:text-foreground" : "font-semibold text-foreground"}`}>
          <Layers size={15} /> Budget Breakdown
        </button>
        {phase && (
          <>
            <ChevronRight size={14} className="text-gray-300" />
            <button onClick={() => setHead(null)}
              className={`${head ? "text-gray-400 hover:text-foreground" : "font-semibold text-foreground"}`}>
              {phase}
            </button>
          </>
        )}
        {head && (
          <>
            <ChevronRight size={14} className="text-gray-300" />
            <span className="font-semibold text-foreground">{head}</span>
          </>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center flex-1 text-gray-400 text-sm">Loading…</div>
      ) : !summary || summary.heads.length === 0 ? (
        <div className="flex flex-col items-center justify-center flex-1 gap-2 text-gray-400">
          <FolderOpen size={32} className="opacity-40" />
          <p className="text-sm">No budget defined yet.</p>
          <p className="text-xs">Add lines on the <strong>Total Movie Budget</strong> tab to see the breakdown.</p>
        </div>
      ) : !phase ? (
        /* Level 1 — hero card + three phase cards */
        <div className="flex-1 overflow-y-auto p-5 bg-gray-50">
          <div className="max-w-5xl mx-auto space-y-4">
            {/* Hero: total movie budget & spent — clickable shortcut to editor */}
            {(() => {
              const total = Number(project?.budget_total ?? 0);
              const spent = Number(project?.total_spent ?? 0);
              const remaining = total - spent;
              const tone = budgetTone(spent, total);
              const pct = budgetTonePct(spent, total);
              return (
                <Link
                  href={`${roleBase}/projects/${projectId}/budget`}
                  className="block bg-white rounded-2xl shadow-sm p-6 hover:bg-secondary/30 cursor-pointer transition-colors group"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total Movie Budget</p>
                    <div className="flex items-center gap-2">
                      {tone !== "ok" && (
                        <span className={`text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded ${TONE_BG[tone]}`}
                          title={tone === "red" ? "Near or over budget" : "Approaching budget"}>
                          {pct}% used
                        </span>
                      )}
                      <ChevronRight size={16} className="text-muted-foreground/50 group-hover:text-primary" />
                    </div>
                  </div>
                  <p className="mt-1 text-3xl font-mono font-bold text-foreground">{fmt(total)}</p>
                  <div className="mt-5 grid grid-cols-2 gap-6 border-t border-border pt-4">
                    <div>
                      <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Spent so far</p>
                      <p className={`mt-1 text-xl font-mono font-semibold ${TONE_TEXT[tone]}`}>{fmt(spent)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Remaining</p>
                      <p className={`mt-1 text-xl font-mono font-semibold ${remaining < 0 ? "text-red-600" : "text-foreground"}`}>
                        {fmt(remaining)}
                      </p>
                    </div>
                  </div>
                </Link>
              );
            })()}

            {/* Three phase cards — click to drill into the heads of that phase. */}
            {(() => {
              const byPhase: Record<Phase, HeadRollup[]> = {
                "Pre Production": [],
                "Running Process": [],
                "Post Production": [],
              };
              for (const h of summary.heads) {
                byPhase[taxonomy.phaseOf(h.head_of_expense)].push(h);
              }
              return (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {PHASES.map((p) => {
                    const heads = byPhase[p];
                    const phaseBudget = heads.reduce((s, h) => s + Number(h.budgeted), 0);
                    const phasePaid = heads.reduce((s, h) => s + Number(h.paid), 0);
                    const phaseBalance = heads.reduce((s, h) => s + Number(h.balance), 0);
                    const particulars = heads.reduce(
                      (s, h) => s + h.sub_heads.reduce((ss, x) => ss + x.line_count, 0),
                      0,
                    );
                    const phaseTone = budgetTone(phasePaid, phaseBudget);
                    const phasePct = budgetTonePct(phasePaid, phaseBudget);
                    const empty = heads.length === 0;
                    return (
                      <button
                        key={p}
                        onClick={() => !empty && setPhase(p)}
                        disabled={empty}
                        className={`text-left bg-white rounded-2xl shadow-sm p-5 flex flex-col gap-4 transition-colors ${
                          empty ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-secondary/30 group"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <h3 className="text-[11px] uppercase tracking-[0.06em] font-semibold text-foreground">{p}</h3>
                          {!empty && (
                            <ChevronRight size={16} className="text-muted-foreground/50 group-hover:text-primary" />
                          )}
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">
                            {heads.length} head{heads.length !== 1 ? "s" : ""} · {particulars} particular{particulars !== 1 ? "s" : ""}
                          </p>
                          <p className="mt-2 text-xl font-mono font-bold text-foreground">{fmt(phaseBudget)}</p>
                          <p className="text-[11px] text-muted-foreground">Budgeted</p>
                        </div>
                        <div className="grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs">
                          <div>
                            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Paid</p>
                            <p className={`mt-0.5 font-mono tabular-nums font-semibold ${TONE_TEXT[phaseTone]}`}>
                              {fmt(phasePaid)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Balance</p>
                            <p className={`mt-0.5 font-mono tabular-nums font-semibold ${phaseBalance < 0 ? "text-red-600" : "text-foreground"}`}>
                              {fmt(phaseBalance)}
                            </p>
                          </div>
                        </div>
                        {phaseTone !== "ok" && !empty && (
                          <span className={`self-start text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${TONE_BG[phaseTone]}`}>
                            {phasePct}% used
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      ) : !head ? (
        /* Level 2 — heads inside the selected phase */
        <div className="flex-1 overflow-y-auto p-5 bg-gray-50">
          <div className="max-w-5xl mx-auto space-y-4">
            {(() => {
              const heads = summary.heads
                .filter((h) => taxonomy.phaseOf(h.head_of_expense) === phase)
                .sort((a, b) => a.head_of_expense.localeCompare(b.head_of_expense));
              const phaseBudget = heads.reduce((s, h) => s + Number(h.budgeted), 0);
              const phasePaid = heads.reduce((s, h) => s + Number(h.paid), 0);
              const phaseBalance = heads.reduce((s, h) => s + Number(h.balance), 0);
              const phaseTone = budgetTone(phasePaid, phaseBudget);
              const phasePct = budgetTonePct(phasePaid, phaseBudget);
              return (
                <section className="bg-white rounded-2xl shadow-sm overflow-hidden">
                  <header className="px-5 py-3 border-b border-border bg-secondary/40 flex flex-wrap items-center gap-3">
                    <button onClick={() => { setHead(null); setPhase(null); }} className="flex items-center gap-1 text-[11px] text-gray-400 hover:text-foreground">
                      <ChevronLeft size={14} /> All phases
                    </button>
                    <h3 className="text-[11px] uppercase tracking-[0.06em] font-semibold text-foreground">{phase}</h3>
                    <span className="text-[11px] text-muted-foreground">
                      {heads.length} head{heads.length !== 1 ? "s" : ""}
                    </span>
                    <div className="ml-auto flex items-center gap-4 text-[11px]">
                      <span className="text-muted-foreground">
                        Budgeted <span className="font-mono tabular-nums text-foreground">{fmt(phaseBudget)}</span>
                      </span>
                      <span className="text-muted-foreground">
                        Paid <span className={`font-mono tabular-nums ${TONE_TEXT[phaseTone]}`}>{fmt(phasePaid)}</span>
                      </span>
                      <span className="text-muted-foreground">
                        Balance <span className={`font-mono tabular-nums font-semibold ${phaseBalance < 0 ? "text-red-600" : "text-foreground"}`}>{fmt(phaseBalance)}</span>
                      </span>
                      {phaseTone !== "ok" && heads.length > 0 && (
                        <span className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${TONE_BG[phaseTone]}`}>
                          {phasePct}% used
                        </span>
                      )}
                    </div>
                  </header>

                  {heads.length === 0 ? (
                    <div className="px-5 py-10 text-center text-[12px] text-muted-foreground">
                      No heads added for this phase yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-border">
                      {heads.map((h) => {
                        const particulars = h.sub_heads.reduce((s, x) => s + x.line_count, 0);
                        const tone = budgetTone(h.paid, h.budgeted);
                        const pct = budgetTonePct(h.paid, h.budgeted);
                        return (
                          <button
                            key={h.head_of_expense}
                            onClick={() => setHead(h.head_of_expense)}
                            className="w-full text-left p-4 cursor-pointer group flex items-center justify-between gap-4 hover:bg-secondary/30 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-foreground text-sm truncate">{h.head_of_expense}</p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {h.sub_heads.length} sub-head{h.sub_heads.length !== 1 ? "s" : ""} · {particulars} particular{particulars !== 1 ? "s" : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-5 text-xs">
                              <span className="text-muted-foreground">
                                Budgeted <span className="font-mono tabular-nums text-foreground">{fmt(h.budgeted)}</span>
                              </span>
                              <span className="text-muted-foreground">
                                Paid <span className={`font-mono tabular-nums ${TONE_TEXT[tone]}`}>{fmt(h.paid)}</span>
                              </span>
                              <span className="text-muted-foreground">
                                Balance <span className={`font-mono tabular-nums font-semibold ${h.balance < 0 ? "text-red-600" : "text-foreground"}`}>{fmt(h.balance)}</span>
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
            })()}
          </div>
        </div>
      ) : (
        /* Level 3 (leaf) — particulars Excel for the selected Head, grouped by Sub-Head section headers */
        <div className="flex flex-col flex-1 min-h-0">
          <div className="px-6 py-3 border-b bg-white flex items-center gap-2 flex-shrink-0">
            <button onClick={() => setHead(null)} className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-foreground">
              <ChevronLeft size={16} /> {phase ?? "All heads"}
            </button>
            <span className="text-xs text-gray-400 ml-3">
              {lines.length} particular{lines.length !== 1 ? "s" : ""} across {new Set(lines.map((l) => l.sub_head_of_expense)).size} sub-head(s)
            </span>
            <span className="ml-auto text-xs text-gray-500">
              Drag column borders to resize · drag row bottoms to resize height · Ctrl + ± to zoom
            </span>
          </div>
          {leafLoading ? (
            <div className="flex items-center justify-center flex-1 text-gray-400 text-sm">Loading…</div>
          ) : lines.length === 0 ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-gray-400">
              <p className="text-sm">No budget lines under this head yet.</p>
            </div>
          ) : (
            <EditableSheet<BudgetLine>
              columns={leafColumns}
              rows={lines}
              rowKey={(r) => r.id}
              onCellChange={() => { /* read-only view */ }}
              sectionOf={(r) => r.sub_head_of_expense}
              storageKey="budget-breakdown-head"
            />
          )}
        </div>
      )}
    </div>
  );
}
