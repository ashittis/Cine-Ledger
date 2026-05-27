export type Role = "admin" | "producer" | "executive_producer" | "cashier" | "accountant";

export const ROLE_HOME: Record<Role, string> = {
  admin: "/admin",
  producer: "/producer",
  executive_producer: "/ep",
  cashier: "/cashier",
  accountant: "/accountant",
};

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  producer: "Producer",
  executive_producer: "Executive Producer",
  cashier: "Cashier",
  accountant: "Accountant",
};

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
