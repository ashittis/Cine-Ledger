"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, bustCachePath } from "@/app/lib/api";
import {
  GROUPS as STATIC_GROUPS,
  GROUP_TO_HEADS as STATIC_GROUP_TO_HEADS,
  HEAD_TO_GROUP as STATIC_HEAD_TO_GROUP,
  HEADS as STATIC_HEADS,
  SUBHEADS as STATIC_SUBHEADS,
  HEAD_TO_PHASE,
  DEFAULT_PHASE,
  type Phase,
} from "@/app/lib/expenseTaxonomy";

interface CustomTaxonomy {
  heads: string[];
  subheads: Record<string, string[]>;
  head_phases: Record<string, Phase>;
  head_groups: Record<string, string>;
}

export interface UseProjectTaxonomy {
  groups: string[];
  heads: string[];
  /** All heads belonging to the given group (static + custom). */
  getHeadsForGroup: (group: string) => string[];
  /** The group a given head belongs to (static or custom). */
  getGroupForHead: (head: string) => string;
  getSubheads: (head: string) => string[];
  /** Returns the production phase for any head (static or custom). */
  phaseOf: (head: string) => Phase;
  addHead: (name: string, phase?: Phase, group?: string) => Promise<void>;
  addSubhead: (head: string, name: string) => Promise<void>;
  loading: boolean;
}

const EMPTY: CustomTaxonomy = { heads: [], subheads: {}, head_phases: {}, head_groups: {} };

function ciDedupe(existing: string[], next: string[]): string[] {
  const seen = new Set(existing.map((s) => s.toLowerCase()));
  const out = [...existing];
  for (const v of next) {
    const t = v.trim();
    if (!t) continue;
    if (seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

/**
 * Fetches the project's custom taxonomy and exposes a merged view (static + custom)
 * alongside `addHead` / `addSubhead` mutators that PUT to the backend and update
 * local state.
 */
export function useProjectTaxonomy(projectId: string | undefined): UseProjectTaxonomy {
  const [custom, setCustom] = useState<CustomTaxonomy>(EMPTY);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api
      .get<CustomTaxonomy>(`/projects/${projectId}/custom-taxonomy`)
      .then((data) => {
        setCustom({
          heads: Array.isArray(data?.heads) ? data.heads : [],
          subheads: data?.subheads && typeof data.subheads === "object" ? data.subheads : {},
          head_phases:
            data?.head_phases && typeof data.head_phases === "object"
              ? (data.head_phases as Record<string, Phase>)
              : {},
          head_groups:
            data?.head_groups && typeof data.head_groups === "object"
              ? (data.head_groups as Record<string, string>)
              : {},
        });
      })
      .catch(() => setCustom(EMPTY))
      .finally(() => setLoading(false));
  }, [projectId]);

  const mergedHeads = useMemo(() => {
    return ciDedupe(STATIC_HEADS, custom.heads);
  }, [custom.heads]);

  const mergedGroups = useMemo(() => {
    const extraGroupValues = Object.values(custom.head_groups || {}).filter(Boolean);
    return ciDedupe(STATIC_GROUPS, extraGroupValues);
  }, [custom.head_groups]);

  const getHeadsForGroup = useCallback(
    (group: string): string[] => {
      const staticHeads = STATIC_GROUP_TO_HEADS[group] ?? [];
      const customHeads = custom.heads.filter(
        (h) => (custom.head_groups[h] ?? "") === group,
      );
      return ciDedupe(staticHeads, customHeads);
    },
    [custom.heads, custom.head_groups],
  );

  const getGroupForHead = useCallback(
    (head: string): string => {
      return STATIC_HEAD_TO_GROUP[head] ?? custom.head_groups[head] ?? "";
    },
    [custom.head_groups],
  );

  const getSubheads = useCallback(
    (head: string): string[] => {
      const staticSubs = STATIC_SUBHEADS[head] ?? [];
      const customSubs = custom.subheads[head] ?? [];
      return ciDedupe(staticSubs, customSubs);
    },
    [custom.subheads],
  );

  const phaseOf = useCallback(
    (head: string): Phase => {
      return HEAD_TO_PHASE[head] ?? custom.head_phases[head] ?? DEFAULT_PHASE;
    },
    [custom.head_phases],
  );

  const persist = useCallback(
    async (next: CustomTaxonomy) => {
      if (!projectId) return;
      bustCachePath(`/projects/${projectId}/custom-taxonomy`);
      const res = await api.put<CustomTaxonomy>(
        `/projects/${projectId}/custom-taxonomy`,
        next,
      );
      setCustom({
        heads: Array.isArray(res?.heads) ? res.heads : [],
        subheads: res?.subheads && typeof res.subheads === "object" ? res.subheads : {},
        head_phases:
          res?.head_phases && typeof res.head_phases === "object"
            ? (res.head_phases as Record<string, Phase>)
            : {},
        head_groups:
          res?.head_groups && typeof res.head_groups === "object"
            ? (res.head_groups as Record<string, string>)
            : {},
      });
    },
    [projectId],
  );

  const addHead = useCallback(
    async (name: string, phase?: Phase, group?: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      if (mergedHeads.some((h) => h.toLowerCase() === trimmed.toLowerCase())) return;
      const assignedPhase = phase ?? DEFAULT_PHASE;
      const next: CustomTaxonomy = {
        heads: [...custom.heads, trimmed],
        subheads: custom.subheads,
        head_phases: { ...custom.head_phases, [trimmed]: assignedPhase },
        head_groups: { ...custom.head_groups, [trimmed]: group ?? "" },
      };
      setCustom(next);
      try {
        await persist(next);
      } catch (e) {
        setCustom(custom);
        throw e;
      }
    },
    [mergedHeads, custom, persist],
  );

  const addSubhead = useCallback(
    async (head: string, name: string) => {
      const trimmedHead = head.trim();
      const trimmed = name.trim();
      if (!trimmedHead || !trimmed) return;
      const currentSubs = getSubheads(trimmedHead);
      if (currentSubs.some((s) => s.toLowerCase() === trimmed.toLowerCase())) return;
      const next: CustomTaxonomy = {
        heads: custom.heads,
        subheads: {
          ...custom.subheads,
          [trimmedHead]: [...(custom.subheads[trimmedHead] ?? []), trimmed],
        },
        head_phases: custom.head_phases,
        head_groups: custom.head_groups,
      };
      setCustom(next);
      try {
        await persist(next);
      } catch (e) {
        setCustom(custom);
        throw e;
      }
    },
    [custom, getSubheads, persist],
  );

  return {
    groups: mergedGroups,
    heads: mergedHeads,
    getHeadsForGroup,
    getGroupForHead,
    getSubheads,
    phaseOf,
    addHead,
    addSubhead,
    loading,
  };
}
