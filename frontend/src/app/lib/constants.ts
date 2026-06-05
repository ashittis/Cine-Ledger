// v4 role re-addressing (matches the production house's PR sheet chain).
// Pre-v4 had `cashier` + `accountant`; the rename:
//   old "cashier"   → "accountant"     (per-project; PR preparer)
//   old "accountant" → "accounts_team"  (per-project; HO finance verifiers)
// Three new company-wide roles join: audit, finance_controller, ceo.
export type Role =
  | "admin"
  | "producer"
  | "executive_producer"
  | "accountant"
  | "accounts_team"
  | "audit"
  | "finance_controller"
  | "ceo";

export const ROLE_HOME: Record<Role, string> = {
  admin: "/admin",
  producer: "/producer",
  executive_producer: "/ep",
  accountant: "/accountant",
  accounts_team: "/accounts-team",
  audit: "/audit",
  finance_controller: "/finance-controller",
  ceo: "/ceo",
};

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  producer: "Producer",
  executive_producer: "Executive Producer",
  accountant: "Accountant",
  accounts_team: "Account's Team",
  audit: "Audit",
  finance_controller: "Finance Controller",
  ceo: "CEO",
};

/** The role's home URL path (with leading slash). Use this instead of inline
 * ternaries — single source of truth, prevents Phase 1.5-style 404s. */
export function roleHomeFor(role: Role | undefined | null): string {
  return role ? ROLE_HOME[role] : "/";
}

/** The role's URL segment WITHOUT the leading slash (for use inside template
 * literals like `/${roleSegFor(user.role)}/projects/${id}`). */
export function roleSegFor(role: Role | undefined | null): string {
  if (!role) return "";
  return ROLE_HOME[role].slice(1);
}

export const CATEGORIES = [
  "Local Line Production Services",
  "Hardware Material Purchase",
  "Tempo Hire",
  "Catering / Unit Lunch",
  "Camera & Lighting",
  "Art Department",
  "Costume & Makeup",
  "Transport & Fuel",
  "Location",
  "Sound",
  "VFX",
  "Post Production",
  "Miscellaneous",
];

export const DEPARTMENTS = [
  "Production",
  "Art Department",
  "Camera",
  "Costume & Makeup",
  "Direction",
  "Sound",
  "Transport",
  "Catering",
  "VFX",
  "Post Production",
  "General",
];

export const PAYMENT_MODES = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "cheque", label: "Cheque" },
  { value: "upi", label: "UPI" },
];

// GST / TDS percentage options. value is the rate as a string; "0" = None.
// Indian GST is split into CGST + SGST (intra-state) OR IGST (inter-state).
// Each CGST/SGST rate is half of the equivalent IGST slab.
export const CGST_SGST_RATES = [
  { value: "0",   label: "None (0%)" },
  { value: "2.5", label: "2.5%" },
  { value: "6",   label: "6%" },
  { value: "9",   label: "9%" },
  { value: "14",  label: "14%" },
];
export const IGST_RATES = [
  { value: "0",  label: "None (0%)" },
  { value: "5",  label: "5%" },
  { value: "12", label: "12%" },
  { value: "18", label: "18%" },
  { value: "28", label: "28%" },
];

export const TDS_RATES = [
  { value: "0", label: "None (0%)" },
  { value: "1", label: "1%" },
  { value: "2", label: "2%" },
  { value: "5", label: "5%" },
  { value: "10", label: "10%" },
];

// User-facing status filter options. Only the two states that matter in the
// current workflow are exposed — Approve/Submit/Release were removed when the
// review chain was dropped. Legacy rows (under_review / approved /
// payment_released) still render correctly in the table via their StatusBadge.
export const ENTRY_STATUSES = [
  { value: "pending", label: "Active" },
  { value: "flagged", label: "Flagged" },
];
