"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { HelloBar } from "@/app/components/shared/HelloBar";
import { Film, ChevronRight } from "lucide-react";

const PROJECT_HUES = [
  "#6366f1", "#f59e0b", "#10b981", "#3b82f6", "#ec4899", "#8b5cf6",
];

interface Project {
  id: string;
  name: string;
  code: string;
}

export function ProducerBudgetBreakdownHome() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<Project[]>("/projects")
      .then((d) => setProjects(d || []))
      .catch(() => setProjects([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-gray-50">
        <div className="max-w-2xl mx-auto space-y-4">
          <HelloBar />

          {loading ? (
            <div className="flex items-center justify-center h-32 text-gray-400 text-sm">Loading…</div>
          ) : projects.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-gray-400 text-sm">No projects found.</div>
          ) : (
            <div className="space-y-3">
              {projects.map((p, idx) => {
                const hue = PROJECT_HUES[idx % PROJECT_HUES.length];
                return (
                  <div
                    key={p.id}
                    onClick={() => router.push(`/producer/budget-breakdown/${p.id}`)}
                    className="group bg-white border border-border rounded-2xl overflow-hidden shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all cursor-pointer"
                    style={{ borderLeft: `4px solid ${hue}` }}
                  >
                    <div className="flex items-center gap-3 px-5 py-5">
                      <Film size={18} style={{ color: hue }} className="flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <h3 className="text-[15px] font-semibold text-foreground leading-tight">{p.name}</h3>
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
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
