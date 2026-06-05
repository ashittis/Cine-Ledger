"use client";

import { useEffect, useState } from "react";
import { api } from "@/app/lib/api";
import { FYLandingView } from "@/app/components/shared/FYLandingView";
import type { ProjectCard } from "@/app/components/shared/ProjectCardGrid";

/** Project picker for the Account's Team role (was Accountant pre-v4).
 * Lands at /accounts-team and routes to /accounts-team/projects/{id} on click. */
export function AccountsTeamProjectDashboard() {
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<ProjectCard[]>("/projects")
      .then(setProjects)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return <FYLandingView basePath="/accounts-team" projects={projects} loading={loading} />;
}
