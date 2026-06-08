"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { todayISO, formatPrNumber } from "@/app/lib/formatters";
import { roleSegFor } from "@/app/lib/constants";
import { useAuth } from "@/app/context/AuthContext";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { Button } from "@/app/components/ui/button";
import { FileSpreadsheet, Download, Eye } from "lucide-react";
import { toast } from "sonner";

/** One row in the Payment Requisition Sheets list. Sourced from
 * `GET /projects/{id}/payment-requisitions` — stamped PRs only, newest
 * first. Drafts (entries with no PR) live on the "New Payment
 * Requisition" surface until the cashier stamps them via Save All. */
interface PrSheet {
  pr_number: number;
  pr_id: string | null;
  entry_count: number;
  primary_date: string | null;
  last_updated: string | null;
  download_url: string;
}

export function AssetsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { projectId } = useParams() as { projectId: string };
  const roleSeg = roleSegFor(user?.role);
  const backHref = user?.role === "accounts_team" ? "/accounts-team" : "/accountant";
  const [sheets, setSheets] = useState<PrSheet[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api.get<PrSheet[]>(`/projects/${projectId}/payment-requisitions`)
      .then(setSheets)
      .catch(() => setSheets([]))
      .finally(() => setLoading(false));
  }, [projectId]);

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref={backHref}
        actions={
          <Button size="sm" className="h-9 bg-primary hover:bg-primary-hover gap-1.5 text-xs"
            onClick={() => router.push(`/projects/${projectId}/sheet/${todayISO()}`)}>
            <FileSpreadsheet size={13} /> Today&apos;s Sheet
          </Button>
        }
      />

      <div className="px-6 py-3 border-b bg-white flex items-center flex-shrink-0">
        <span className="text-sm font-semibold text-foreground">Payment Requisition Sheets</span>
      </div>

      <div className="flex-1 overflow-y-auto p-5 bg-gray-50">
        {loading ? (
          <div className="flex items-center justify-center h-32 text-gray-400 text-sm">Loading…</div>
        ) : sheets.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3">
            <FileSpreadsheet size={32} className="text-gray-300" />
            <p className="text-sm text-gray-400">No stamped payment requisitions yet</p>
            <p className="text-xs text-gray-300">
              Add entries on the <strong>New Payment Requisition</strong> page and click
              Save All to stamp them with the next PR number.
            </p>
          </div>
        ) : (
          <div className="max-w-2xl space-y-2">
            <p className="text-xs text-gray-400 mb-4">
              {sheets.length} requisition{sheets.length !== 1 ? "s" : ""} · One sheet per stamped PR. Each PR is an immutable bundle even if multiple PRs were stamped on the same date.
            </p>
            {sheets.map((sheet) => {
              const dateLabel = sheet.primary_date
                ? new Date(sheet.primary_date + "T00:00:00").toLocaleDateString(
                    "en-IN", { day: "2-digit", month: "short", year: "numeric" },
                  )
                : "";
              return (
                <div key={sheet.pr_number}
                  className="bg-white rounded-xl border px-4 py-3 flex items-center justify-between hover:border-primary transition-colors">
                  <div className="flex items-center gap-3">
                    <FileSpreadsheet size={18} className="text-primary" />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono tabular-nums font-semibold text-foreground">
                          {formatPrNumber(sheet.pr_number)}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400">
                        {sheet.entry_count} {sheet.entry_count === 1 ? "entry" : "entries"}
                        {dateLabel ? ` · ${dateLabel}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5"
                      onClick={() =>
                        // Open the in-app PR detail table inside the project
                        // (keeps the project sidebar/context). The PR-numbered
                        // xlsx download still delivers the canonical bundle.
                        sheet.pr_id &&
                        router.push(`/${roleSeg}/projects/${projectId}/pr/${sheet.pr_id}`)
                      }
                      disabled={!sheet.pr_id}>
                      <Eye size={11} /> View
                    </Button>
                    <Button size="sm" className="h-7 bg-primary hover:bg-primary-hover text-xs gap-1.5"
                      onClick={async () => {
                        try {
                          await api.download(
                            // Strip the /api/v1 prefix — api.download adds it.
                            sheet.download_url.replace(/^\/api\/v1/, ""),
                            `${formatPrNumber(sheet.pr_number)}.xlsx`,
                          );
                        } catch { toast.error("Download failed"); }
                      }}>
                      <Download size={11} /> Download
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
