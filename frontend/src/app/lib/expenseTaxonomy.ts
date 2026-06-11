// Canonical Head of Expense -> Sub Head of Expense taxonomy.
// MIRROR of backend `app/constants/expense_taxonomy.py`. The UI normally fetches
// the live copy from GET /api/v1/expense-taxonomy; this is the offline fallback.
// KEEP IN SYNC with the backend constant if the list changes.

export const HEADS: string[] = [
  "PRE PRODUCTION",
  "ARTISTE DEPARTMENT",
  "TECHNICIAN DEPARTMENT",
  "SHOOTING EXPENSES",
  "POST PRODUCTION",
  "PUBLICITY / MARKETING EXPENSES",
  "INTEREST PAID",
];

export const SUBHEADS: Record<string, string[]> = {
  "PRE PRODUCTION": [
    "WRITERS",
    "DIRECTION",
    "LOCATION RCCE",
    "GUEST HOUSE/HOTEL",
    "LOOK TEST",
    "OFFICE EXPENSES",
    "AUDITIONS",
  ],
  "ARTISTE DEPARTMENT": ["HERO", "HEROINE", "OTHER ARTISTE"],
  "TECHNICIAN DEPARTMENT": [
    "DIRECTION",
    "ART",
    "DOP",
    "COSTUME",
    "MAKEUP",
    "MUSIC",
    "STUNT MASTER'S",
    "DANCE MASTER'S",
    "WRITERS",
    "EDITOR",
    "LYRICIST'S",
    "STILLS & MAKING",
    "PRODUCTION DEPARTMENT",
  ],
  "SHOOTING EXPENSES": [
    "OTHERS BATTAS / CONVEYANCE",
    "CAMERA MATERIAL",
    "CAMERA BATTAS",
    "NAGARA BATTAS",
    "DIT BATTAS",
    "COMPANY ARTISTE PAYMENTS",
    "HERO COSTUME PURCHASE",
    "HEROINE COSTUME PURCHASE",
    "OTHER ARTISTE COSTUME PURCHASE",
    "HERO",
    "HEROINE",
    "OTHER ARTISTE",
    "HERO STAFF BATTAS",
    "HEROINE STAFF BATTAS",
    "OTHER ARTISTE STAFF",
    "DANCERS / ASST BATTAS",
    "FIGHTERS / ASST BATTAS",
    "DIESEL EXPENSES",
    "GUEST HOUSE / HOTELS",
    "COMPUTERS/HARD DISK / LAPTOPS / MOBILES",
    "DOLLY BATTAS",
    "DOLLY HIRE",
    "JIMMY BATTAS",
    "JIMMY HIRE",
    "GIMBAL BATTAS",
    "GIMBAL HIRE",
    "CRANE BATTAS",
    "CRANE HIRE",
    "ROSTRUM BATTAS",
    "ROSTRUM HIRE",
    "LIGHTMAN BATTAS",
    "GENERATOR STAFF BATTAS",
    "SPECIAL EQUIPMENTS HIRE/BATTAS",
    "JUNIORS BATTAS",
    "MODELS BATTAS",
    "LOCATION HIRE/RECCE EXPENSES",
    "MAKEUP / HAIR STYLIST DEPT BATTAS",
    "MAKEUP MATERIAL",
    "MESS BILL",
    "MOVIE INSURANCE",
    "OFFICE EXPENSES",
    "OFFICE PURCHASE",
    "ONLINE EDITOR PAYMENT",
    "PICTURE VEHICLES HIRE",
    "PICTURE VEHICLES DRIVER BATTAS",
    "PRODUCTION BOYS / LADIES BATTAS",
    "DAILY SHOOTING FOOD EXPENSES",
    "SET CARPENTERS / PENTORS BATTAS",
    "MOULDERS/WELDERS BATTAS",
    "SET/ART PROPERTY EXPENSES",
    "SET ASSTS BATTAS",
    "SET HELPERS BATTAS",
    "SPECIAL EFFECTS",
    "WALIKIES/SPEAKERS/ MICS",
    "TRAVELLING EXP - BUS/TRAIN/FLIGHT",
  ],
  "POST PRODUCTION": [
    "DI",
    "ANTI PIRACY",
    "PRO",
    "TRAILOR CUTS",
    "PROMO CUT",
    "FDC / CENSOR / SCRIPT",
    "EDITING EXPENSES",
    "SUBTITLE'S",
    "DUBBING STUDIO & ARTISTES",
    "DTS MIXING",
    "SYNC SOUND",
    "TITLES ANIMATION",
    "DATA STORAGE",
    "EFFECTS",
    "VFX",
    "OUTDOOR UNIT",
    "INTEREST",
    "PUBLICITY",
    "GST PAID",
  ],
  "PUBLICITY / MARKETING EXPENSES": [
    "TV CHANNELS",
    "NEWS PAPERS",
    "TV/NEWS PAPERS",
    "SOCIAL MEDIA",
    "TRAVELLING EXPENSE",
    "HOTEL BILLS",
    "LOCATION HIRE",
    "ANCHOR PAYMENT",
    "FOOD EXPENSES",
    "OTHER EXPENSES",
  ],
  "INTEREST PAID": [
    "FINANCIER",
    "BANKS",
    "FINANCIAL INSTITUTIONS",
  ],
};

export function getSubheads(head: string | undefined | null): string[] {
  return head ? SUBHEADS[head] ?? [] : [];
}

// ── Production-phase grouping (mirrors backend/app/constants/expense_taxonomy.py) ──
// Publicity/Marketing and Interest Paid form their OWN Budget-Breakdown groups,
// so each gets a dedicated phase named after the head itself.
export type Phase =
  | "Pre Production" | "Running Process" | "Post Production"
  | "Publicity / Marketing Expenses" | "Interest Paid";

export const PHASES: Phase[] = [
  "Pre Production", "Running Process", "Post Production",
  "Publicity / Marketing Expenses", "Interest Paid",
];

export const HEAD_TO_PHASE: Record<string, Phase> = {
  "PRE PRODUCTION":        "Pre Production",
  "ARTISTE DEPARTMENT":    "Pre Production",
  "TECHNICIAN DEPARTMENT": "Pre Production",
  "SHOOTING EXPENSES":     "Running Process",
  "POST PRODUCTION":       "Post Production",
  "PUBLICITY / MARKETING EXPENSES": "Publicity / Marketing Expenses",
  "INTEREST PAID":         "Interest Paid",
};

export const DEFAULT_PHASE: Phase = "Pre Production";

// Dev-only sanity: warn when HEADS gains a member without a paired phase.
if (process.env.NODE_ENV !== "production") {
  const missing = HEADS.filter((h) => !(h in HEAD_TO_PHASE));
  if (missing.length) {
    // eslint-disable-next-line no-console
    console.warn(
      `[expenseTaxonomy] HEAD_TO_PHASE is missing entries for: ${missing.join(", ")}`,
    );
  }
}

export interface BudgetLine {
  id: string;
  project_id: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  particular_name: string;
  budgeted_amount: number;
  vendor_name: string;
  description: string;
  pan_number: string;
  gst_number: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  paid_amount: number;
  /** Σ amount_to_be_paid (base only, excluding GST/TDS) across this line's
   * PAID-PR entries. Used to seed the New-PR "Advanced / Paid Till Date". */
  paid_base_amount?: number;
  /** Σ of Cash Ledger spends (non-PR CASH-mode entries) the Accountant
   * tagged to this budget line. Informational only — does NOT count toward
   * `paid_amount` or `balance`. Surfaced in the Budget Breakdown "Float
   * spends (info)" column. */
  float_spend_amount?: number;
  balance: number;
  entry_count: number;
  /** Vendor-registration extras. */
  pan_aadhar_link_status?: string;
  contact_number?: string;
  email?: string;
  hsn_code?: string;
  /** Inventory-registry extras (kind="inventory"). */
  kind?: string;
  aadhar_number?: string;
  cgst_rate?: number | string;
  sgst_rate?: number | string;
  igst_rate?: number | string;
  unit?: string | null;
  no_of_units?: number | string | null;
  rate?: number | string | null;
  documents?: { id: string; doc_type: string; file_name: string }[];
}
