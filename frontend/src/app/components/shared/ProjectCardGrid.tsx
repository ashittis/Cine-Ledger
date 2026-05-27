"use client";

import { useRouter } from "next/navigation";
import { budgetTone, budgetTonePct, TONE_BAR, TONE_TEXT } from "@/app/lib/formatters";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { ChevronRight, FolderOpen, Film } from "lucide-react";

const ACCENT_PALETTE = [
  { ring: "#3B82F6", tint: "#EFF6FF" },
  { ring: "#10B981", tint: "#ECFDF5" },
  { ring: "#A855F7", tint: "#FAF5FF" },
  { ring: "#F59E0B", tint: "#FFFBEB" },
  { ring: "#EC4899", tint: "#FDF2F8" },
  { ring: "#0EA5E9", tint: "#F0F9FF" },
];

export interface ProjectCard {
  id: string;
  name: string;
  code: string;
  budget_total?: number;
  total_spent?: number;
  entry_count?: number;
  /** ISO datetime — used to bucket projects by financial year on the landing page. */
  created_at?: string;
}

interface Props {
  projects: ProjectCard[];
  basePath: string;
  loading?: boolean;
}

export function ProjectCardGrid({ projects, basePath, loading }: Props) {
  const router = useRouter();

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="bg-card border border-border rounded-lg h-40 animate-pulse" />
        ))}
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="bg-card border border-border rounded-lg p-12 text-center">
        <FolderOpen size={20} strokeWidth={1.5} className="mx-auto mb-3 text-muted-foreground" />
        <p className="text-[13px] text-foreground font-medium">No projects assigned</p>
        <p className="text-[11px] text-muted-foreground mt-1">
          Ask your admin to add you to a production.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
      {projects.map((p, idx) => {
        const spent = Number(p.total_spent ?? 0);
        const budget = Number(p.budget_total ?? 0);
        const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
        const tone = budgetTone(spent, budget);
        const ratePct = budgetTonePct(spent, budget);
        const accent = ACCENT_PALETTE[idx % ACCENT_PALETTE.length];
        return (
          <button
            key={p.id}
            onClick={() => router.push(`${basePath}/projects/${p.id}`)}
            className="relative text-left bg-card rounded-lg border border-border hover:border-border-strong shadow-[0_1px_2px_rgba(10,14,26,0.04)] hover:shadow-[0_2px_12px_rgba(10,14,26,0.08)] transition-all cursor-pointer group p-4 flex flex-col gap-4 overflow-hidden"
          >
            {/* Accent strip */}
            <span
              aria-hidden
              className="absolute left-0 top-0 bottom-0 w-[3px]"
              style={{ backgroundColor: accent.ring }}
            />

            {/* Header row */}
            <div className="flex items-start justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-9 h-9 rounded-md flex items-center justify-center flex-shrink-0"
                  style={{ backgroundColor: accent.tint }}
                >
                  <Film size={15} strokeWidth={1.75} style={{ color: accent.ring }} />
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-foreground truncate tracking-[-0.01em]">
                    {p.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground font-mono tabular-nums mt-0.5">
                    {p.code} · {p.entry_count ?? 0} entries
                  </p>
                </div>
              </div>
              <ChevronRight
                size={14}
                strokeWidth={1.5}
                className="text-muted-foreground group-hover:text-foreground transition-colors flex-shrink-0 mt-2"
              />
            </div>

            {/* Burn bar */}
            {budget > 0 && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    Budget used
                  </span>
                  <span className={`text-[11px] font-mono tabular-nums font-medium ${TONE_TEXT[tone]}`}>
                    {ratePct}%
                  </span>
                </div>
                <div className="h-1 rounded-full bg-secondary overflow-hidden">
                  <div className={`h-full rounded-full ${TONE_BAR[tone]}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            )}

            {/* Footer numbers */}
            <div className="flex items-end justify-between pt-3 border-t border-border">
              <span className="text-[11px] text-muted-foreground pb-1 uppercase tracking-[0.04em]">
                Total spent
              </span>
              <AmountDisplay amount={spent} size="xl" className={TONE_TEXT[tone]} />
            </div>
          </button>
        );
      })}
    </div>
  );
}
