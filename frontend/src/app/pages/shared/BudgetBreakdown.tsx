"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { PHASES, type Phase } from "@/app/lib/expenseTaxonomy";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { ChevronRight, ChevronLeft, Layers, FolderOpen } from "lucide-react";
import { budgetTone, budgetTonePct, TONE_BG, TONE_TEXT, formatDate, formatEntryNumber, formatPrNumber } from "@/app/lib/formatters";
import { type ExtraColumnDef } from "@/app/components/shared/AddColumnDialog";

const fmt = (n: number | null) =>
  n === null || n === undefined ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(n) || 0);

interface SubHeadRollup { sub_head_of_expense: string; budgeted: number; paid: number; balance: number; line_count: number; }
interface HeadRollup { head_of_expense: string; budgeted: number; paid: number; balance: number; sub_heads: SubHeadRollup[]; }
interface Summary { heads: HeadRollup[]; total_budgeted: number; total_paid: number; total_balance: number; }
interface Project {
  id: string; name: string; code: string;
  budget_total?: number; total_spent?: number;
  // Plane B — float released by the accounts team (releases − returns).
  net_advance?: number; gross_released?: number; total_returned?: number;
  extra_columns?: ExtraColumnDef[];
}

interface BreakdownEntry {
  id: string;
  entry_number: number;
  entry_date: string;
  vendor_name: string;
  particular_name?: string;
  description: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  total_bill_amount: number | string;
  amount_to_be_paid: number | string;
  pending_amount?: number | string;
  net_payable: number | string;
  status: string;
  payment_req_no?: number | null;
}

export function BudgetBreakdown() {
  const { user } = useAuth();
  const router = useRouter();
  const { projectId } = useParams() as { projectId: string };
  const roleBase =
    user?.role === "accounts_team" ? "/accounts-team"
    : user?.role === "ceo" ? "/ceo"
    : user?.role === "finance_controller" ? "/finance-controller"
    : "/accountant";
  const backHref = roleBase;
  const taxonomy = useProjectTaxonomy(projectId);

  const [summary, setSummary] = useState<Summary | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState<Phase | null>(null);

  // All entries on the project — grouped by Head → Sub-Head for the phase view.
  const [entries, setEntries] = useState<BreakdownEntry[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    // Budgeted / paid per head come from the Total Movie Budget sheet.
    api.get<Summary>(`/projects/${projectId}/total-movie-budget/summary`)
      .then(setSummary)
      .catch(() => setSummary(null))
      .finally(() => setLoading(false));
    api.get<Project>(`/projects/${projectId}`).then(setProject).catch(() => setProject(null));
  }, [projectId]);

  // Load every entry once (so each phase view can group them by Head/Sub-Head).
  useEffect(() => {
    if (!projectId) return;
    setEntriesLoading(true);
    api.get<{ entries: BreakdownEntry[] }>(`/projects/${projectId}/entries?limit=500`)
      .then((r) => setEntries(r.entries || []))
      .catch(() => setEntries([]))
      .finally(() => setEntriesLoading(false));
  }, [projectId]);

  // Build the grouped Head → Sub-Head → entries structure for the open phase.
  const phaseGroups = useMemo(() => {
    if (!phase || !summary) return [] as {
      head: HeadRollup;
      subs: { sub: SubHeadRollup | null; name: string; entries: BreakdownEntry[] }[];
    }[];
    const heads = summary.heads
      .filter((h) => taxonomy.phaseOf(h.head_of_expense) === phase)
      .sort((a, b) => a.head_of_expense.localeCompare(b.head_of_expense));
    return heads.map((h) => {
      // Union of budget sub-heads (from summary) + any sub-head that has entries.
      const entrySubs = entries
        .filter((e) => e.head_of_expense === h.head_of_expense)
        .map((e) => e.sub_head_of_expense || "—");
      const names = Array.from(new Set([
        ...h.sub_heads.map((s) => s.sub_head_of_expense),
        ...entrySubs,
      ])).sort((a, b) => a.localeCompare(b));
      const subs = names.map((name) => ({
        name,
        sub: h.sub_heads.find((s) => s.sub_head_of_expense === name) ?? null,
        entries: entries
          .filter((e) => e.head_of_expense === h.head_of_expense && (e.sub_head_of_expense || "—") === name)
          .sort((a, b) =>
            (b.entry_date || "").localeCompare(a.entry_date || "") ||
            (b.entry_number ?? 0) - (a.entry_number ?? 0)),
      }));
      return { head: h, subs };
    });
  }, [phase, summary, entries, taxonomy]);

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />

      {/* Breadcrumb */}
      <div className="px-6 py-3 border-b bg-white flex items-center gap-2 text-sm flex-shrink-0">
        <button onClick={() => setPhase(null)}
          className={`flex items-center gap-1.5 ${phase ? "text-gray-400 hover:text-foreground" : "font-semibold text-foreground"}`}>
          <Layers size={15} /> Budget Breakdown
        </button>
        {phase && (
          <>
            <ChevronRight size={14} className="text-gray-300" />
            <span className="font-semibold text-foreground">{phase}</span>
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
              // Total = Σ budgeted from the Total Movie Budget sheet.
              // Spent  = float released by the accounts team (releases − returns).
              const total = Number(summary?.total_budgeted ?? 0);
              const spent = Number(project?.net_advance ?? 0);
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
              // Built from PHASES so new group cards (e.g. Publicity / Marketing,
              // Interest Paid) render without touching this page.
              const byPhase = Object.fromEntries(
                PHASES.map((p) => [p, [] as HeadRollup[]]),
              ) as Record<Phase, HeadRollup[]>;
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
      ) : (
        /* Level 2 — grouped Excel: Head heading -> Sub-Head sub-heading -> entries */
        <div className="flex flex-col flex-1 min-h-0">
          <div className="px-6 py-3 border-b bg-white flex items-center gap-2 flex-shrink-0">
            <button onClick={() => setPhase(null)} className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-foreground">
              <ChevronLeft size={16} /> All phases
            </button>
            <span className="text-xs text-gray-400 ml-3">{phase}</span>
          </div>
          {entriesLoading ? (
            <div className="flex items-center justify-center flex-1 text-gray-400 text-sm">Loading…</div>
          ) : phaseGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-gray-400">
              <p className="text-sm">No heads in this phase yet.</p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-sm border-collapse">
                <thead className="sticky top-0 z-10 bg-card">
                  <tr className="border-b border-border text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                    <th className="px-3 py-2 text-left w-16">#</th>
                    <th className="px-3 py-2 text-left w-24">Date</th>
                    <th className="px-3 py-2 text-left">Vendor Name</th>
                    <th className="px-3 py-2 text-left">Description</th>
                    <th className="px-3 py-2 text-right">Total Bill</th>
                    <th className="px-3 py-2 text-right">To be paid</th>
                    <th className="px-3 py-2 text-right">Pending</th>
                    <th className="px-3 py-2 text-right">Net Payable</th>
                    <th className="px-3 py-2 text-left">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {phaseGroups.map((g) => (
                    <Fragment key={g.head.head_of_expense}>
                      {/* Head heading */}
                      <tr className="bg-secondary/60 border-y border-border">
                        <td colSpan={9} className="px-3 py-2">
                          <div className="flex items-center gap-3">
                            <span className="font-semibold text-foreground text-[13px] uppercase tracking-wide">{g.head.head_of_expense}</span>
                            <span className="ml-auto text-[11px] text-muted-foreground">
                              Budgeted <span className="font-mono tabular-nums text-foreground">{fmt(g.head.budgeted)}</span>
                              {"  ·  "}Paid <span className="font-mono tabular-nums">{fmt(g.head.paid)}</span>
                              {"  ·  "}Balance <span className={`font-mono tabular-nums font-semibold ${g.head.balance < 0 ? "text-red-600" : "text-foreground"}`}>{fmt(g.head.balance)}</span>
                            </span>
                          </div>
                        </td>
                      </tr>
                      {g.subs.map((s) => (
                        <Fragment key={s.name}>
                          {/* Sub-Head sub-heading */}
                          <tr className="bg-secondary/25">
                            <td colSpan={9} className="px-3 py-1.5 pl-6">
                              <span className="text-[12px] font-medium text-foreground/80">{s.name}</span>
                              <span className="ml-2 text-[11px] text-muted-foreground">
                                Budgeted <span className="font-mono tabular-nums">{fmt(s.sub?.budgeted ?? 0)}</span>
                                {"  ·  "}Paid <span className="font-mono tabular-nums">{fmt(s.sub?.paid ?? 0)}</span>
                                {"  ·  "}Balance <span className="font-mono tabular-nums">{fmt(s.sub?.balance ?? 0)}</span>
                              </span>
                            </td>
                          </tr>
                          {s.entries.length === 0 ? (
                            <tr>
                              <td colSpan={9} className="px-3 py-2 pl-10 text-[11px] italic text-muted-foreground/60">No entries</td>
                            </tr>
                          ) : s.entries.map((e) => (
                            <tr
                              key={e.id}
                              onClick={() => router.push(`/entries/${e.id}`)}
                              className="border-b border-border/60 hover:bg-secondary/20 cursor-pointer"
                            >
                              <td className="px-3 py-2 pl-10 font-mono tabular-nums text-[12px] text-muted-foreground whitespace-nowrap">
                                {e.payment_req_no ? formatPrNumber(e.payment_req_no) : formatEntryNumber(e.entry_number)}
                              </td>
                              <td className="px-3 py-2 text-[12px] text-muted-foreground whitespace-nowrap">{formatDate(e.entry_date)}</td>
                              <td className="px-3 py-2 text-foreground">{e.vendor_name || e.particular_name || "—"}</td>
                              <td className="px-3 py-2 max-w-[280px] truncate" title={e.description}>{e.description}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{fmt(Number(e.total_bill_amount))}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{fmt(Number(e.amount_to_be_paid))}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{fmt(Number(e.pending_amount ?? 0))}</td>
                              <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmt(Number(e.net_payable))}</td>
                              <td className="px-3 py-2 text-[11px] text-muted-foreground capitalize">{(e.status || "").replace(/_/g, " ")}</td>
                            </tr>
                          ))}
                        </Fragment>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
