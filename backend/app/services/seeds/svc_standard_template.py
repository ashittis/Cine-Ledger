"""SVC Standard budget template — mirrors the Sri Venkateshwara Creations
Excel workbook structure (14 sheets condensed into tabs).

This seeds the *shape* of a typical Telugu/regional feature-film budget:
Artiste talent → Pre-Production → Shooting (per-location) → Art / Action / Songs
(per-location) → Post-Production. Rates are intentionally zero so the
producer fills in their movie's actual numbers.

The structure is the SOURCE OF TRUTH for both:
  - the tab layout in MovieBudgetPage
  - the heads/sub-heads written into Project.custom_taxonomy on seed
"""

from typing import TypedDict


class Particular(TypedDict, total=False):
    name: str
    unit: str          # Day, Package, LS, Trip, Flat, Month, Monthly
    no_of_units: float
    qty_per_units: float
    rate: float


class SubHead(TypedDict):
    name: str
    particulars: list[Particular]


class Head(TypedDict):
    name: str
    phase: str         # "Pre Production" | "Running Process" | "Post Production"
    sub_heads: list[SubHead]


class Tab(TypedDict, total=False):
    name: str
    by_location: bool
    heads: list[Head]


# ── Re-usable particular lists ───────────────────────────────────────────────
# These show up identically across multiple location tabs (every shooting
# location budgets the same line items, just with different numbers). We
# define them once and reference from each tab to keep the seed tidy.

LOCATION_STUDIO_FACILITIES: list[Particular] = [
    {"name": "Studio / Location Hire — Setting + Lighting", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Studio / Location Hire — Shooting", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Studio Staff / Caretaker Wages", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Location Permissions (RTO / MC / BMC / Police)", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Damages & Miscellaneous", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Studio Electricity Bill", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

OUTDOOR_LOCATION: list[Particular] = [
    {"name": "Location Site Rentals — Setting (avg)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Location Site Rentals — Shooting (avg)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Location Base Setup (avg)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Location Manager", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Local Line Producer — Pre-Production", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Police Permissions & Security", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Miscellaneous", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

CAMERA_OPERATIONS: list[Particular] = [
    {"name": "Camera (A)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Camera (B)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Camera (C)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Phantom Camera Hire", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Special Lenses", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Camera Attendants (A/B/C)", "unit": "Day", "no_of_units": 3, "qty_per_units": 1, "rate": 0},
    {"name": "DIT (Data Manager)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Focus Puller 1", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "DOP Associate — Operative DOP", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Still Photographer", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Drone + Operator + Transport", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Steady Cam", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

LIGHTING_ELECTRIC: list[Particular] = [
    {"name": "Gaffer (incl. travel & recce)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Electrician (incl. travel & extra shift)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Lightboys", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Generator + Operator + Fuel — 125 KVA", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Generator + Operator + Fuel — 84 KVA", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Lights & Equipment Rentals", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Portable Generator", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Extra Lights / Light Damage / Fuse", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

GRIP_OPERATIONS: list[Particular] = [
    {"name": "Float Cam", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Dolly + Manpower", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Industrial Crane / Hydra", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Jimmy Jib Rental + Attendant", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Gimbal + Gimmy Base", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "3-in-1 Setup", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Car & Other Rigs", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Low Loader / Tracking Car", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

PRODUCTION_SOUND: list[Particular] = [
    {"name": "Sound Recordist — On Set", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Boom Man / Attendant", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Sound Equipment Rental", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Walkie Talkie Rental", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "PA System Rental", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Battery / Tapes / SD Cards", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

WARDROBE: list[Particular] = [
    {"name": "Dressman", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Dressman Assist", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Tailor / Assist (incl. prep)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hero Costumer", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Heroine Costumer", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Cleaning / Washing", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

MAKEUP_HAIR: list[Particular] = [
    {"name": "Hero Makeup", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hero Hair Stylist", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Makeup & Hair — Female Lead", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Makeup & Hair — Other Artist", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Company Makeup", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Company Hair", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Makeup Supplies", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Wigs & Hair Pieces", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

LODGING: list[Particular] = [
    {"name": "Hotels (A+)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hotels (A) + Dinner + Laundry", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hotels (B) + Dinner + Laundry", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hotels (C) + Dinner + Laundry", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hotel for Labour / Stunts", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hotel Food (during stay)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

TRAVEL: list[Particular] = [
    {"name": "Air (Business) — Return", "unit": "Trip", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Air (Economy)", "unit": "Trip", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Train — 2nd & 3rd AC", "unit": "Trip", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Road Travel", "unit": "Trip", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Food & Other Misc During Travel", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

TRANSPORTATION: list[Particular] = [
    {"name": "Transportation Co-ordinator", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Director's Car — Crysta", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hero — Fortuner / Staff", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Lead Girl — Crysta", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Unit Cars — Innova", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Unit Tempo Traveller", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Star Vanity", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Director & HOD Double Vanity", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Production Truck Daily Rental", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Art / Camera Material Truck", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Light Truck Daily Rental", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Camera Vehicle", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Fuel for Transports", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

FOOD_BEVERAGES: list[Particular] = [
    {"name": "Breakfast at Location", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Lunch at Location", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Evening Snacks at Location", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Dinner at Location", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Artist Food", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Daily Pantry Expenses", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Mineral Water", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Anaconda AC", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Food Layout Tent / Coolers / Fans", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

OTHER_DAILY: list[Particular] = [
    {"name": "Medical / Safety Expenses", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Conveyance for Crew Members", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Miscellaneous", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

OTHER_STAFF: list[Particular] = [
    {"name": "Production Boys — Pre-Production", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Production Boys — Shooting", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Director's Boy", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hero Attendant", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Hero Security + Conveyance", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Heroine Staff", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Guards", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Bouncers / Sync Security", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

SHOOTING_SET_OPS: list[Particular] = [
    {"name": "Carpenters / Painter / Welder / Set Assist", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Labour during setting", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Shooting Labours — Set Helper", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Conveyance (Film Workers Federation)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

JUNIORS_DANCERS: list[Particular] = [
    {"name": "Stand-ins — Jr Artistes Male", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Stand-ins — Jr Artistes Female", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Crowd — Average", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Models", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Co-ordinator", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

# ── Shooting heads shared across location tabs ───────────────────────────────
# Every shooting location tab uses these same heads — what differs per tab is
# the location field on each BudgetLine (set during seed) and the day-count
# the producer fills in.

SHOOTING_HEADS: list[Head] = [
    {"name": "Location & Studio Facilities", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": LOCATION_STUDIO_FACILITIES}]},
    {"name": "Outdoor Location", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": OUTDOOR_LOCATION}]},
    {"name": "Shooting Set Operations", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": SHOOTING_SET_OPS}]},
    {"name": "Other Staff", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": OTHER_STAFF}]},
    {"name": "Camera Operations", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": CAMERA_OPERATIONS}]},
    {"name": "Lighting & Electric Operations", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": LIGHTING_ELECTRIC}]},
    {"name": "Grip Operations", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": GRIP_OPERATIONS}]},
    {"name": "Production Sound", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": PRODUCTION_SOUND}]},
    {"name": "Wardrobe Department", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": WARDROBE}]},
    {"name": "Makeup & Hair Department", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": MAKEUP_HAIR}]},
    {"name": "Junior Artistes / Dancers", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": JUNIORS_DANCERS}]},
    {"name": "Lodging / Boarding", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": LODGING}]},
    {"name": "Travel", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": TRAVEL}]},
    {"name": "Transportation / Car Department", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": TRANSPORTATION}]},
    {"name": "Food & Beverages", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": FOOD_BEVERAGES}]},
    {"name": "Other Daily Expenses", "phase": "Running Process", "sub_heads": [{"name": "General", "particulars": OTHER_DAILY}]},
]

ART_PARTICULARS: list[Particular] = [
    {"name": "Set Design", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Set Properties Purchase / Hire", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Paints and Other Materials", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Set Dressing / Alteration / Props", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Setting Labour", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Lump Sum", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Setting Transport", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

ART_HEADS: list[Head] = [
    {"name": "Set Constructions & Props", "phase": "Running Process",
     "sub_heads": [{"name": "General", "particulars": ART_PARTICULARS}]},
]

ACTION_PARTICULARS: list[Particular] = [
    {"name": "SFX Master Fee", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "SFX Attendant Wages", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Union Conveyance (SFX)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Rain Machine / Underwater Equipment", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Guns / Bullets / Fire / Fog", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Other SFX / Industrial Crane", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Stunt Assistants (Stunt Director)", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Stunt Artist Helpers", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Fighters", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Stunt Doubles", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Other Stunt Expenses", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Action Vehicles", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Repair & Maintenance Picture Vehicles", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

ACTION_HEADS: list[Head] = [
    {"name": "Action & Special Effects", "phase": "Running Process",
     "sub_heads": [{"name": "General", "particulars": ACTION_PARTICULARS}]},
]

SONGS_PARTICULARS: list[Particular] = [
    {"name": "Choreographer Assistants", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Dancers Rehearsals", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Dancers Shooting", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
    {"name": "Co-ordinator", "unit": "Day", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
]

SONGS_HEADS: list[Head] = [
    {"name": "Songs", "phase": "Running Process",
     "sub_heads": [{"name": "General", "particulars": SONGS_PARTICULARS}]},
]

# ── Non-shooting tabs ────────────────────────────────────────────────────────

ATL_HEADS: list[Head] = [
    {"name": "Main Talent", "phase": "Pre Production", "sub_heads": [
        {"name": "Director & Lead Cast", "particulars": [
            {"name": "Director", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Male Lead Artist", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Lead Female Artist", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Secondary Casts / Character Artists", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
]

PREPROD_HEADS: list[Head] = [
    {"name": "Script & Development", "phase": "Pre Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Story work / Research / Travel", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Remake / Songs / Music / Rights Purchase", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Writer — Dialogues & Screenplay", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Additional Dialogue Writer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Title & Script Registration", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Casting Agency", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Casting Director", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Screen Tests / Makeup Tests / Look Tests", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Location Scouting & Recce", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Storyboard Artist", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Miscellaneous", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Admin & Office", "phase": "Pre Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Office Rentals", "unit": "Monthly", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Office Brokerage", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Office Essentials", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Office Boy / Kitchen", "unit": "Monthly", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Printing & Stationery", "unit": "Monthly", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Local Conveyance / Petrol Allowance", "unit": "Monthly", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Director's Office", "unit": "Flat", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Electricity / Maintenance", "unit": "Monthly", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Telephones / Internet", "unit": "Monthly", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Office Maintenance", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Insurance, Legal & Censor", "phase": "Pre Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Production Insurance (Package)", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Errors & Omissions", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Legal Consultant", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Censor", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Stamp Duties", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Director's Unit", "phase": "Pre Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Co-Director", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Associate Director", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "First Assistant Director", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "2nd Assistant Director", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Continuity Supervisor", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "3rd Assistant Director", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Direction Intern (Clap)", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Producer's Unit", "phase": "Pre Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Producer Fee", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Co-Producer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Executive Producer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Line Producer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Production Manager", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Production Accountant", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Production Cashier", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Production Audit", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Film's CA Firm", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Technicians & Other Crew", "phase": "Pre Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "DOP (Cameraman) incl. Assists", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Production Designer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Assistant Production Designer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Art Director", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Costume Designer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Wardrobe Supervisor", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Company Makeup / Hair Chief", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Action Director / Master", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Making of Film / Stills", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Publicity Designer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Dance Choreographer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Purchase & General Production", "phase": "Pre Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Production / Camera / Lights Consumables", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Costumes & Accessories Purchase / Rent", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Hard Disc Purchase", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Artist Welfare", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Staff & Labour Welfare", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Wrap Party & Other Party Expenses", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
]

COSTUMES_HEADS: list[Head] = [
    {"name": "Costumes — Garment Tracking", "phase": "Running Process", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Hero Costumes", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Heroine Costumes", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Other Artist Costumes", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
]

POSTPROD_HEADS: list[Head] = [
    {"name": "Video Editing", "phase": "Post Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Post Prod Video Editing Studio", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Editor Remuneration", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Editor Assistant", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Edit Machine", "unit": "Month", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Post Production Supervisor", "unit": "Monthly", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Editing Supplies / Hard Disc / LTO / Data Storage", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "DI / Titles / Trailer / Deliverables", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "VFX / CG / Animation", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "DI (Digital Intermediate)", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Food / Beverages / OTs", "unit": "Monthly", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Censor", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Stock Shots", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Promo Cut (Trailer / Teaser)", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Post Prod Sound", "phase": "Post Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Foley Stage & Technicians", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Sound Effects", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "ADR Sound (Studio + Technicians)", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Dubbing", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Sound Design Studio + Designer", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Final Mixing / Re-recording", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Miscellaneous", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Post Prod Film & Lab", "phase": "Post Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Negative Stock", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Subtitling", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "DCP (Digital Cinema Package)", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Sound Negative & Developing", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
    {"name": "Music & Background Score", "phase": "Post Production", "sub_heads": [
        {"name": "General", "particulars": [
            {"name": "Songs / BGM / Trailer / Teaser Package", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Lyricist", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Singer (if additional)", "unit": "Package", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Purchases (DATs / DVDs / Hard Discs)", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Background Score", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
            {"name": "Miscellaneous", "unit": "LS", "no_of_units": 1, "qty_per_units": 1, "rate": 0},
        ]},
    ]},
]


SVC_STANDARD_TEMPLATE: dict = {
    "name": "SVC Standard",
    "description": (
        "Sri Venkateshwara Creations standard feature-film budget — "
        "Artiste talent, pre-production, multi-location shooting, art / action / "
        "songs / costumes, post-production. Every line is editable; "
        "delete what your movie doesn't need."
    ),
    "version": "1.0",
    "is_default": True,
    "structure": {
        "tabs": [
            {"name": "Artiste", "by_location": False, "heads": ATL_HEADS},
            {"name": "Pre-Production", "by_location": False, "heads": PREPROD_HEADS},
            {"name": "Shooting", "by_location": True, "heads": SHOOTING_HEADS},
            {"name": "Art", "by_location": True, "heads": ART_HEADS},
            {"name": "Action", "by_location": True, "heads": ACTION_HEADS},
            {"name": "Songs", "by_location": True, "heads": SONGS_HEADS},
            {"name": "Costumes", "by_location": False, "heads": COSTUMES_HEADS},
            {"name": "Post Production", "by_location": False, "heads": POSTPROD_HEADS},
        ],
        "default_locations": [
            {"name": "Hyderabad", "shoot_days": 0, "light_days": 0, "travel_days": 0, "break_days": 0},
        ],
    },
}
