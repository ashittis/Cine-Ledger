"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { budgetTone, budgetTonePct, TONE_BG, TONE_TEXT } from "@/app/lib/formatters";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { ChevronLeft } from "lucide-react";

interface Project {
  id: string;
  name: string;
  code: string;
  production_house_name?: string;
  budget_total?: number;
  total_spent?: number;
  entry_count?: number;
}

interface Props {
  projectId: string;
  backHref: string;
  actions?: React.ReactNode;
}

export function ProjectWorkspaceHeader({ projectId, backHref, actions }: Props) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);

  useEffect(() => {
    if (!projectId) return;
    api
      .get<Project>(`/projects/${projectId}`)
      .then(setProject)
      .catch(() => router.replace(backHref));
  }, [projectId, backHref, router]);

  const spent = Number(project?.total_spent ?? 0);
  const budget = Number(project?.budget_total ?? 0);
  const tone = budgetTone(spent, budget);
  const ratePct = budgetTonePct(spent, budget);

  return (
    <div className="px-6 py-4 border-b border-border bg-card flex flex-wrap items-center justify-between gap-4 flex-shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={() => router.push(backHref)}
          className="flex items-center gap-1 h-7 px-2 -ml-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors flex-shrink-0"
        >
          <ChevronLeft size={14} strokeWidth={1.5} />
          <span className="text-[12px]">All Projects</span>
        </button>
        <span className="text-border-strong">·</span>
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="text-[18px] font-semibold tracking-[-0.02em] text-foreground truncate">
              {project?.name ?? "…"}
            </span>
            <span className="text-[12px] text-muted-foreground font-mono tabular-nums">
              {project?.code}
            </span>
          </div>
          {project?.production_house_name && (
            <p className="text-[11px] text-muted-foreground truncate">
              {project.production_house_name}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-5">
        <div className="hidden md:flex items-center gap-5">
          <div>
            <p className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
              Entries
            </p>
            <p className="text-[13px] font-mono tabular-nums font-medium text-foreground">
              {project?.entry_count ?? 0}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
              Spent
            </p>
            <AmountDisplay amount={spent} size="md" className={`font-medium ${TONE_TEXT[tone]}`} />
          </div>
          {budget > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
                Budget
              </p>
              <AmountDisplay amount={budget} size="md" muted className="font-medium" />
            </div>
          )}
          {tone !== "ok" && (
            <span
              className={`text-[10px] font-semibold uppercase tracking-[0.04em] px-1.5 h-5 rounded inline-flex items-center ${TONE_BG[tone]}`}
              title={tone === "red" ? "Near or over budget" : "Approaching budget"}
            >
              {ratePct}% used
            </span>
          )}
        </div>
        {actions}
      </div>
    </div>
  );
}
