"use client";

import { useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, FolderClosed } from "lucide-react";
import { HelloBar } from "@/app/components/shared/HelloBar";
import { ProjectCardGrid, type ProjectCard } from "@/app/components/shared/ProjectCardGrid";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import {
  currentFYKey,
  previousFYKey,
  fyKey,
  fyLabelFromKey,
  isInFY,
} from "@/app/lib/financialYear";

const FY_ACCENT_PALETTE = [
  { ring: "#3B82F6", tint: "#EFF6FF" },
  { ring: "#10B981", tint: "#ECFDF5" },
  { ring: "#A855F7", tint: "#FAF5FF" },
  { ring: "#F59E0B", tint: "#FFFBEB" },
  { ring: "#EC4899", tint: "#FDF2F8" },
  { ring: "#0EA5E9", tint: "#F0F9FF" },
];

interface Props {
  /** Role base path, e.g. "/accountant" or "/accounts-team". Project cards drill into `${basePath}/projects/{id}`. */
  basePath: string;
  projects: ProjectCard[];
  loading?: boolean;
}

interface FYStats {
  key: string;
  projectCount: number;
  totalBudget: number;
  totalSpent: number;
}

export function FYLandingView({ basePath, projects, loading }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeFY = searchParams.get("fy");

  // Build the FY list = (current ∪ previous ∪ keys derived from any project) sorted desc.
  const fyTiles = useMemo<FYStats[]>(() => {
    const stats = new Map<string, FYStats>();
    const seed = (key: string) => {
      if (!stats.has(key)) {
        stats.set(key, { key, projectCount: 0, totalBudget: 0, totalSpent: 0 });
      }
    };
    seed(currentFYKey());
    seed(previousFYKey());
    for (const p of projects) {
      const k = p.created_at ? fyKey(p.created_at) : currentFYKey();
      seed(k);
      const s = stats.get(k)!;
      s.projectCount += 1;
      s.totalBudget += Number(p.budget_total ?? 0);
      s.totalSpent += Number(p.total_spent ?? 0);
    }
    return Array.from(stats.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [projects]);

  // Mode B: drilled into one FY → filter project list and render cards
  if (activeFY) {
    const filtered = projects.filter((p) => p.created_at && isInFY(p.created_at, activeFY));
    return (
      <div className="p-6 w-full space-y-6 overflow-y-auto h-full">
        <HelloBar />

        <div>
          <button
            type="button"
            onClick={() => router.push(basePath)}
            className="inline-flex items-center gap-1 h-7 px-2 -ml-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary text-[12px] transition-colors"
          >
            <ChevronLeft size={13} strokeWidth={1.5} />
            All Financial Years
          </button>
          <div className="mt-2 flex items-baseline gap-2">
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-foreground">
              {fyLabelFromKey(activeFY)}
            </h2>
            <span className="text-[12px] text-muted-foreground font-mono tabular-nums">
              {filtered.length} project{filtered.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        <ProjectCardGrid projects={filtered} basePath={basePath} loading={loading} />
      </div>
    );
  }

  // Mode A: FY picker
  return (
    <div className="p-6 w-full space-y-6 overflow-y-auto h-full">
      <HelloBar />

      <div>
        <div className="flex items-baseline gap-2 mb-3">
          <h2 className="text-[10px] font-semibold tracking-[0.04em] uppercase text-foreground">
            Financial Years
          </h2>
          <span className="text-[12px] text-muted-foreground font-mono tabular-nums">
            {fyTiles.length}
          </span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="bg-card border border-border rounded-lg h-32 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {fyTiles.map((tile, idx) => {
              const accent = FY_ACCENT_PALETTE[idx % FY_ACCENT_PALETTE.length];
              const empty = tile.projectCount === 0;
              return (
                <button
                  key={tile.key}
                  onClick={() => router.push(`${basePath}?fy=${tile.key}`)}
                  className="relative text-left bg-card rounded-lg border border-border hover:border-border-strong shadow-[0_1px_2px_rgba(10,14,26,0.04)] hover:shadow-[0_2px_12px_rgba(10,14,26,0.08)] transition-all cursor-pointer group p-4 flex flex-col gap-4 overflow-hidden"
                >
                  <span
                    aria-hidden
                    className="absolute left-0 top-0 bottom-0 w-[3px]"
                    style={{ backgroundColor: accent.ring }}
                  />
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-9 h-9 rounded-md flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: accent.tint }}
                      >
                        <FolderClosed size={15} strokeWidth={1.75} style={{ color: accent.ring }} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-foreground truncate tracking-[-0.01em]">
                          {fyLabelFromKey(tile.key)}
                        </p>
                        <p className="text-[11px] text-muted-foreground font-mono tabular-nums mt-0.5">
                          Apr {tile.key.slice(0, 4)} – Mar {Number(tile.key.slice(0, 4)) + 1}
                        </p>
                      </div>
                    </div>
                    <ChevronRight
                      size={14}
                      strokeWidth={1.5}
                      className="text-muted-foreground group-hover:text-foreground transition-colors flex-shrink-0 mt-2"
                    />
                  </div>

                  <div className="flex items-end justify-between pt-3 border-t border-border">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
                        Projects
                      </p>
                      <p className="text-[20px] font-semibold font-mono tabular-nums tracking-[-0.01em] text-foreground leading-none mt-1">
                        {empty ? "—" : tile.projectCount}
                      </p>
                    </div>
                    {!empty && (
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground font-medium">
                          Spent
                        </p>
                        <AmountDisplay amount={tile.totalSpent} size="md" className="font-medium mt-1" />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
