const BASE = "/api/v1";

function getToken(): string | null {
  return localStorage.getItem("cine_ledger_token");
}

/** Stable per-tab identifier for collaborative edits.
 * Echoed back in SSE events so a tab can ignore its own broadcasts. */
export function getClientId(): string {
  if (typeof window === "undefined") return "";
  try {
    let id = sessionStorage.getItem("cl-client-id");
    if (!id) {
      id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessionStorage.setItem("cl-client-id", id);
    }
    return id;
  } catch {
    return "";
  }
}

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  // Tag every request with the tab's client id so the realtime stream
  // can avoid echoing the originator's own writes.
  const cid = getClientId();
  if (cid) headers["X-Client-Id"] = cid;

  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${BASE}${path}`, { ...options, headers });

  if (res.status === 401) {
    localStorage.removeItem("cine_ledger_token");
    window.location.href = "/login";
    throw new ApiError(401, "Unauthorized");
  }

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      message = data.detail || data.message || message;
    } catch {}
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

async function downloadFile(path: string, filename: string): Promise<void> {
  const token = getToken();
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { headers });
  if (!res.ok) throw new ApiError(res.status, `Download failed: HTTP ${res.status}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Fetch a short-lived presigned S3 URL for a document. Goes through the
 * authenticated `request()` path (Bearer token attached) and skips the GET
 * cache so every call mints a fresh, unexpired URL. The returned `url` can be
 * used directly as an `<img>`/`<iframe>` src — it carries its own S3 signature
 * and needs no auth header. `mime_type` is the canonical (extension-derived)
 * type. Pass `{ download: true }` for an attachment-download URL instead of an
 * inline-view one. */
export function getDocumentUrl(
  docId: string,
  opts: { download?: boolean } = {},
): Promise<{ url: string; mime_type: string; file_name: string }> {
  const q = opts.download ? "?download=true" : "";
  return request(`/documents/${docId}/url${q}`, { method: "GET" });
}

// ── In-memory GET cache (30 s TTL) ───────────────────────────────────────────
const _cache = new Map<string, { data: unknown; ts: number }>();
const CACHE_TTL = 30_000;

function getCached<T>(path: string): T | undefined {
  const hit = _cache.get(path);
  return hit && Date.now() - hit.ts < CACHE_TTL ? (hit.data as T) : undefined;
}
function setCached(path: string, data: unknown) {
  _cache.set(path, { data, ts: Date.now() });
}
export function bustCache() {
  _cache.clear();
}

/** Bust every cached GET whose path starts with `prefix`. Used by realtime
 * stream handlers — when project X's budget-lines change remotely, we invalidate
 * `/projects/X/budget-lines` (and any query-string variants) so the next fetch
 * hits the network. */
export function bustCachePath(prefix: string) {
  for (const key of Array.from(_cache.keys())) {
    if (key.startsWith(prefix)) _cache.delete(key);
  }
}

interface GetOpts {
  /** When true, skip the 30s in-memory GET cache (read + write).
   * Use for live endpoints like /search where every keystroke needs fresh data. */
  fresh?: boolean;
}

export const api = {
  get: <T>(path: string, opts: GetOpts = {}): Promise<T> => {
    if (!opts.fresh) {
      const hit = getCached<T>(path);
      if (hit !== undefined) return Promise.resolve(hit);
    }
    return request<T>(path, { method: "GET" }).then((data) => {
      if (!opts.fresh) setCached(path, data);
      return data;
    });
  },
  post: <T>(path: string, body?: unknown) => {
    bustCache();
    return request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
  },
  patch: <T>(path: string, body?: unknown) => {
    bustCache();
    return request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined });
  },
  put: <T>(path: string, body?: unknown) => {
    bustCache();
    return request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined });
  },
  delete: <T>(path: string) => {
    bustCache();
    return request<T>(path, { method: "DELETE" });
  },
  upload: <T>(path: string, formData: FormData) => {
    bustCache();
    return request<T>(path, { method: "POST", body: formData });
  },
  download: (path: string, filename: string) => downloadFile(path, filename),
};

export { ApiError };
