"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { Film, ChevronRight, AlertCircle } from "lucide-react";

interface Project {
  id: string;
  name: string;
  code: string;
}

interface PRItem {
  id: string;
  project_id: string;
  requires_my_action: boolean;
}

const PROJECT_HUES = [
  "#6366f1", "#f59e0b", "#10b981", "#3b82f6", "#ec4899", "#8b5cf6",
];

export function ProducerPRInboxHome() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [prItems, setPrItems] = useState<PRItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get<Project[]>("/projects"),
      api.get<PRItem[]>("/payment-requisitions/inbox/me").catch(() => [] as PRItem[]),
    ])
      .then(([projs, prs]) => {
        setProjects(projs || []);
        setPrItems(Array.isArray(prs) ? prs : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // Per-project PR counts
  const prCountByProject: Record<string, number> = {};
  const actionCountByProject: Record<string, number> = {};
  for (const pr of prItems) {
    if (!pr.project_id) continue;
    prCountByProject[pr.project_id] = (prCountByProject[pr.project_id] ?? 0) + 1;
    if (pr.requires_my_action) {
      actionCountByProject[pr.project_id] = (actionCountByProject[pr.project_id] ?? 0) + 1;
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-gray-50">
        <div className="max-w-2xl mx-auto space-y-3">
          {loading ? (
            <div className="flex items-center justify-center h-32 text-gray-400 text-sm">Loading…</div>
          ) : projects.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-gray-400 text-sm">No projects found.</div>
          ) : (
            projects.map((p, idx) => {
              const hue = PROJECT_HUES[idx % PROJECT_HUES.length];
              const prCount = prCountByProject[p.id] ?? 0;
              const actionCount = actionCountByProject[p.id] ?? 0;

              return (
                <div
                  key={p.id}
                  onClick={() => router.push(`/producer/pr-inbox/${p.id}`)}
                  className="group bg-white border border-border rounded-2xl overflow-hidden shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all cursor-pointer"
                  style={{ borderLeft: `4px solid ${hue}` }}
                >
                  <div className="flex items-center gap-3 px-5 py-5">
                    <Film size={18} style={{ color: hue }} className="flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-[15px] font-semibold text-foreground leading-tight">{p.name}</h3>
                        {actionCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 h-5 rounded-full text-[10px] font-bold bg-red-500 text-white flex-shrink-0">
                            <AlertCircle size={9} strokeWidth={2} />
                            {actionCount} action{actionCount !== 1 ? "s" : ""}
                          </span>
                        )}
                        {prCount > 0 && actionCount === 0 && (
                          <span className="inline-flex items-center px-2 h-5 rounded-full text-[10px] font-semibold bg-blue-100 text-blue-700 flex-shrink-0">
                            {prCount} PR{prCount !== 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground font-mono mt-0.5">{p.code}</p>
                    </div>
                    <ChevronRight
                      size={16}
                      strokeWidth={1.5}
                      className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
