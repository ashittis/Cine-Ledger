export function formatINR(
  amount: number | string | undefined | null,
  digits: number = 2,
): string {
  const num = Number(amount ?? 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(num);
}

/** Zero-decimal INR for headline numbers (dashboard cards, footers). */
export function formatINRZero(amount: number | string | undefined | null): string {
  return formatINR(amount, 0);
}

/** Compact INR — `₹2.50 Cr`, `₹50.00 L`, otherwise full 0-digit currency.
 * For dashboard tiles where wide values would crowd the layout. */
export function formatINRShort(amount: number | string | undefined | null): string {
  const n = Number(amount ?? 0);
  if (!n) return "₹0";
  if (n >= 1_00_00_000) return `₹${(n / 1_00_00_000).toFixed(2)} Cr`;
  if (n >= 1_00_000) return `₹${(n / 1_00_000).toFixed(2)} L`;
  return formatINRZero(n);
}

/** Same as `formatINR` but renders an em-dash for null/zero amounts —
 * the convention used by the daily-budget editable grids so empty cells
 * look quiet instead of `₹0.00`. */
export function formatINROrDash(
  amount: number | string | undefined | null,
  digits: number = 2,
): string {
  if (amount === null || amount === undefined || amount === "" || Number(amount) === 0) {
    return "—";
  }
  return formatINR(amount, digits);
}

export function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return "—";
  try {
    return new Date(dateStr).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

export function formatDateTime(dateStr: string | undefined | null): string {
  if (!dateStr) return "—";
  try {
    return new Date(dateStr).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateStr;
  }
}

export function formatDateForApi(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatEntryNumber(num: number): string {
  return `#${String(num).padStart(3, "0")}`;
}

/** Payment Requisition number — zero-padded 3-digit with `PR-` prefix.
 * Returns "—" for null/undefined so unstamped drafts render quietly. */
export function formatPrNumber(num: number | null | undefined): string {
  if (num === null || num === undefined) return "—";
  return `PR-${String(num).padStart(3, "0")}`;
}

export function todayISO(): string {
  return formatDateForApi(new Date());
}

// Burn-rate tone for budget-spent indicators (project, head, sub-head, ...).
// Defaults: ≥95 % red, ≥80 % amber, otherwise "ok". Returns Tailwind class hints
// callers can map to their UI.
export type BudgetTone = "ok" | "amber" | "red";

export function budgetTone(spent: number, budget: number): BudgetTone {
  if (!budget || budget <= 0) return "ok";
  const pct = (spent / budget) * 100;
  if (pct >= 95) return "red";
  if (pct >= 80) return "amber";
  return "ok";
}

export function budgetTonePct(spent: number, budget: number): number {
  if (!budget || budget <= 0) return 0;
  return Math.min(999, Math.round((spent / budget) * 100));
}

export const TONE_BG: Record<BudgetTone, string> = {
  ok:    "",
  amber: "bg-warning/10 text-warning border border-warning/20",
  red:   "bg-danger/10 text-danger border border-danger/20",
};

export const TONE_TEXT: Record<BudgetTone, string> = {
  ok:    "text-foreground",
  amber: "text-warning",
  red:   "text-danger",
};

export const TONE_BAR: Record<BudgetTone, string> = {
  ok:    "bg-primary",
  amber: "bg-warning",
  red:   "bg-danger",
};
