"""Canonical Group -> Head of Expense -> Sub Head of Expense taxonomy.

THREE-LEVEL hierarchy:
  Group  →  Head of Expense  →  Sub Head of Expense

SINGLE SOURCE OF TRUTH for budget/expense classification. The frontend keeps a
mirror at `frontend/src/app/lib/expenseTaxonomy.ts`; the UI fetches the live copy
from `GET /api/v1/expense-taxonomy` (frontend file is the offline fallback).
KEEP BOTH IN SYNC if this list changes.
"""

# ── 1. Groups ──────────────────────────────────────────────────────────────────
GROUPS: list[str] = [
    "ARTISTE",
    "PRE PRODUCTION & TECHNICIANS",
    "PRODUCTION/SHOOTING EXP",
    "POST PRODUCTION",
]

# ── 2. Group → Heads mapping ───────────────────────────────────────────────────
GROUP_TO_HEADS: dict[str, list[str]] = {
    "ARTISTE": [
        "Main Talent",
    ],
    "PRE PRODUCTION & TECHNICIANS": [
        "SCRIPT & DEVELOPMENT",
        "ADMN & OFFICE",
        "INSURANCE & LEGAL",
        "DIRECTOR'S UNIT",
        "PRODUCER'S UNIT",
        "TECHNICIANS & OTHERS CREW MEMBERS",
        "PURCHASE & OTHER GENERAL PRODUCTION EXPENSES",
    ],
    "PRODUCTION/SHOOTING EXP": [
        "Location & Studio Facilities",
        "Outdoor Location",
        "Shooting Set Operations",
        "Other Staff",
        "Camera Operations",
        "Lighting & Electric Operations",
        "Grip Operations",
        "Production Sound",
        "Wardrobe department",
        "Makeup & Hair Department",
        "Junior Artistes / Dancers",
        "Lodging / Boarding",
        "Travel",
        "Transportation / Car Department",
        "Food & Beverages",
        "Other Daily Expenses",
        "ART- Set Constructions & Prop",
        "Action & Special Effects",
        "Songs",
    ],
    "POST PRODUCTION": [
        "Video Editing",
        "Post Prod Sound",
        "Post Prod Film & lab",
        "Music & Backround Music",
    ],
}

# ── 3. Derived flat lists ──────────────────────────────────────────────────────
HEAD_TO_GROUP: dict[str, str] = {
    head: group
    for group, heads in GROUP_TO_HEADS.items()
    for head in heads
}

HEADS: list[str] = [head for heads in GROUP_TO_HEADS.values() for head in heads]

# ── 4. Sub-heads ───────────────────────────────────────────────────────────────
SUBHEADS: dict[str, list[str]] = {
    # ── ARTISTE ───────────────────────────────────────────────────────────────
    "Main Talent": [
        "Director",
        "Male Lead Artist",
        "Lead Female Artist",
        "Secondary Casts / Character Artists",
    ],

    # ── PRE PRODUCTION & TECHNICIANS ─────────────────────────────────────────
    "SCRIPT & DEVELOPMENT": [
        "Story work / Research - travel etc.",
        "Remake, Songs, Music or other Rights Purchase",
        "Writer - Dialoques & Screenplay",
        "Additional Dialoque Wrtier",
        "Title & Script Registration",
        "Script Doctor / Script Supervisor",
        "Casting Agency",
        "Casting Director",
        "Dialoques / Dialect Coach",
        "Translator",
        "Screen Tests - Studio, Location, Manpower, etc..",
        "Makeup Tests / Look test -Studio, Location, Manpower, etc.",
        "Wardrobe Tests / Costume Trial - Studio, Location, Manpower",
        "Camera Tests",
        "Location Scouting & Recee / tech reccee",
        "Audition / Workshop / Reharsals",
        "Story Board Artist",
        "Miscellaneous",
    ],
    "ADMN & OFFICE": [
        "Office Rentals",
        "Office Brokerage",
        "Office essentials",
        "GoDown",
        "Go-Down Brokerage",
        "Office Boy - Kitchen",
        "Office Runner",
        "Printing & Stationey",
        "Local Conveyance / Petrol Allownace",
        "Office Food / Beverages",
        "Director's Office",
        "Electricity/maintenance",
        "Telephones, internet",
        "Office Maintenance",
        "Miscellaneous",
    ],
    "INSURANCE & LEGAL": [
        "Production Insurance (Package)",
        "Error & Omissions",
        "Legal Consultant",
        "Censor",
        "Stamp Duties",
    ],
    "DIRECTOR'S UNIT": [
        "Co-Director",
        "Associate Director",
        "First Asst Director",
        "2nd Asst Director",
        "2nd Asst Director - Continuity Supervisor",
        "3rd Asst Director",
        "Art Assist",
        "Direction intern - (Clap)",
    ],
    "PRODUCER'S UNIT": [
        "Producer - SVC Fee",
        "Co-Producer",
        "Executive Producer",
        "Associate Producer",
        "Line Producer",
        "Production Executive",
        "Production Manager",
        "Production Manager - Senior",
        "Assistant Production Manager",
        "Production Assistant",
        "Production Manager (TBL)",
        "Production Assistant - Transportation / Artists",
        "Production Runner",
        "Production Accountant",
        "Production Cashier",
        "Production Audit",
        "Film's C.A firm",
        "Travel/Stay/food/Local trans for outstation crew during Pre-Post",
    ],
    "TECHNICIANS & OTHERS CREW MEMBERS": [
        "D O P ( Cameraman) Including assists",
        "Production Designer",
        "Assistants Production Designer",
        "Art Director",
        "Set Dresser",
        "Assistant Set Dresser",
        "Art Director Asst",
        "Lead Artist Costume Stylist",
        "Costume Designer",
        "Wardrob Supervisor",
        "All - Costume Assistant",
        "Costume chief",
        "Company Makeup / hair chief",
        "Prosthetic / Special Makeup",
        "Action Director / Master",
        "2nd Action Director / Master",
        "3rd Action Director / Master",
        "Making of Film / Stills - Including Editing / Packaging",
        "Publicity Designer",
        "Dance Choreographer",
        "Assistant Choreographer",
    ],
    "PURCHASE & OTHER GENERAL PRODUCTION EXPENSES": [
        "Production,Camera,Lights etc. Consumable",
        "Costumes and acceesories Purchase / Rent",
        "Hard Disc Purchase",
        "Artist Welfare",
        "Staff and Labour Welfare",
        "Wrap party & other Party Expenses",
        "Animal / care taker fees if required - Dog with Care taker",
        "Expenses for N O C from Animal Board",
    ],

    # ── PRODUCTION/SHOOTING EXP ───────────────────────────────────────────────
    "Location & Studio Facilities": [
        "Studio / Location Hire Charges - Setting + Lighting",
        "Studio / Location Hire Charges - Shooting",
        "Studio Staff / Care taker Wages - inclusive of setting days",
        "Location Permissions ( RTO, MC, Police , etc..)",
        "Damages & Other miscellaneous",
        "Studio Electricity Bill",
    ],
    "Outdoor Location": [
        "Location-Site Rentals - Setting - Average",
        "Location-Site Rentals - Shooting - Average",
        "Location Base Setup - Average",
        "Location Manager",
        "Local Line Producer-Pre-Production",
        "Police Permissions & Security",
        "Miscellaneous",
        "Production misc exp-location labour etc.",
    ],
    "Shooting Set Operations": [
        "Carpenters / Painter / weldor / Set assist",
        "Carpenter / Painters Assist",
        "Labour during setting",
        "Shooting Labours - Set helper",
        "Conveyance ( As per film workers federation)",
    ],
    "Other Staff": [
        "Production Boys - Pre-Production",
        "Production Boys - Shooting",
        "Cleaning ladies",
        "Director's Boy",
        "Hero Attendant",
        "Hero 2nd Attendant",
        "Hero Security + Convence",
        "Hero Driver",
        "Hero Trainer / Admin",
        "Heroin STAFF",
        "Heroin Manager",
        "Lead Female Artist Driver",
        "Artist Attendant",
        "Other Artistes attendants",
        "Guards",
        "Bouncers / Sync Security",
    ],
    "Camera Operations": [
        "Camera (A)",
        "Camera (B)",
        "Camera (C)",
        "Phantom Camera Hire",
        "Phantom Camera Attendants",
        "Special lens etc.",
        "Any other equipements",
        "Camera Attendants (A)",
        "Camera Attendants (B)",
        "Camera Attendants (C)",
        "Special lens Attendant",
        "Float Cam - Operator etc.",
        "D I T ( Data Manager)",
        "Online Editor",
        "Focus Puller 1",
        "Focus Puller 2",
        "D O P Asso - Operative DOP",
        "D O P Asst 1",
        "D O P Asst 2",
        "1st Assistant",
        "Still Photographer",
        "Drone + Operator + Transport",
        "Steady Cam",
        "Excess Baggage",
    ],
    "Lighting & Electric Operations": [
        "Gaffer - Inclusive of travel & Reccee",
        "Electrician - Inclusive of travel & extra shift",
        "Lightboys - Inclusive of travel & extra shift",
        "Company Lightman - Inclusive of travel & extra shift",
        "Generator operator + Rental + Fuel - 1 (125-KVA)",
        "Generator operator + Rental + Fuel - 2 (84-KVA)",
        "Generator operator + Rental + Fuel - 3 (125-KVA)",
        "Driver + Operator + Electrician",
        "Lights & Equipment Rentals",
        "Portable Generator",
        "Extra Lights / Light damage / Light fuse, etcc",
        "Rostrum Rental with attendant ( incusive of transport )",
    ],
    "Grip Operations": [
        "Float Cam",
        "Dolly + Men Power",
        "Industrial Crane / Hydra",
        "Jimmy Jib Rental + Attendant + Transport",
        "Gimbal + Gimmy Base",
        "3 in 1 setup",
        "3 in 1 setup attandants",
        "Car & other Riggs",
        "Quad Car",
        "Low loader with car (Tracking car)",
        "Tempos travel",
    ],
    "Production Sound": [
        "Sound Recordist - On set",
        "Boom Man / Attendant",
        "Sound Equipment rental",
        "Walkie Talkie manpower",
        "Walkie Talkie Rental",
        "P A System rental",
        "P A System manpower",
        "Nagra / DJ system",
        "Nagra / DJ + operator",
        "Purchases -battery, tapes, pendrive, SD cards etc",
        "Sound Equipments Transport",
    ],
    "Wardrobe department": [
        "Dressman",
        "Dressman Asst",
        "Tailor / Asst - Inclusive of prep",
        "Extra Dressman / for Juniors & Dacers",
        "Hero Costumer",
        "Heroin Costumer",
        "Other Artist Costumer",
        "Cleaning / Washing",
        "Special Drycleaning( Artist)",
    ],
    "Makeup & Hair Department": [
        "Hero Makeup",
        "Hero Hair Stylist",
        "Makeup & Hair - Female Lead",
        "Makeup & Hair - Other Artist",
        "Company Makeup",
        "Company Hair",
        "Extra hair & makeup - Juniors",
        "Prosthetic assistants",
        "Makeup Supplies Purchase",
        "Wigs & Hair pieces purchases / rentals",
        "Prosthetic Makeup",
        "Miscellaneous",
    ],
    "Junior Artistes / Dancers": [
        "Stand-ins - Jr. Artistes - Male",
        "Stand-ins - Jr. Artistes - Female",
        "Crowd - Average",
        "Models",
        "Foreigners",
        "Co-Ordinator",
    ],
    "Lodging / Boarding": [
        "Hotels - (A+)",
        "Hotels - (A)",
        "Hotels - (B)",
        "Hotels - (C)",
        "Hotel for labour / Stunts (D)",
        "Hotel food - ( During hotel stay )",
        "Laundry Hotel",
        "Place for Kitchen ( Out Door ) if needed",
    ],
    "Travel": [
        "Air (Business)",
        "Air (Economy)",
        "Train - 2nd & 3rd A/C",
        "Road Travel",
        "Food & other misc. expenses During travel",
    ],
    "Transportation / Car Department": [
        "Transportation Co-ordinator",
        "Unit Cars - Innova Pre shoot",
        "Director's Car - Crysta",
        "Hero - Staff",
        "Lead Girl - Crysta",
        "Other Crysta",
        "Unit Cars - Innova",
        "Unit standard vehical / Qualis",
        "Unit Tempo Traveller",
        "Star Vanity",
        "Director & HOD's - Double-VANITY",
        "Senior Cast - Double",
        "Vanity others",
        "Pre-Production labour tempo",
        "Production Truck Daily Rental - Inclusive of travel",
        "Art / Camera material Truck Rental",
        "Light Truck Daily Rental - Inclusive of travel",
        "Dolly Tempo Daily Rental - Inclusive of travel",
        "Gimbal + Gimmy Base",
        "3 in 1 setup Truck",
        "Costume truck",
        "Camera vehical",
        "Travel of Tempos and Vanities",
        "Fuel for Transports in Out door",
    ],
    "Food & Beverages": [
        "Breakfast at Location",
        "Lunch at Location",
        "Evening Snacks at Location",
        "Dinner at Location",
        "Artist food",
        "Daily Pantry Expenses",
        "Mineral Water",
        "Anaconda A C",
        "Food Layout Tent / Coolers / Fans etc.with attendant - inclusive of transport",
        "Man power, AC and food layout and others",
        "Food Transport",
    ],
    "Other Daily Expenses": [
        "Medical / Safety Expenses",
        "Conveyance for Crew members",
        "Miscelleneous Expense",
    ],
    "ART- Set Constructions & Prop": [
        "Set Design",
        "Set Properties Purchase / Hire",
        "Paints and other materials",
        "Set Dressing / Alteration / Props / Hire",
        "Setting Labour",
        "Lump Sum",
        "Setting Transport ( Incl of Setting Tempo Daily Rental )",
    ],
    "Action & Special Effects": [
        "SFX Master Fee",
        "SFX attedndant wages",
        "Union Conveyance ( SFX)",
        "Underwater Equipment, Camera & Attendants",
        "Guns / Bullets / Fire / Rain M/c / Fogg",
        "Other special effects expenses / Indutrial crane",
        "Stunt Assts ( Stunt Director )",
        "Stunt Artist - Helpers",
        "Fighters",
        "Stunt Duplicates",
        "Other Stunt expenses",
        "Union Conveyance ( Stunt)",
        "Total Action - Lump Sum",
        "Action Vehicles",
        "Action Vehicle Rentals / Purchase - Boats",
        "Repair & Maintenance Picture Vehicles - Attendants",
    ],
    "Songs": [
        "Choreographer Assts",
        "Dancers Reharsals - Song 1",
        "Dancers Shooting - Song 1",
        "Dancers Shooting - Song 2",
        "Dancers Shooting - Song 3",
        "Co-Ordinator",
    ],

    # ── POST PRODUCTION ───────────────────────────────────────────────────────
    "Video Editing": [
        "Post Prod Video Editing Studio",
        "Editor REMUNERATION",
        "Editor Assistant",
        "Edit machine",
        "Post-Production Supervisor",
        "Editing Supplies tapes, d.v.d.s, Hard Disc,LTO / Data Storage",
        "D.I / Titles & trailer,All Deliverables & Back ups / Data Storage",
        "Visual effects / CG/ Animation",
        "DI",
        "Food / Beverages / OT's",
        "Censor",
        "Stock Shots",
        "Promo Cut - ( Trailer / Teaser )",
    ],
    "Post Prod Sound": [
        "Foley Stage & Technicians",
        "Sound Effects",
        "ADR Sound ( Studio & Technicians )",
        "Dubbing",
        "Sound Design Studio Hire / Ot's / Designer + Assist",
        "Sound Designer + Assist",
        "Optical Sound Transfers",
        "Final Mixing / Re-recording",
        "Miscellaneous",
    ],
    "Post Prod Film & lab": [
        "Negative Stock - 1 - clean",
        "Subtitling",
        "D C P",
        "Sound - Negative & Developing",
        "Negative Sorting / Cutting",
    ],
    "Music & Backround Music": [
        "Songs / Music - (BGM+Trailer+Teaser) - Package",
        "Lyricist",
        "Singer - If additional decided",
        "Purchases - dats, D.v.d,Hard Disc",
        "Back Ground Score",
        "Miscellaneous",
    ],
}

# ── 5. Validation helpers ──────────────────────────────────────────────────────

def is_valid_group(group: str) -> bool:
    return group in GROUP_TO_HEADS


def is_valid_head(head: str) -> bool:
    return head in SUBHEADS


def is_valid_pair(head: str, sub_head: str) -> bool:
    return sub_head in SUBHEADS.get(head, [])


def head_to_group(head: str) -> str | None:
    return HEAD_TO_GROUP.get(head)


# ── 6. Production-phase grouping ───────────────────────────────────────────────
# Groups map to production phases for the Budget Breakdown page.

PHASES: list[str] = [
    "Pre Production",
    "Running Process",
    "Post Production",
]

GROUP_TO_PHASE: dict[str, str] = {
    "ARTISTE":                      "Pre Production",
    "PRE PRODUCTION & TECHNICIANS": "Pre Production",
    "PRODUCTION/SHOOTING EXP":      "Running Process",
    "POST PRODUCTION":              "Post Production",
}

HEAD_TO_PHASE: dict[str, str] = {
    head: GROUP_TO_PHASE[group]
    for group, heads in GROUP_TO_HEADS.items()
    for head in heads
}

DEFAULT_PHASE = "Pre Production"

# Boot-time sanity: every static head must have a phase mapping.
assert set(HEAD_TO_PHASE.keys()) == set(HEADS), (
    "HEAD_TO_PHASE out of sync with HEADS"
)
assert all(p in PHASES for p in HEAD_TO_PHASE.values()), (
    "HEAD_TO_PHASE values must be in PHASES"
)
