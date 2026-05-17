type EntryStatus = "pending" | "under_review" | "approved" | "flagged" | "payment_released";

const STATUS_CONFIG: Record<EntryStatus, { label: string; bg: string; text: string; dot: string }> = {
  pending: { label: "Pending", bg: "#FEF3C7", text: "#92400E", dot: "#D97706" },
  under_review: { label: "Under Review", bg: "#DBEAFE", text: "#1E40AF", dot: "#2563EB" },
  approved: { label: "Approved", bg: "#DCFCE7", text: "#166534", dot: "#16A34A" },
  flagged: { label: "Flagged", bg: "#FEE2E2", text: "#991B1B", dot: "#DC2626" },
  payment_released: { label: "Payment Released", bg: "#14532D", text: "#ffffff", dot: "#4ADE80" },
};

export function StatusBadge({ status }: { status: EntryStatus }) {
  const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap"
      style={{ backgroundColor: cfg.bg, color: cfg.text }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full flex-shrink-0"
        style={{ backgroundColor: cfg.dot }}
      />
      {cfg.label}
    </span>
  );
}
