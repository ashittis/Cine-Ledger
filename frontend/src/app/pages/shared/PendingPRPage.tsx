"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { Button } from "@/app/components/ui/button";
import { Hourglass, Download } from "lucide-react";
import { toast } from "sonner";
import {
  PendingPRTable,
  type PendingPRAggregateRow,
} from "@/app/components/shared/PendingPRTable";
import { useProjectStream } from "@/app/hooks/useProjectStream";

/** Pending PR — one row per budget-line particular that has at least
 * one stamped-but-unreleased entry. Replaces per-entry duplication
 * with a Budgeted / Paid / Pending / Remaining summary.
 *
 * Live-refreshes whenever any entry on this project changes — when
 * the accountant releases a payment, that line's Paid goes up and
 * Pending goes down on the next tick. If it was the last pending
 * entry for the line, the whole row disappears. */
export function PendingPRPage() {
  const { user } = useAuth();
  const { projectId } = useParams() as { projectId: string };
  const backHref = user?.role === "accounts_team" ? "/accounts-team" : "/accountant";
  const [rows, setRows] = useState<PendingPRAggregateRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const r = await api.get<{ rows: PendingPRAggregateRow[] }>(
        `/projects/${projectId}/payment-requisitions/pending`, { fresh: true },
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
          {rows.length} {rows.length === 1 ? "particular" : "particulars"}
        </span>
        <Button
          size="sm"
          className="ml-auto h-8 gap-1.5 text-xs"
          disabled={rows.length === 0}
          onClick={() =>
            api.download(
              `/projects/${projectId}/payment-requisitions/pending.xlsx`,
              "pending-pr.xlsx",
            ).catch((e) => toast.error(e instanceof Error ? e.message : "Download failed"))
          }
        >
          <Download size={12} /> Download Excel
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto bg-gray-50">
        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center h-32 text-gray-400 text-sm">
            Loading…
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-2 text-center">
            <Hourglass size={28} className="text-gray-300" />
            <p className="text-sm text-gray-500">No pending payment requisitions</p>
            <p className="text-xs text-gray-400 max-w-md">
              Every stamped PR in this project has been released. New
              particulars will land here automatically when the cashier
              stamps entries via <strong>Save All</strong> and the
              payment is still pending release.
            </p>
          </div>
        ) : (
          <PendingPRTable rows={rows} />
        )}
      </div>
    </div>
  );
}
