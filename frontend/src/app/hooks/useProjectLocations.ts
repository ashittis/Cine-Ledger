"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/app/lib/api";

export interface ProjectLocation {
  name: string;
  shoot_days: number;
  light_days: number;
  travel_days: number;
  break_days: number;
}

/**
 * Reads + writes the project's shoot-location list. Mirrors the shape of
 * useProjectTaxonomy. Used by the Shooting / Art / Action / Songs tabs to
 * render their sub-tabs and by LocationManager for editing.
 */
export function useProjectLocations(projectId: string | undefined) {
  const [locations, setLocations] = useState<ProjectLocation[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const data = await api.get<ProjectLocation[]>(`/projects/${projectId}/locations`);
      setLocations(data ?? []);
    } catch {
      setLocations([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { reload(); }, [reload]);

  const save = useCallback(async (next: ProjectLocation[]) => {
    if (!projectId) return;
    const saved = await api.put<ProjectLocation[]>(
      `/projects/${projectId}/locations`,
      { locations: next },
    );
    setLocations(saved ?? []);
    return saved;
  }, [projectId]);

  return { locations, loading, reload, save };
}
