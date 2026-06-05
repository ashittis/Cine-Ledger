"use client";

import { useEffect, useState } from "react";
import { api } from "@/app/lib/api";
import { FYLandingView } from "@/app/components/shared/FYLandingView";
import type { ProjectCard } from "@/app/components/shared/ProjectCardGrid";

/** Project picker for the per-project Accountant role (was Cashier pre-v4).
 * Lands at /accountant and routes to /accountant/projects/{id} on click. */
export function AccountantProjectPicker() {
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<ProjectCard[]>("/projects")
      .then(setProjects)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return <FYLandingView basePath="/accountant" projects={projects} loading={loading} />;
}
