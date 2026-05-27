"use client";

import { useCallback, useEffect, useRef } from "react";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

interface Options {
  /** ms to wait after the last change before flushing. */
  debounceMs?: number;
  /** Called when status changes for a given row. UI badge driven from here. */
  onStatusChange?: (rowKey: string | number, status: SaveStatus) => void;
}

/** Per-(rowKey,field) debounced autosave coordinator.
 *
 * `schedule(rowKey, field, runner)` registers a save task. The runner is an
 * async function that performs the actual PATCH/POST; it's called once per
 * row after the debounce window settles, regardless of how many cells in
 * that row changed.
 *
 * `flushAll()` runs every pending task immediately (used by "Save all"). */
export function useAutoSave({ debounceMs = 600, onStatusChange }: Options = {}) {
  const timers = useRef<Map<string | number, ReturnType<typeof setTimeout>>>(new Map());
  const pending = useRef<Map<string | number, () => Promise<void>>>(new Map());
  const inflight = useRef<Set<string | number>>(new Set());
  const savedTimer = useRef<Map<string | number, ReturnType<typeof setTimeout>>>(new Map());

  const setStatus = useCallback(
    (rowKey: string | number, status: SaveStatus) => onStatusChange?.(rowKey, status),
    [onStatusChange],
  );

  const run = useCallback(
    async (rowKey: string | number) => {
      const task = pending.current.get(rowKey);
      pending.current.delete(rowKey);
      timers.current.delete(rowKey);
      if (!task) return;
      if (inflight.current.has(rowKey)) {
        // Coalesce: re-schedule so the latest snapshot wins after the in-flight call settles.
        pending.current.set(rowKey, task);
        return;
      }
      inflight.current.add(rowKey);
      setStatus(rowKey, "saving");
      try {
        await task();
        setStatus(rowKey, "saved");
        const t = savedTimer.current.get(rowKey);
        if (t) clearTimeout(t);
        savedTimer.current.set(
          rowKey,
          setTimeout(() => setStatus(rowKey, "idle"), 1500),
        );
      } catch {
        setStatus(rowKey, "error");
      } finally {
        inflight.current.delete(rowKey);
        // If something queued during the in-flight call, run it now.
        if (pending.current.has(rowKey)) {
          void run(rowKey);
        }
      }
    },
    [setStatus],
  );

  const schedule = useCallback(
    (rowKey: string | number, runner: () => Promise<void>) => {
      pending.current.set(rowKey, runner);
      const prev = timers.current.get(rowKey);
      if (prev) clearTimeout(prev);
      timers.current.set(
        rowKey,
        setTimeout(() => void run(rowKey), debounceMs),
      );
    },
    [debounceMs, run],
  );

  const flushAll = useCallback(async () => {
    // Cancel debounce timers and run every pending task now.
    timers.current.forEach((t) => clearTimeout(t));
    timers.current.clear();
    const keys = Array.from(pending.current.keys());
    await Promise.all(keys.map((k) => run(k)));
  }, [run]);

  const cancel = useCallback((rowKey: string | number) => {
    const t = timers.current.get(rowKey);
    if (t) { clearTimeout(t); timers.current.delete(rowKey); }
    pending.current.delete(rowKey);
  }, []);

  useEffect(() => () => {
    timers.current.forEach((t) => clearTimeout(t));
    savedTimer.current.forEach((t) => clearTimeout(t));
  }, []);

  return { schedule, flushAll, cancel };
}
