type EntryStatus = "pending" | "under_review" | "approved" | "flagged" | "payment_released";

// Workflow has been simplified: there is no Submit / Approve / Release chain.
// Every entry is either Active (countable, normal) or Flagged (accountant
// marked it for follow-up). Legacy rows still carry under_review / approved /
// payment_released — collapse them all into "Active" for display.
const STATUS_CONFIG: Record<EntryStatus, { label: string; bgVar: string; textVar: string }> = {
  pending: {
    label: "Active",
    bgVar: "var(--status-pending-bg)",
    textVar: "var(--status-pending-text)",
  },
  under_review: {
    label: "Active",
    bgVar: "var(--status-pending-bg)",
    textVar: "var(--status-pending-text)",
  },
  approved: {
    label: "Active",
    bgVar: "var(--status-pending-bg)",
    textVar: "var(--status-pending-text)",
  },
  payment_released: {
    label: "Active",
    bgVar: "var(--status-pending-bg)",
    textVar: "var(--status-pending-text)",
  },
  flagged: {
    label: "Flagged",
    bgVar: "var(--status-flagged-bg)",
    textVar: "var(--status-flagged-text)",
  },
};

export function StatusBadge({ status }: { status: EntryStatus }) {
  const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
  return (
    <span
      className="inline-flex items-center gap-1.5 px-1.5 h-5 rounded text-[11px] font-medium whitespace-nowrap"
      style={{ backgroundColor: cfg.bgVar, color: cfg.textVar }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full flex-shrink-0 bg-current"
      />
      {cfg.label}
    </span>
  );
}
