/**
 * Indian financial year helpers. FY runs April 1 → March 31.
 *
 *   month >= 4 (Apr-Dec): FY starts in this calendar year
 *   month  < 4 (Jan-Mar): FY started in the previous calendar year
 *
 * Examples:
 *   2026-05-10 → FY 2026-27 (key "2026-27")
 *   2026-02-15 → FY 2025-26 (key "2025-26")
 */

function toDate(d: Date | string | undefined | null): Date | null {
  if (!d) return null;
  if (d instanceof Date) return isNaN(d.getTime()) ? null : d;
  const parsed = new Date(d);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export function fyStartYear(d: Date | string | undefined | null): number {
  const date = toDate(d) ?? new Date();
  return date.getMonth() + 1 >= 4 ? date.getFullYear() : date.getFullYear() - 1;
}

/** "2026-27" — sortable, URL-safe. */
export function fyKey(d: Date | string | undefined | null): string {
  const start = fyStartYear(d);
  const end = (start + 1) % 100;
  return `${start}-${String(end).padStart(2, "0")}`;
}

/** "FY 2026-27" — human label. */
export function fyLabel(d: Date | string | undefined | null): string {
  return `FY ${fyKey(d)}`;
}

/** Parse "YYYY-YY" → { start, end }. End is the last millisecond of March 31. */
export function fyRange(key: string): { start: Date; end: Date } | null {
  const match = key.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const startYear = Number(match[1]);
  const start = new Date(startYear, 3, 1, 0, 0, 0, 0); // April 1, local
  const end = new Date(startYear + 1, 2, 31, 23, 59, 59, 999); // March 31, local
  return { start, end };
}

/** True when `d` falls inside FY `key`. */
export function isInFY(d: Date | string | undefined | null, key: string): boolean {
  const date = toDate(d);
  const range = fyRange(key);
  if (!date || !range) return false;
  return date >= range.start && date <= range.end;
}

export function currentFYKey(): string {
  return fyKey(new Date());
}

export function previousFYKey(): string {
  const start = fyStartYear(new Date()) - 1;
  const end = (start + 1) % 100;
  return `${start}-${String(end).padStart(2, "0")}`;
}

export function fyLabelFromKey(key: string): string {
  return `FY ${key}`;
}
