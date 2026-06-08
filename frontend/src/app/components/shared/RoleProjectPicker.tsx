"use client";

import { useEffect, useState } from "react";
import { api } from "@/app/lib/api";
import { FYLandingView } from "@/app/components/shared/FYLandingView";
import type { ProjectCard } from "@/app/components/shared/ProjectCardGrid";

/** Generic project picker landing for any role. Lands at `basePath` and routes
 * to `${basePath}/projects/{id}` on click. Used by the chain reviewer roles
 * (audit / finance-controller / ceo / ep) so they review PRs project-by-project. */
export function RoleProjectPicker({ basePath }: { basePath: string }) {
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<ProjectCard[]>("/projects")
      .then(setProjects)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return <FYLandingView basePath={basePath} projects={projects} loading={loading} />;
}
