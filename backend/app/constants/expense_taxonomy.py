"""Canonical Head of Expense -> Sub Head of Expense taxonomy.

SINGLE SOURCE OF TRUTH for budget/expense classification. The frontend keeps a
mirror at `frontend/src/app/lib/expenseTaxonomy.ts`; the UI fetches the live copy
from `GET /api/v1/expense-taxonomy` (frontend file is the offline fallback).
KEEP BOTH IN SYNC if this list changes.
"""

HEADS: list[str] = [
    "PRE PRODUCTION",
    "ARTISTE DEPARTMENT",
    "TECHNICIAN DEPARTMENT",
    "SHOOTING EXPENSES",
    "POST PRODUCTION",
    "PUBLICITY / MARKETING EXPENSES",
    "INTEREST PAID",
]

SUBHEADS: dict[str, list[str]] = {
    "PRE PRODUCTION": [
        "WRITERS",
        "DIRECTION",
        "LOCATION RCCE",
        "GUEST HOUSE/HOTEL",
        "LOOK TEST",
        "OFFICE EXPENSES",
        "AUDITIONS",
    ],
    "ARTISTE DEPARTMENT": [
        "HERO",
        "HEROINE",
        "OTHER ARTISTE",
    ],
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
}


def is_valid_head(head: str) -> bool:
    return head in SUBHEADS


def is_valid_pair(head: str, sub_head: str) -> bool:
    return sub_head in SUBHEADS.get(head, [])


# ── Production-phase grouping ─────────────────────────────────────────────
# Each Head of Expense belongs to exactly one production phase. The Budget
# Breakdown page groups heads into these three buckets so the user can see
# their spend organised the way the production actually runs.
#
# Custom heads added via Project.custom_taxonomy carry their own phase tag
# (see custom_taxonomy.head_phases); this constant only covers the static
# taxonomy above.

# Publicity/Marketing and Interest Paid form their OWN groups on the Budget
# Breakdown (the group is named after the head itself), so each gets a
# dedicated phase rather than folding into the three production phases.
PHASES: list[str] = [
    "Pre Production", "Running Process", "Post Production",
    "Publicity / Marketing Expenses", "Interest Paid",
]

HEAD_TO_PHASE: dict[str, str] = {
    "PRE PRODUCTION":        "Pre Production",
    "ARTISTE DEPARTMENT":    "Pre Production",
    "TECHNICIAN DEPARTMENT": "Pre Production",
    "SHOOTING EXPENSES":     "Running Process",
    "POST PRODUCTION":       "Post Production",
    "PUBLICITY / MARKETING EXPENSES": "Publicity / Marketing Expenses",
    "INTEREST PAID":         "Interest Paid",
}

# Boot-time sanity: every static head must have a phase mapping, and no
# extras. If HEADS gains a member without a paired phase, the backend
# refuses to start — easier to catch than silent fallback to Pre Production.
assert set(HEAD_TO_PHASE.keys()) == set(HEADS), (
    "HEAD_TO_PHASE out of sync with HEADS — "
    "every static head must have a phase mapping"
)
assert all(p in PHASES for p in HEAD_TO_PHASE.values()), (
    "HEAD_TO_PHASE values must be in PHASES"
)
