"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { Hourglass } from "lucide-react";
import { toast } from "sonner";
import { formatINR, formatPrNumber } from "@/app/lib/formatters";
import { roleHomeFor } from "@/app/lib/constants";
import { useProjectStream } from "@/app/hooks/useProjectStream";

/** Pending PR — flat list of every stamped PR entry that still has a non-zero
 * Pending Amount (Balance − Amount to be paid). One row per party/entry, so the
 * accountant sees exactly which parties still have something pending to pay.
 *
 * Live-refreshes whenever any entry on this project changes — when a payment is
 * released or its pending amount reaches 0, that row drops off on the next tick. */
interface PendingEntryRow {
  entry_id: string;
  payment_req_no: number | null;
  entry_date: string | null;
  party: string;
  vendor_name: string | null;
  head_of_expense: string | null;
  sub_head_of_expense: string | null;
  total_bill_amount: string;
  advance_paid: string;
  balance_amt_payable: string;
  amount_to_be_paid: string;
  pending_amount: string;
  status: string;
}

export function PendingPRPage() {
  const { user } = useAuth();
  const { projectId } = useParams() as { projectId: string };
  const backHref = roleHomeFor(user?.role);
  const [rows, setRows] = useState<PendingEntryRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const r = await api.get<{ rows: PendingEntryRow[] }>(
        `/projects/${projectId}/payment-requisitions/pending-entries`, { fresh: true },
      );
      setRows(r.rows || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load pending PR list");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  useProjectStream(
    projectId, "entries",
    useCallback(() => { void load(); }, [load]),
  );

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />

      <div className="px-6 py-3 border-b bg-white flex items-center gap-3 flex-shrink-0">
        <Hourglass size={14} className="text-amber-600" />
        <span className="text-sm font-semibold text-foreground">
          Pending Payment Requisitions
        </span>
        <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
          {rows.length} {rows.length === 1 ? "entry" : "entries"}
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-auto bg-gray-50">
        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center h-32 text-gray-400 text-sm">
            Loading…
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-2 text-center">
            <Hourglass size={28} className="text-gray-300" />
            <p className="text-sm text-gray-500">No pending payments</p>
            <p className="text-xs text-gray-400 max-w-md">
              Parties with a non-zero Pending Amount on a raised PR appear here.
            </p>
          </div>
        ) : (
          <table className="w-full text-sm border-collapse bg-white">
            <thead className="sticky top-0 bg-gray-100 text-[11px] uppercase tracking-wide text-gray-600">
              <tr>
                <th className="px-3 py-2 text-left font-medium">PR</th>
                <th className="px-3 py-2 text-left font-medium">Party</th>
                <th className="px-3 py-2 text-left font-medium">Head / Sub</th>
                <th className="px-3 py-2 text-right font-medium">Total Bill</th>
                <th className="px-3 py-2 text-right font-medium">Advance</th>
                <th className="px-3 py-2 text-right font-medium">Balance</th>
                <th className="px-3 py-2 text-right font-medium">To be paid now</th>
                <th className="px-3 py-2 text-right font-medium">Pending</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.entry_id} className="border-t hover:bg-amber-50/40">
                  <td className="px-3 py-2 font-mono tabular-nums text-gray-600">
                    {r.payment_req_no != null ? formatPrNumber(r.payment_req_no) : "—"}
                  </td>
                  <td className="px-3 py-2 font-medium text-foreground">{r.party}</td>
                  <td className="px-3 py-2 text-[12px] text-gray-500">
                    {[r.head_of_expense, r.sub_head_of_expense].filter(Boolean).join(" › ") || "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatINR(Number(r.total_bill_amount))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatINR(Number(r.advance_paid))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatINR(Number(r.balance_amt_payable))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatINR(Number(r.amount_to_be_paid))}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-amber-700">
                    {formatINR(Number(r.pending_amount))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
