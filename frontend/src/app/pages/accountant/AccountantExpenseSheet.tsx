"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { DateStripNav } from "@/app/components/shared/DateStripNav";
import { SpreadsheetEntryGrid } from "@/app/pages/accountant/SpreadsheetEntryGrid";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { HelpCircle } from "lucide-react";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/app/components/ui/tooltip";
import { todayISO } from "@/app/lib/formatters";

interface ProjectInfo {
  production_house_name?: string;
  code?: string;
  name?: string;
  next_payment_req_no?: number;
}

// Default production house shown when a project has no production_house_name set.
const COMPANY_NAME = "Sri Venkateshwara Creations Pvt Ltd";

// "2026-05-18" → "18-05-2026" (matches the Excel header date format).
const fmtHeaderDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}-${m}-${y}` : iso;
};

export function AccountantExpenseSheet() {
  const { projectId } = useParams() as { projectId: string };
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [refreshKey, setRefreshKey] = useState(0);
  const [project, setProject] = useState<ProjectInfo | null>(null);

  // Project info powers the heading block (company name, movie code) and the
  // next Payment Requisition number badge.
  const loadProject = useCallback(() => {
    if (!projectId) return;
    api
      .get<ProjectInfo>(`/projects/${projectId}`)
      .then(setProject)
      .catch(() => {});
  }, [projectId]);

  useEffect(() => { loadProject(); }, [loadProject, refreshKey]);

  const nextPr = project?.next_payment_req_no ?? 1;

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader projectId={projectId} backHref="/accountant" />

      {/* Title + date selector */}
      <div className="px-6 py-2.5 border-b border-border bg-card flex flex-wrap items-center gap-3 flex-shrink-0">
        <span className="text-[12px] font-semibold text-foreground tracking-[-0.01em]">New Payment Requisition</span>
        <TooltipProvider delayDuration={250}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center justify-center h-5 w-5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                aria-label="Status vs PR explained"
              >
                <HelpCircle size={13} strokeWidth={1.5} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-[280px] text-[11px] leading-relaxed">
              <p className="font-semibold mb-1">Status and PR are independent.</p>
              <p>
                <span className="font-semibold">Status</span> tracks where the entry is in the
                approval workflow (Pending → Under Review → Approved → Released).
              </p>
              <p className="mt-1">
                <span className="font-semibold">PR #</span> groups entries into a payment
                requisition batch when you click <span className="font-semibold">Save all</span>.
                An entry can be PR-stamped while still Pending, and vice versa — the two move
                on their own clocks.
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        {projectId && (
          <DateStripNav
            projectId={projectId}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            refreshKey={refreshKey}
          />
        )}
      </div>

      {/* Heading block — mirrors the Excel header; auto-filled, read-only, stacked. */}
      <div className="px-6 py-3 border-b border-border bg-secondary/30 flex flex-col gap-y-1 text-[12px] flex-shrink-0">
        <div>
          <span className="text-muted-foreground">Company Name: </span>
          <span className="font-semibold text-foreground">{project?.production_house_name?.trim() || COMPANY_NAME}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Movie Name: </span>
          <span className="font-semibold text-foreground font-mono tabular-nums">{project?.code || "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Payment Requisition No: </span>
          <span className="font-semibold text-foreground font-mono tabular-nums">{nextPr}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Date: </span>
          <span className="font-semibold text-foreground font-mono tabular-nums">{fmtHeaderDate(selectedDate)}</span>
        </div>
      </div>

      {/* Body — spreadsheet entry only */}
      <div className="flex-1 overflow-hidden">
        <SpreadsheetEntryGrid
          projectId={projectId}
          selectedDate={selectedDate}
          onSaved={() => {
            loadProject();
            setRefreshKey((k) => k + 1);
          }}
        />
      </div>
    </div>
  );
}
