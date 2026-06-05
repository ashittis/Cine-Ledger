"use client";

import { useEffect, useRef } from "react";
import { getClientId, bustCachePath } from "@/app/lib/api";

/** Event shape from the SSE bus. `client_id` is the originator's tab id;
 * we ignore events whose client_id equals ours so we don't fight our
 * own optimistic edits. */
export interface StreamEvent {
  type: "created" | "updated" | "deleted";
  client_id: string | null;
  row?: Record<string, unknown>;
  id?: string;
}

type Channel = "budget-lines" | "entries" | "estimated-budget" | "funds" | "requisitions";

interface Options {
  /** When false, the hook tears down the connection (e.g. while the
   * page is hidden / no projectId yet). */
  enabled?: boolean;
}

/** Subscribe to a project's realtime stream and dispatch events to
 * `onEvent`. The hook handles reconnects, ignores self-echo events,
 * and busts the matching GET cache so subsequent fetches are fresh.
 *
 * The token is appended as a query param because `EventSource` cannot
 * set custom headers cross-browser. */
export function useProjectStream(
  projectId: string | undefined,
  channel: Channel,
  onEvent: (event: StreamEvent) => void,
  { enabled = true }: Options = {},
) {
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!enabled || !projectId || typeof window === "undefined") return;
    const token = localStorage.getItem("cine_ledger_token");
    if (!token) return;

    const url = `/api/v1/projects/${projectId}/${channel}/stream?token=${encodeURIComponent(token)}`;
    const cachePrefix = `/projects/${projectId}/${channel}`;
    const myClientId = getClientId();
    let es: EventSource | null = null;
    let closedByEffect = false;
    let backoff = 1000;
    let reconnectTimer: number | null = null;

    const dispatch = (type: StreamEvent["type"]) => (raw: MessageEvent) => {
      let payload: StreamEvent;
      try {
        payload = { type, ...JSON.parse(raw.data) };
      } catch { return; }
      // Bust HTTP cache so any subsequent `api.get(cachePrefix...)` is fresh.
      bustCachePath(cachePrefix);
      // Drop self-echo: our optimistic state already reflects this change.
      if (payload.client_id && payload.client_id === myClientId) return;
      handler.current(payload);
    };

    const connect = () => {
      es = new EventSource(url);
      es.addEventListener("created", dispatch("created"));
      es.addEventListener("updated", dispatch("updated"));
      es.addEventListener("deleted", dispatch("deleted"));
      es.addEventListener("open", () => { backoff = 1000; });
      es.addEventListener("error", () => {
        if (closedByEffect) return;
        es?.close();
        // Reconnect with capped exponential backoff. EventSource has its
        // own auto-reconnect but we close explicitly on auth/server errors.
        reconnectTimer = window.setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 15_000);
      });
    };

    connect();

    return () => {
      closedByEffect = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [projectId, channel, enabled]);
}
