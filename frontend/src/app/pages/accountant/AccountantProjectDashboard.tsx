"use client";

import { useEffect, useState } from "react";
import { api } from "@/app/lib/api";
import { FYLandingView } from "@/app/components/shared/FYLandingView";
import type { ProjectCard } from "@/app/components/shared/ProjectCardGrid";

export function AccountantProjectDashboard() {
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
