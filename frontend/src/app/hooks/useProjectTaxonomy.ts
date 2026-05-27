"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, bustCachePath } from "@/app/lib/api";
import {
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
}

interface UseProjectTaxonomy {
  heads: string[];
  getSubheads: (head: string) => string[];
  /** Returns the production phase for any head (static or custom). Defaults
   * to "Pre Production" when no mapping exists. */
  phaseOf: (head: string) => Phase;
  /** Add a custom head. `phase` is required for custom heads; static heads
   * are not addable via this hook. */
  addHead: (name: string, phase?: Phase) => Promise<void>;
  addSubhead: (head: string, name: string) => Promise<void>;
  loading: boolean;
}

const EMPTY: CustomTaxonomy = { heads: [], subheads: {}, head_phases: {} };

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
 * local state. Other users see the new entries on next refetch (cache TTL 30 s).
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
        });
      })
      .catch(() => setCustom(EMPTY))
      .finally(() => setLoading(false));
  }, [projectId]);

  const mergedHeads = useMemo(() => {
    return ciDedupe(STATIC_HEADS, custom.heads);
  }, [custom.heads]);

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
      });
    },
    [projectId],
  );

  const addHead = useCallback(
    async (name: string, phase?: Phase) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      if (mergedHeads.some((h) => h.toLowerCase() === trimmed.toLowerCase())) return;
      const assignedPhase = phase ?? DEFAULT_PHASE;
      const next: CustomTaxonomy = {
        heads: [...custom.heads, trimmed],
        subheads: custom.subheads,
        head_phases: { ...custom.head_phases, [trimmed]: assignedPhase },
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

  return { heads: mergedHeads, getSubheads, phaseOf, addHead, addSubhead, loading };
}
