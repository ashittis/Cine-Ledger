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

export const ENTRY_STATUSES = [
  { value: "pending", label: "Pending" },
  { value: "under_review", label: "Under Review" },
  { value: "approved", label: "Approved" },
  { value: "flagged", label: "Flagged" },
  { value: "payment_released", label: "Payment Released" },
];
