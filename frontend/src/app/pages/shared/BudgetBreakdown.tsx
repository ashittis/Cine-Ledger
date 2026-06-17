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
import { budgetTone, budgetTonePct, TONE_BG, TONE_TEXT, formatDate, formatPrNumber } from "@/app/lib/formatters";
import { type ExtraColumnDef } from "@/app/components/shared/AddColumnDialog";

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(n) || 0);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

// ── API shapes ─────────────────────────────────────────────────────────────────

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
interface Project {
  id: string;
  name: string;
  code: string;
  budget_total?: number;
  total_spent?: number;
  net_advance?: number;
  gross_released?: number;
  total_returned?: number;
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
  released_amount?: number | string;
  net_payable: number | string;
  status: string;
  payment_req_no?: number | null;
}

// ── Derived shapes ─────────────────────────────────────────────────────────────

interface VendorRollup {
  name: string;
  entryCount: number;
  total: number;
  paid: number;
  balance: number;
  entries: BreakdownEntry[];
}

interface PrGroup {
  key: string;
  pr_no: number | null;
  date: string;
  entries: BreakdownEntry[];
  amount: number;
  paid: number;
}

// ── Component ──────────────────────────────────────────────────────────────────

export function BudgetBreakdown() {
  const { user } = useAuth();
  const router = useRouter();
  const { projectId } = useParams() as { projectId: string };

  const isProducer = user?.role === "producer";
  const roleBase =
    user?.role === "accounts_team" ? "/accounts-team"
    : user?.role === "ceo" ? "/ceo"
    : user?.role === "finance_controller" ? "/finance-controller"
    : user?.role === "producer" ? "/producer"
    : "/accountant";

  const backHref = isProducer ? `/producer/budget-breakdown/${projectId}` : roleBase;
  const taxonomy = useProjectTaxonomy(projectId);

  const [summary, setSummary] = useState<Summary | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [entries, setEntries] = useState<BreakdownEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [entriesLoading, setEntriesLoading] = useState(false);

  // Drill-down state
  const [selectedHead, setSelectedHead] = useState<HeadRollup | null>(null);
  const [selectedVendor, setSelectedVendor] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api.get<Summary>(`/projects/${projectId}/total-movie-budget/summary`)
      .then(setSummary)
      .catch(() => setSummary(null))
      .finally(() => setLoading(false));
    api.get<Project>(`/projects/${projectId}`).then(setProject).catch(() => setProject(null));
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    setEntriesLoading(true);
    api.get<{ entries: BreakdownEntry[] }>(`/projects/${projectId}/entries?limit=500`)
      .then((r) => setEntries(r.entries || []))
      .catch(() => setEntries([]))
      .finally(() => setEntriesLoading(false));
  }, [projectId]);

  // Top-3 vendor chips per head for Level 1 preview
  const vendorChipsPerHead = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const e of entries) {
      const head = e.head_of_expense;
      if (!head) continue;
      const name = e.vendor_name || e.particular_name || "";
      if (!name) continue;
      if (!map[head]) map[head] = [];
      if (!map[head].includes(name)) map[head].push(name);
    }
    return map;
  }, [entries]);

  // Level 2 — vendor rollups for the selected head
  const vendorsInHead = useMemo<VendorRollup[]>(() => {
    if (!selectedHead) return [];
    const filtered = entries.filter((e) => e.head_of_expense === selectedHead.head_of_expense);
    const map = new Map<string, VendorRollup>();
    for (const e of filtered) {
      const name = e.vendor_name || e.particular_name || "—";
      const v = map.get(name) ?? { name, entryCount: 0, total: 0, paid: 0, balance: 0, entries: [] };
      v.entryCount++;
      v.total += Number(e.amount_to_be_paid) || 0;
      if (e.status === "payment_released") {
        v.paid += Number(e.released_amount || e.amount_to_be_paid) || 0;
      }
      v.entries.push(e);
      map.set(name, v);
    }
    return Array.from(map.values())
      .map((v) => ({ ...v, balance: v.total - v.paid }))
      .sort((a, b) => b.total - a.total);
  }, [selectedHead, entries]);

  // Level 3 — PR groups for selected vendor
  const prGroups = useMemo<PrGroup[]>(() => {
    if (!selectedHead || !selectedVendor) return [];
    const vendorEntries = entries.filter(
      (e) =>
        e.head_of_expense === selectedHead.head_of_expense &&
        (e.vendor_name || e.particular_name || "—") === selectedVendor,
    );
    const map = new Map<string, PrGroup>();
    for (const e of vendorEntries) {
      const key =
        e.payment_req_no != null ? `PR-${e.payment_req_no}` : `E-${e.entry_number}`;
      const g = map.get(key) ?? {
        key,
        pr_no: e.payment_req_no ?? null,
        date: e.entry_date,
        entries: [],
        amount: 0,
        paid: 0,
      };
      g.entries.push(e);
      g.amount += Number(e.amount_to_be_paid) || 0;
      if (e.status === "payment_released") {
        g.paid += Number(e.released_amount || e.amount_to_be_paid) || 0;
      }
      if (e.entry_date < g.date) g.date = e.entry_date;
      map.set(key, g);
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  }, [selectedHead, selectedVendor, entries]);

  // Running balance for Level 3
  const prGroupsWithBalance = useMemo(() => {
    const vendorTotal = vendorsInHead.find((v) => v.name === selectedVendor)?.total ?? 0;
    let cumPaid = 0;
    return prGroups.map((g) => {
      cumPaid += g.paid;
      return { ...g, runningBalance: vendorTotal - cumPaid };
    });
  }, [prGroups, vendorsInHead, selectedVendor]);

  // ── heads grouped by phase for Level 1 ────────────────────────────────────
  const headsByPhase = useMemo(() => {
    if (!summary) return {} as Record<Phase, HeadRollup[]>;
    const byPhase: Record<Phase, HeadRollup[]> = {
      "Pre Production": [],
      "Running Process": [],
      "Post Production": [],
    };
    for (const h of summary.heads) {
      byPhase[taxonomy.phaseOf(h.head_of_expense)].push(h);
    }
    return byPhase;
  }, [summary, taxonomy]);

  // ── helpers ────────────────────────────────────────────────────────────────

  function goBack() {
    if (selectedVendor) { setSelectedVendor(null); return; }
    if (selectedHead) { setSelectedHead(null); return; }
  }

  // ── render ─────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />

      {/* Breadcrumb */}
      <div className="px-6 py-3 border-b bg-white flex items-center gap-2 text-sm flex-shrink-0">
        <button
          onClick={() => { setSelectedHead(null); setSelectedVendor(null); }}
          className={`flex items-center gap-1.5 ${selectedHead ? "text-gray-400 hover:text-foreground" : "font-semibold text-foreground"}`}
        >
          <Layers size={15} /> Budget Breakdown
        </button>
        {selectedHead && (
          <>
            <ChevronRight size={14} className="text-gray-300" />
            <button
              onClick={() => setSelectedVendor(null)}
              className={`${selectedVendor ? "text-gray-400 hover:text-foreground" : "font-semibold text-foreground"}`}
            >
              {selectedHead.head_of_expense}
            </button>
          </>
        )}
        {selectedVendor && (
          <>
            <ChevronRight size={14} className="text-gray-300" />
            <span className="font-semibold text-foreground">{selectedVendor}</span>
          </>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center flex-1 text-gray-400 text-sm">Loading…</div>
      ) : !summary || summary.heads.length === 0 ? (
        <div className="flex flex-col items-center justify-center flex-1 gap-2 text-gray-400">
          <FolderOpen size={32} className="opacity-40" />
          <p className="text-sm">No budget defined yet.</p>
          <p className="text-xs">
            Add lines on the <strong>Total Movie Budget</strong> tab to see the breakdown.
          </p>
        </div>
      ) : !selectedHead ? (
        /* ── Level 1: Hero + Heads list ─────────────────────────────────── */
        <div className="flex-1 overflow-y-auto p-5 bg-gray-50">
          <div className="max-w-5xl mx-auto space-y-4">

            {/* Hero card */}
            {(() => {
              const total = Number(summary?.total_budgeted ?? 0);
              const spent = Number(project?.net_advance ?? 0);
              const remaining = total - spent;
              const tone = budgetTone(spent, total);
              const pct = budgetTonePct(spent, total);
              const inner = (
                <div>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Total Movie Budget
                    </p>
                    <div className="flex items-center gap-2">
                      {tone !== "ok" && (
                        <span
                          className={`text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded ${TONE_BG[tone]}`}
                        >
                          {pct}% used
                        </span>
                      )}
                      {!isProducer && <ChevronRight size={16} className="text-muted-foreground/50 group-hover:text-primary" />}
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
                </div>
              );
              return isProducer ? (
                <div className="bg-white rounded-2xl shadow-sm p-6">{inner}</div>
              ) : (
                <Link
                  href={`${roleBase}/projects/${projectId}/budget`}
                  className="block bg-white rounded-2xl shadow-sm p-6 hover:bg-secondary/30 cursor-pointer transition-colors group"
                >
                  {inner}
                </Link>
              );
            })()}

            {/* Heads table grouped by phase */}
            {PHASES.map((phase) => {
              const heads = headsByPhase[phase] ?? [];
              if (heads.length === 0) return null;
              return (
                <div key={phase}>
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground px-1 mb-1.5">
                    {phase}
                  </h3>
                  <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
                          <th className="px-4 py-2 text-left">Department</th>
                          <th className="px-4 py-2 text-left hidden sm:table-cell">Vendors</th>
                          <th className="px-4 py-2 text-right">Budgeted</th>
                          <th className="px-4 py-2 text-right">Paid</th>
                          <th className="px-4 py-2 text-right">Balance</th>
                          <th className="px-2 py-2 w-6" />
                        </tr>
                      </thead>
                      <tbody>
                        {heads.map((h) => {
                          const chips = (vendorChipsPerHead[h.head_of_expense] ?? []).slice(0, 3);
                          const tone = budgetTone(h.paid, h.budgeted);
                          return (
                            <tr
                              key={h.head_of_expense}
                              onClick={() => setSelectedHead(h)}
                              className="border-b border-border/50 last:border-0 hover:bg-secondary/20 cursor-pointer transition-colors"
                            >
                              <td className="px-4 py-3 font-medium text-foreground">{h.head_of_expense}</td>
                              <td className="px-4 py-3 hidden sm:table-cell">
                                <div className="flex gap-1 flex-wrap">
                                  {chips.map((c) => (
                                    <span key={c} className="text-[10px] bg-secondary px-1.5 py-0.5 rounded text-muted-foreground max-w-[100px] truncate">
                                      {initials(c)}
                                    </span>
                                  ))}
                                  {(vendorChipsPerHead[h.head_of_expense] ?? []).length > 3 && (
                                    <span className="text-[10px] text-muted-foreground/60">
                                      +{(vendorChipsPerHead[h.head_of_expense] ?? []).length - 3}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums text-[13px]">{fmt(h.budgeted)}</td>
                              <td className={`px-4 py-3 text-right font-mono tabular-nums text-[13px] ${TONE_TEXT[tone]}`}>{fmt(h.paid)}</td>
                              <td className={`px-4 py-3 text-right font-mono tabular-nums text-[13px] font-semibold ${h.balance < 0 ? "text-red-600" : "text-foreground"}`}>
                                {fmt(h.balance)}
                              </td>
                              <td className="px-2 py-3">
                                <ChevronRight size={14} className="text-muted-foreground/40" />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : !selectedVendor ? (
        /* ── Level 2: Vendors in the selected head ───────────────────────── */
        <div className="flex flex-col flex-1 min-h-0">
          {/* Back + head summary */}
          <div className="px-6 py-3 border-b bg-white flex items-center gap-4 flex-shrink-0">
            <button onClick={goBack} className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-foreground">
              <ChevronLeft size={16} /> All departments
            </button>
            <div className="ml-auto flex items-center gap-6 text-xs text-muted-foreground">
              <span>Budgeted <span className="font-mono text-foreground">{fmt(selectedHead.budgeted)}</span></span>
              <span>Paid <span className="font-mono text-foreground">{fmt(selectedHead.paid)}</span></span>
              <span>Balance <span className={`font-mono font-semibold ${selectedHead.balance < 0 ? "text-red-600" : "text-foreground"}`}>{fmt(selectedHead.balance)}</span></span>
            </div>
          </div>

          {entriesLoading ? (
            <div className="flex items-center justify-center flex-1 text-gray-400 text-sm">Loading…</div>
          ) : vendorsInHead.length === 0 ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-gray-400">
              <p className="text-sm">No entries for this department yet.</p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto p-5 bg-gray-50">
              <div className="max-w-4xl mx-auto bg-white rounded-xl shadow-sm overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
                      <th className="px-4 py-2.5 text-left">Vendor / Person</th>
                      <th className="px-4 py-2.5 text-right">Entries</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5 text-right">Paid</th>
                      <th className="px-4 py-2.5 text-right">Balance</th>
                      <th className="px-2 py-2.5 w-6" />
                    </tr>
                  </thead>
                  <tbody>
                    {vendorsInHead.map((v) => (
                      <tr
                        key={v.name}
                        onClick={() => setSelectedVendor(v.name)}
                        className="border-b border-border/50 last:border-0 hover:bg-secondary/20 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-[11px] font-semibold text-primary flex-shrink-0">
                              {initials(v.name)}
                            </div>
                            <span className="font-medium text-foreground">{v.name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{v.entryCount}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{fmt(v.total)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-green-700">{v.paid > 0 ? fmt(v.paid) : "—"}</td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-semibold ${v.balance < 0 ? "text-red-600" : "text-foreground"}`}>
                          {fmt(v.balance)}
                        </td>
                        <td className="px-2 py-3">
                          <ChevronRight size={14} className="text-muted-foreground/40" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ── Level 3: PR history for selected vendor ─────────────────────── */
        <div className="flex flex-col flex-1 min-h-0">
          {/* Back + vendor summary */}
          <div className="px-6 py-3 border-b bg-white flex items-center gap-4 flex-shrink-0">
            <button onClick={goBack} className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-foreground">
              <ChevronLeft size={16} /> {selectedHead.head_of_expense}
            </button>
            {(() => {
              const v = vendorsInHead.find((x) => x.name === selectedVendor);
              if (!v) return null;
              return (
                <div className="ml-auto flex items-center gap-6 text-xs text-muted-foreground">
                  <span>Total <span className="font-mono text-foreground">{fmt(v.total)}</span></span>
                  <span>Paid <span className="font-mono text-green-700">{fmt(v.paid)}</span></span>
                  <span>Balance <span className={`font-mono font-semibold ${v.balance < 0 ? "text-red-600" : "text-foreground"}`}>{fmt(v.balance)}</span></span>
                </div>
              );
            })()}
          </div>

          {prGroupsWithBalance.length === 0 ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-gray-400">
              <p className="text-sm">No payment records found.</p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto p-5 bg-gray-50">
              <div className="max-w-4xl mx-auto bg-white rounded-xl shadow-sm overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
                      <th className="px-4 py-2.5 text-left">PR #</th>
                      <th className="px-4 py-2.5 text-left">Date</th>
                      <th className="px-4 py-2.5 text-left">Description</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                      <th className="px-4 py-2.5 text-left">Status</th>
                      <th className="px-4 py-2.5 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prGroupsWithBalance.map((g) => {
                      const isSingle = g.entries.length === 1;
                      const desc = isSingle
                        ? g.entries[0].description
                        : `${g.entries.length} entries`;
                      const statusLabel = isSingle
                        ? (g.entries[0].status || "").replace(/_/g, " ")
                        : [...new Set(g.entries.map((e) => e.status.replace(/_/g, " ")))].join(" / ");

                      return (
                        <tr
                          key={g.key}
                          onClick={() => isSingle && router.push(`/entries/${g.entries[0].id}`)}
                          className={`border-b border-border/50 last:border-0 transition-colors ${isSingle ? "hover:bg-secondary/20 cursor-pointer" : ""}`}
                        >
                          <td className="px-4 py-3 font-mono text-[12px] text-primary font-semibold whitespace-nowrap">
                            {g.pr_no != null ? formatPrNumber(g.pr_no) : `#${g.entries[0].entry_number}`}
                          </td>
                          <td className="px-4 py-3 text-[12px] text-muted-foreground whitespace-nowrap">
                            {formatDate(g.date)}
                          </td>
                          <td className="px-4 py-3 max-w-[260px] truncate text-foreground" title={desc}>
                            {desc}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                            {fmt(g.amount)}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-muted-foreground capitalize">
                            {statusLabel}
                          </td>
                          <td className={`px-4 py-3 text-right font-mono tabular-nums text-[12px] font-semibold ${g.runningBalance < 0 ? "text-red-600" : "text-foreground"}`}>
                            {fmt(g.runningBalance)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
