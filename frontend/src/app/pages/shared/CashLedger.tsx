"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { useProjectStream } from "@/app/hooks/useProjectStream";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { Button } from "@/app/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/app/components/ui/select";
import {
  formatINR, formatINROrDash, formatINRZero, formatDate,
} from "@/app/lib/formatters";
import { ArrowDownToLine, ArrowUpFromLine, PlusCircle, ArrowDownUp, Wallet, Receipt } from "lucide-react";
import { CashLedgerReleaseDialog } from "@/app/pages/shared/CashLedgerReleaseDialog";
import { CashLedgerRequestDialog } from "@/app/pages/shared/CashLedgerRequestDialog";
import { CashLedgerSpendDialog } from "@/app/pages/shared/CashLedgerSpendDialog";
import { AdvancePRDialog } from "@/app/pages/shared/AdvancePRDialog";

interface CashLedgerSummary {
  // v2 cash-plane shape — gross / returned / net kept distinct.
  gross_released: string | number;
  total_returned: string | number;
  net_advance: string | number;
  cash_spent: string | number;       // CASH-mode entries only
  cash_in_hand: string | number;
  opening_balance: string | number;
}

interface CashLedgerRow {
  // "spend_noncash" = non-cash entry shown for transparency but with
  // out_amount=0 (the balance doesn't move because HO's bank paid, not the cashier).
  kind: "release" | "return" | "spend" | "spend_noncash";
  date: string;
  particulars: string;
  in_amount: string | number;
  out_amount: string | number;
  balance: string | number;
  ref?: string | null;
  id: string;
  entry_id?: string | null;
  fund_release_id?: string | null;
  department?: string | null;
  payment_mode?: string | null;
}

interface CashLedgerResponse {
  summary: CashLedgerSummary;
  rows: CashLedgerRow[];
}

interface CashPositionByCashierRow {
  cashier_id: string;
  cashier_name: string;
  gross_released: string | number;
  total_returned: string | number;
  net_advance: string | number;
  cash_spent: string | number;
  cash_in_hand: string | number;
}

interface ProjectMeta {
  id: string;
  name: string;
  budget_total?: number | string;
  total_spent?: number | string;
}

interface CashierLite { id: string; name: string; }

interface Props {
  /** Drives which role-specific actions render and the back link.
   * v4 rename: "cashier" → "accountant" (per-project float-holder),
   * "accountant" → "accounts_team" (HO finance verifier). */
  role: "accountant" | "accounts_team" | "producer" | "executive_producer";
  /** When true, hides all action buttons (release / request). */
  readOnly?: boolean;
}

export function CashLedger({ role, readOnly = false }: Props) {
  const { user } = useAuth();
  const { projectId } = useParams() as { projectId: string };

  // Float-holder scope:
  //   • accountant: forced to self (the per-project float-holder)
  //   • accounts_team / producer / EP: picks from a dropdown (defaults to first)
  const isFloatHolder = role === "accountant";
  const [cashiers, setCashiers] = useState<CashierLite[]>([]);
  const [selectedCashierId, setSelectedCashierId] = useState<string>("");

  const [ledger, setLedger] = useState<CashLedgerResponse | null>(null);
  const [project, setProject] = useState<ProjectMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [sortDesc, setSortDesc] = useState(true);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [spendOpen, setSpendOpen] = useState(false);

  // Map role → role-home URL segment. Most roles match their slug; EP uses "ep";
  // accounts_team uses kebab-case "accounts-team" in the URL.
  const backHref = role === "executive_producer"
    ? "/ep"
    : role === "accounts_team"
      ? "/accounts-team"
      : `/${role}`;

  // Effective cashier the ledger is scoped to.
  const effectiveCashierId = isFloatHolder ? user?.id ?? "" : selectedCashierId;

  // Load project (for the header + Budget Remaining card).
  useEffect(() => {
    if (!projectId) return;
    api.get<ProjectMeta>(`/projects/${projectId}`).then(setProject).catch(() => {});
  }, [projectId]);

  // Load list of cashiers on this project (accountant / producer / EP path).
  useEffect(() => {
    if (!projectId || isFloatHolder) return;
    api.get<CashierLite[]>(`/projects/${projectId}/cashiers`)
      .then((list) => {
        setCashiers(list);
        if (list.length && !selectedCashierId) setSelectedCashierId(list[0].id);
      })
      .catch(() => setCashiers([]));
  }, [projectId, isFloatHolder, selectedCashierId]);

  const loadLedger = useCallback(() => {
    if (!projectId || !effectiveCashierId) {
      setLedger(null);
      return;
    }
    setLoading(true);
    const qs = new URLSearchParams({ cashier_id: effectiveCashierId });
    api.get<CashLedgerResponse>(`/projects/${projectId}/cash-ledger?${qs}`, { fresh: true })
      .then(setLedger)
      .catch(() => setLedger(null))
      .finally(() => setLoading(false));
  }, [projectId, effectiveCashierId]);

  useEffect(() => { loadLedger(); }, [loadLedger]);

  // Live updates: refresh on either funds OR entries channel changes.
  useProjectStream(projectId, "funds", () => loadLedger());
  useProjectStream(projectId, "entries", () => loadLedger());

  // ── derived UI values ────────────────────────────────────────────────
  const summary = ledger?.summary;
  const displayedRows = useMemo(() => {
    const rows = ledger?.rows ?? [];
    return sortDesc ? [...rows].reverse() : rows;
  }, [ledger, sortDesc]);

  const grossReleased = Number(summary?.gross_released ?? 0);
  const totalReturned = Number(summary?.total_returned ?? 0);
  const netAdvance    = Number(summary?.net_advance ?? 0);
  const cashSpent     = Number(summary?.cash_spent ?? 0);
  const cashInHand    = Number(summary?.cash_in_hand ?? 0);
  const budgetTotal     = Number(project?.budget_total ?? 0);
  const projectSpent    = Number(project?.total_spent ?? 0);
  const budgetRemaining = budgetTotal - projectSpent;

  const cashTone = cashInHand < 0 ? "text-danger" : cashInHand < netAdvance * 0.2 ? "text-warning" : "text-success";

  // Action visibility per role.
  // canRelease: Account's Team records the cash hand-off to the Accountant.
  // canRequest: the per-project Accountant asks Account's Team for a top-up.
  const canRelease = role === "accounts_team" && !readOnly;
  const canRequest = role === "accountant" && !readOnly;

  // Per-cashier breakdown (accountant only — sums never hide individual exposure).
  const [byCashier, setByCashier] = useState<CashPositionByCashierRow[]>([]);
  useEffect(() => {
    if (!projectId || isFloatHolder) { setByCashier([]); return; }
    api.get<CashPositionByCashierRow[]>(
      `/projects/${projectId}/cash-position-by-cashier`,
      { fresh: true },
    )
      .then(setByCashier)
      .catch(() => setByCashier([]));
  }, [projectId, isFloatHolder, ledger]);

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref={backHref}
        actions={
          <div className="flex items-center gap-2">
            {canRequest && (
              <>
                <Button size="sm" className="gap-1.5"
                  onClick={() => setAdvanceOpen(true)}>
                  <Wallet size={13} strokeWidth={1.5} /> Raise Advance PR
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5"
                  onClick={() => setSpendOpen(true)}
                  title="Log a cash spent from your float (informational — doesn't reduce movie budget)">
                  <Receipt size={13} strokeWidth={1.5} /> Add Cash Spent
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5"
                  onClick={() => setRequestOpen(true)}>
                  <PlusCircle size={13} strokeWidth={1.5} /> Request Funds
                </Button>
              </>
            )}
            {canRelease && cashiers.length > 0 && effectiveCashierId && (
              <Button size="sm" className="gap-1.5"
                onClick={() => setReleaseOpen(true)}>
                <ArrowDownToLine size={13} strokeWidth={1.5} /> Release Funds
              </Button>
            )}
          </div>
        }
      />

      {/* Cashier selector strip (accountant / producer / EP only). */}
      {!isFloatHolder && (
        <div className="px-6 py-2.5 border-b border-border bg-card flex flex-wrap items-center gap-3 flex-shrink-0">
          <span className="text-[12px] font-semibold text-foreground tracking-[-0.01em]">
            Cashier
          </span>
          {cashiers.length === 0 ? (
            <span className="text-[12px] text-muted-foreground italic">
              No active cashiers assigned to this project yet.
            </span>
          ) : (
            <Select value={selectedCashierId} onValueChange={setSelectedCashierId}>
              <SelectTrigger className="h-8 w-64 text-[12px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {cashiers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {/* Summary cards — Cash position (Plane B) and Budget context (Plane A)
         are deliberately split into separate clusters with distinct headings
         so a reader cannot confuse a released-cash figure with a budget figure. */}
      <div className="px-6 py-4 border-b border-border bg-secondary/30 flex flex-col gap-3 flex-shrink-0">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Cash position cluster — Released / (Returned) / Cash in Hand.
             Returned tile only renders if there have been returns, so the
             default 3-up layout collapses to 2-up cleanly. */}
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground font-semibold mb-2">
              Cash position (cashier's float)
            </p>
            <div className={`grid ${totalReturned > 0 ? "grid-cols-3" : "grid-cols-2"} gap-3`}>
              <SummaryTile
                label="Released"
                value={formatINRZero(grossReleased)}
                tone="text-foreground"
                icon={<ArrowDownToLine size={12} strokeWidth={1.5} />}
              />
              {totalReturned > 0 && (
                <SummaryTile
                  label="Returned"
                  value={formatINRZero(totalReturned)}
                  tone="text-warning"
                  icon={<ArrowUpFromLine size={12} strokeWidth={1.5} />}
                />
              )}
              <SummaryTile
                label="Cash in Hand"
                value={formatINRZero(cashInHand)}
                tone={cashTone}
                emphasized
              />
            </div>
            {cashSpent > 0 && (
              <p className="text-[10px] text-muted-foreground mt-1.5 font-mono">
                spent in cash: {formatINRZero(cashSpent)}
                {netAdvance > 0 && ` of ${formatINRZero(netAdvance)} net advance`}
              </p>
            )}
          </div>

          {/* Budget context cluster — visually distinct, labelled separately. */}
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground font-semibold mb-2">
              Budget context (project-wide)
            </p>
            <div className="grid grid-cols-3 gap-3">
              <SummaryTile
                label="Budget Total"
                value={formatINRZero(budgetTotal)}
                tone="text-foreground"
                muted
              />
              <SummaryTile
                label="Project Spent"
                value={formatINRZero(projectSpent)}
                tone="text-foreground"
              />
              <SummaryTile
                label="Budget Remaining"
                value={formatINRZero(budgetRemaining)}
                tone={budgetRemaining < 0 ? "text-danger" : "text-foreground"}
                emphasized
              />
            </div>
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground leading-tight">
          <span className="font-semibold">Cash position</span> tracks the float held by this cashier
          (cash released by accountant − CASH-mode spends).
          Bank/UPI/cheque spends count toward budget but <span className="font-semibold">never</span> drain the cashier's pocket.
          <span className="font-semibold"> Budget context</span> tracks the project's overall consumption — separate plane.
        </p>
      </div>

      {/* All-cashiers strip (accountant / producer / EP view). A negative
         cash_in_hand on one cashier is flagged red so it's never hidden
         by a positive on another. */}
      {!isFloatHolder && byCashier.length > 1 && (
        <div className="px-6 py-3 border-b border-border bg-card flex-shrink-0">
          <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground font-semibold mb-2">
            All cashiers on this project
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {byCashier.map((c) => {
              const inHand = Number(c.cash_in_hand);
              const negative = inHand < 0;
              return (
                <button
                  key={c.cashier_id}
                  type="button"
                  onClick={() => setSelectedCashierId(c.cashier_id)}
                  className={`text-left rounded-md border px-3 py-1.5 transition-colors ${
                    c.cashier_id === effectiveCashierId
                      ? "border-primary bg-primary/5"
                      : negative
                        ? "border-danger/40 bg-danger/5 hover:bg-danger/10"
                        : "border-border hover:bg-secondary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-foreground truncate">
                      {c.cashier_name}
                    </span>
                    {negative && (
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-danger">
                        Negative
                      </span>
                    )}
                  </div>
                  <p className={`text-[12px] font-mono tabular-nums mt-0.5 ${negative ? "text-danger" : "text-foreground"}`}>
                    {formatINRZero(inHand)}
                    <span className="text-muted-foreground"> · adv {formatINRZero(c.net_advance)}</span>
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Passbook table */}
      <div className="flex-1 overflow-auto bg-card">
        {loading ? (
          <div className="flex items-center justify-center h-32 text-muted-foreground text-[12px]">
            Loading…
          </div>
        ) : !effectiveCashierId ? (
          <div className="flex items-center justify-center h-32 text-muted-foreground text-[12px]">
            {isFloatHolder ? "No cashier context." : "Pick a cashier to view their ledger."}
          </div>
        ) : displayedRows.length === 0 ? (
          <div className="flex items-center justify-center h-32 text-muted-foreground text-[12px] px-6 text-center">
            No transactions yet. Releases from the accountant and entries logged by the cashier will appear here.
          </div>
        ) : (
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-card border-b border-border">
              <tr className="text-left text-muted-foreground">
                <th className="px-4 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Particulars</th>
                <th className="px-3 py-2 font-medium text-right font-mono">In</th>
                <th className="px-3 py-2 font-medium text-right font-mono">Out</th>
                <th className="px-3 py-2 font-medium text-right font-mono">Balance</th>
                <th className="px-3 py-2 font-medium">Ref</th>
                <th className="px-2 py-2 font-medium text-center w-8">
                  <button
                    type="button"
                    onClick={() => setSortDesc((v) => !v)}
                    className="hover:text-foreground"
                    title={`Sort ${sortDesc ? "oldest first" : "newest first"}`}
                  >
                    <ArrowDownUp size={12} strokeWidth={1.5} />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {displayedRows.map((r) => {
                const isNonCash = r.kind === "spend_noncash";
                return (
                  <tr
                    key={r.id}
                    className={`border-b border-border/50 hover:bg-secondary/30 ${isNonCash ? "opacity-60" : ""}`}
                  >
                    <td className="px-4 py-1.5 whitespace-nowrap tabular-nums">{formatDate(r.date)}</td>
                    <td className="px-3 py-1.5">
                      <TypeBadge kind={r.kind} />
                    </td>
                    <td className="px-3 py-1.5">
                      {r.entry_id && user?.role === "accounts_team" ? (
                        // Entry review page exists only for Account's Team; other
                        // roles (accountant viewing own ledger, producer/EP read-only)
                        // see plain text and navigate via their project sheet instead.
                        <a
                          href={`/accounts-team/entries/${r.entry_id}`}
                          className={`hover:underline ${isNonCash ? "text-muted-foreground italic" : "text-foreground"}`}
                        >
                          {r.particulars}
                        </a>
                      ) : (
                        <span className={isNonCash ? "text-muted-foreground italic" : "text-foreground"}>
                          {r.particulars}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums text-success">
                      {formatINROrDash(r.in_amount)}
                    </td>
                    <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${isNonCash ? "text-muted-foreground" : "text-danger"}`}>
                      {isNonCash ? "—" : formatINROrDash(r.out_amount)}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums font-medium">
                      {formatINR(r.balance)}
                    </td>
                    <td className="px-3 py-1.5 text-muted-foreground font-mono text-[11px]">
                      {r.ref || "—"}
                    </td>
                    <td />
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {canRelease && effectiveCashierId && (
        <CashLedgerReleaseDialog
          open={releaseOpen}
          onClose={() => setReleaseOpen(false)}
          projectId={projectId}
          cashiers={cashiers}
          defaultCashierId={effectiveCashierId}
          currentCashInHand={cashInHand}
          onSaved={() => { setReleaseOpen(false); loadLedger(); }}
        />
      )}
      {canRequest && (
        <CashLedgerRequestDialog
          open={requestOpen}
          onClose={() => setRequestOpen(false)}
          projectId={projectId}
          onSaved={() => { setRequestOpen(false); loadLedger(); }}
        />
      )}
      {canRequest && (
        <AdvancePRDialog
          open={advanceOpen}
          onClose={() => setAdvanceOpen(false)}
          projectId={projectId}
        />
      )}
      {canRequest && (
        <CashLedgerSpendDialog
          open={spendOpen}
          onClose={() => setSpendOpen(false)}
          projectId={projectId}
          onSaved={() => { setSpendOpen(false); loadLedger(); }}
        />
      )}
    </div>
  );
}

function SummaryTile({
  label, value, tone, icon, emphasized, muted,
}: {
  label: string;
  value: string;
  tone: string;
  icon?: React.ReactNode;
  emphasized?: boolean;
  muted?: boolean;
}) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground font-medium flex items-center gap-1">
        {icon}{label}
      </p>
      <p className={`font-mono tabular-nums ${emphasized ? "text-[15px] font-semibold" : "text-[13px] font-medium"} ${muted ? "text-muted-foreground" : tone}`}>
        {value}
      </p>
    </div>
  );
}

function TypeBadge({ kind }: { kind: CashLedgerRow["kind"] }) {
  const cfg = {
    release:       { label: "Release",  cls: "bg-success/15 text-success border-success/20" },
    return:        { label: "Return",   cls: "bg-warning/15 text-warning border-warning/20" },
    spend:         { label: "Spend",    cls: "bg-secondary text-foreground border-border" },
    spend_noncash: { label: "Non-cash", cls: "bg-muted/30 text-muted-foreground border-border italic" },
  }[kind];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-1.5 h-5 rounded text-[11px] font-medium whitespace-nowrap border ${cfg.cls}`}
      title={kind === "spend_noncash" ? "Paid by non-cash mode — not from cashier's float" : undefined}
    >
      {cfg.label}
    </span>
  );
}
