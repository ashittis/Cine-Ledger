"""Seeds the default Movie Budget workbook for a project on first access.

Returns blueprints — plain Python dicts the service translates into rows.
This file is the source of truth for what a freshly-created project's
Movie Budget looks like.

Conventions:
  - `group_key` is a short stable string used to wire `group_id` between
    a GROUP_HEADER and its DATA / TOTAL rows. The service resolves them
    to actual row UUIDs at persist time.
  - Every group ends in a TOTAL row with description "Total (NNN)".
  - Colors map to the frontend COLOR_MAP (salmon | yellow | green | blue).
"""
from typing import Any


# ── Standard column configs ──────────────────────────────────────────────

# Detail tabs (ATL Main, Pre-Prod, Shooting Main, Post Production).
DETAIL_COLUMNS: list[dict[str, Any]] = [
    {"key": "acct_number",    "label": "ACCT#",            "type": "text",     "width": 80,
     "editable": False, "visible": True, "computed": False},
    {"key": "description",    "label": "Description",      "type": "text",     "width": 300,
     "editable": True,  "visible": True, "computed": False},
    {"key": "unit",           "label": "Unit",             "type": "select",   "width": 100,
     "editable": True,  "visible": True, "computed": False,
     "select_options": ["LS", "Package", "Monthly", "Daily", "Weekly", "Flat",
                        "Days", "Hours", "Sq.Ft", "Nos", "Per Head", "Per KM"]},
    {"key": "no_of_units",    "label": "No of Units",      "type": "number",   "width": 90,
     "editable": True,  "visible": True, "computed": False},
    {"key": "qty_per_units",  "label": "Qty Per Units",    "type": "number",   "width": 90,
     "editable": True,  "visible": True, "computed": False},
    {"key": "rate",           "label": "Rate",             "type": "currency", "width": 110,
     "editable": True,  "visible": True, "computed": False},
    {"key": "amount",         "label": "Amount",           "type": "currency", "width": 120,
     "editable": False, "visible": True, "computed": True,
     "formula": "no_of_units * qty_per_units * rate"},
    {"key": "group_wise_total","label": "Group wise Total","type": "currency", "width": 130,
     "editable": False, "visible": True, "computed": True, "formula": "sum_group"},
    {"key": "remarks",        "label": "Remarks",          "type": "text",     "width": 220,
     "editable": True,  "visible": True, "computed": False},
]

# Day-rate sub-tables (ATL Day-Rate, Shooting Junior Artistes Day-Rate).
DAYRATE_COLUMNS: list[dict[str, Any]] = [
    {"key": "acct_number",   "label": "S.No",            "type": "text",     "width": 60,
     "editable": False, "visible": True, "computed": False},
    {"key": "description",   "label": "Artist Name",     "type": "text",     "width": 200,
     "editable": True,  "visible": True, "computed": False},
    {"key": "unit",          "label": "Character Name",  "type": "text",     "width": 200,
     "editable": True,  "visible": True, "computed": False},
    {"key": "rate",          "label": "Amount Per Day",  "type": "currency", "width": 130,
     "editable": True,  "visible": True, "computed": False},
    {"key": "no_of_units",   "label": "Days / Flat",     "type": "number",   "width": 100,
     "editable": True,  "visible": True, "computed": False},
    {"key": "amount",        "label": "Total",           "type": "currency", "width": 130,
     "editable": False, "visible": True, "computed": True,
     "formula": "rate * no_of_units"},
    {"key": "remarks",       "label": "Remarks",         "type": "text",     "width": 200,
     "editable": True,  "visible": True, "computed": False},
]

# Summary tab — cash-flow columns by month.
SUMMARY_COLUMNS: list[dict[str, Any]] = [
    {"key": "acct_number", "label": "SL.NO",     "type": "text",    "width": 80,
     "editable": False, "visible": True, "computed": False},
    {"key": "description", "label": "Description","type": "text",   "width": 320,
     "editable": True,  "visible": True, "computed": False},
    {"key": "amount",      "label": "Total",      "type": "currency","width": 140,
     "editable": False, "visible": True, "computed": True,
     "formula": "sum_monthly"},
    *[
        {"key": f"monthly_{k}", "label": lbl, "type": "currency", "width": 110,
         "editable": True, "visible": True, "computed": False}
        for k, lbl in [
            ("pre_oct", "Pre-Oct'25"),
            ("oct_25", "Oct'25"), ("nov_25", "Nov'25"), ("dec_25", "Dec'25"),
            ("jan_26", "Jan'26"), ("feb_26", "Feb'26"), ("mar_26", "Mar'26"),
            ("apr_26", "Apr'26"), ("may_26", "May'26"), ("jun_26", "Jun'26"),
            ("jul_26", "Jul'26"), ("aug_26", "Aug'26"), ("sep_26", "Sep'26"),
            ("post_delivery", "Post / Delivery"),
        ]
    ],
    {"key": "remarks",     "label": "Remarks",    "type": "text",   "width": 200,
     "editable": True,  "visible": True, "computed": False},
]


# ── Helpers ──────────────────────────────────────────────────────────────

def _data(acct: str, desc: str, unit: str | None = None, group_key: str | None = None) -> dict:
    return {
        "row_type": "DATA",
        "acct_number": acct, "description": desc,
        "unit": unit, "group_key": group_key,
        "is_locked": False,
    }


def _group(key: str, acct: str, desc: str, color: str = "yellow") -> dict:
    return {
        "row_type": "GROUP_HEADER",
        "acct_number": acct, "description": desc,
        "is_locked": True, "color_class": color, "self_group_key": key,
    }


def _total(acct: str, desc: str, group_key: str) -> dict:
    return {
        "row_type": "TOTAL",
        "acct_number": acct, "description": desc,
        "is_locked": True, "color_class": "green", "group_key": group_key,
    }


def _spacer() -> dict:
    return {"row_type": "SPACER", "is_locked": True}


def _header(desc: str, color: str = "blue") -> dict:
    return {"row_type": "HEADER", "description": desc,
            "is_locked": True, "color_class": color}


def _group_block(group_key: str, acct: str, group_desc: str,
                 items: list[tuple[str, str, str | None]],
                 color: str = "yellow", total_label_acct: str | None = None) -> list[dict]:
    """One GROUP_HEADER + N DATA rows + one TOTAL row."""
    rows = [_group(group_key, acct, group_desc, color=color)]
    for a, d, u in items:
        rows.append(_data(a, d, u, group_key=group_key))
    rows.append(_total(total_label_acct or "", f"Total ({acct})", group_key=group_key))
    rows.append(_spacer())
    return rows


# ── Section blueprints ───────────────────────────────────────────────────

def build_summary() -> dict[str, Any]:
    rows: list[dict] = []
    rows.append(_header("ABOVE THE LINE (ATL)", color="salmon"))
    rows.append(_data("100", "MAIN TALENT"))
    rows.append(_spacer())

    rows.append(_header("PRE PRODUCTION & TECHNICIANS (A)", color="yellow"))
    for acct, desc in [
        ("200", "SCRIPT & DEVELOPMENT"),
        ("300", "ADMIN & OFFICE"),
        ("400", "INSURANCE & LEGAL"),
        ("500", "DIRECTOR'S UNIT"),
        ("600", "PRODUCER'S UNIT"),
        ("700", "TECHNICIANS & OTHER CREW"),
        ("800", "PURCHASE & GENERAL PRODUCTION"),
    ]:
        rows.append(_data(acct, desc))
    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "TOTAL (A) — Pre-Production & Technicians",
                 "is_locked": True, "color_class": "green"})
    rows.append(_spacer())

    rows.append(_header("SHOOTING (B)", color="yellow"))
    for acct, desc in [
        ("900", "LOCATION & STUDIO FACILITIES"),
        ("1000", "OUTDOOR LOCATION"),
        ("1100", "SHOOTING SET OPERATIONS"),
        ("1200", "OTHER STAFF"),
        ("1300", "CAMERA OPERATIONS"),
        ("1400", "LIGHTING & ELECTRIC OPERATIONS"),
        ("1500", "GRIP OPERATIONS"),
        ("1600", "PRODUCTION SOUND"),
        ("1700", "WARDROBE DEPARTMENT"),
        ("1800", "MAKEUP & HAIR DEPARTMENT"),
        ("1900", "JUNIOR ARTISTES / DANCERS"),
        ("2000", "LODGING / BOARDING"),
        ("2100", "TRAVEL"),
        ("2200", "TRANSPORTATION / CAR DEPT"),
        ("2300", "FOOD & BEVERAGES"),
        ("2400", "OTHER DAILY EXPENSES"),
        ("2500", "ART-SET CONSTRUCTION & PROPS"),
        ("2600", "ACTION / STUNTS / SPECIAL EFFECTS"),
        ("2700", "SONGS"),
    ]:
        rows.append(_data(acct, desc))
    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "TOTAL (B) — Shooting",
                 "is_locked": True, "color_class": "green"})
    rows.append(_spacer())

    rows.append(_header("POST PRODUCTION (C)", color="yellow"))
    for acct, desc in [
        ("5100", "VIDEO EDITING"),
        ("5200", "POST PROD SOUND"),
        ("5300", "POST PROD FILM & LAB"),
        ("5400", "MUSIC & BACKGROUND SCORE"),
    ]:
        rows.append(_data(acct, desc))
    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "TOTAL (C) — Post Production",
                 "is_locked": True, "color_class": "green"})
    rows.append(_spacer())

    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "TOTAL BTL (A + B + C)",
                 "is_locked": True, "color_class": "green"})
    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "TOTAL ATL + BTL",
                 "is_locked": True, "color_class": "green"})
    rows.append(_data("", "PRODUCER FEE"))
    rows.append(_data("", "CONTINGENCY"))
    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "GRAND TOTAL",
                 "is_locked": True, "color_class": "yellow"})
    rows.append(_data("", "GST @ 18%"))
    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "TOTAL WITH GST",
                 "is_locked": True, "color_class": "yellow"})

    return {
        "section_type": "SUMMARY",
        "tab_key": "summary",
        "display_name": "Summary",
        "tab_order": 0,
        "section_order": 0,
        "column_config": SUMMARY_COLUMNS,
        "rows": rows,
    }


def build_atl_main() -> dict[str, Any]:
    rows: list[dict] = []
    rows += _group_block(
        "g100", "100", "Key Talent",
        [
            ("101", "Director", "Package"),
            ("102", "Male Lead Artist", "Package"),
            ("103", "Lead Female Artist", "Package"),
            ("104", "Secondary Casts / Character Artists", "LS"),
        ],
        color="salmon",
    )
    return {
        "section_type": "ATL_MAIN",
        "tab_key": "atl",
        "display_name": "ATL — Artists",
        "tab_order": 1,
        "section_order": 0,
        "column_config": DETAIL_COLUMNS,
        "rows": rows,
    }


def build_atl_dayrate() -> dict[str, Any]:
    rows = [_header("Artist Day-Rate Breakdown", color="blue")]
    for i in range(1, 16):
        rows.append(_data(str(i), "", None))
    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "TOTAL — Artist Day-Rates",
                 "is_locked": True, "color_class": "green"})
    return {
        "section_type": "ATL_DAYRATE",
        "tab_key": "atl",
        "display_name": "Artist Day-Rate Breakdown",
        "tab_order": 1,
        "section_order": 1,
        "column_config": DAYRATE_COLUMNS,
        "rows": rows,
    }


def build_pre_prod() -> dict[str, Any]:
    rows: list[dict] = []
    rows += _group_block("g200", "200", "Script & Development", [
        ("201", "Story Work / Research / Travel", "LS"),
        ("202", "Remake / Songs / Music or Other Rights Purchase", "Package"),
        ("203", "Writer — Dialogues & Screenplay", "Package"),
        ("204", "Additional Dialogue Writer", "Package"),
        ("205", "Title & Script Registration", "LS"),
        ("206", "Script Doctor / Script Supervisor", "Package"),
        ("207", "Casting Agency", "Package"),
        ("208", "Casting Director", "Package"),
        ("209", "Dialogue / Dialect Coach", "LS"),
        ("210", "Translator", "LS"),
        ("211", "Screen Tests — Studio / Location / Manpower", "LS"),
        ("212", "Makeup Tests / Look Test", "LS"),
        ("213", "Wardrobe Tests / Costume Trial", "LS"),
        ("214", "Camera Tests", "LS"),
        ("215", "Location Scouting & Recce / Tech Recce", "LS"),
        ("216", "Audition / Workshop / Rehearsals", "LS"),
        ("217", "Story Board Artist", "LS"),
        ("218", "Miscellaneous", "LS"),
    ])
    rows += _group_block("g300", "300", "Admin & Office", [
        ("301", "Office Rentals", "Monthly"),
        ("302", "Office Brokerage", "LS"),
        ("303", "Office Essentials", "LS"),
        ("304", "Go-Down Rental", "Monthly"),
        ("305", "Go-Down Brokerage", "LS"),
        ("306", "Office Boy / Kitchen", "Monthly"),
        ("307", "Office Runner", "Monthly"),
        ("308", "Printing & Stationery", "Monthly"),
        ("309", "Local Conveyance / Petrol Allowance", "Monthly"),
        ("310", "Office Food & Beverages", "Monthly"),
        ("311", "Director's Office", "Flat"),
        ("312", "Electricity / Maintenance", "Monthly"),
        ("313", "Telephones / Internet", "Monthly"),
        ("314", "Office Maintenance", "LS"),
        ("315", "Miscellaneous", "Monthly"),
    ])
    rows += _group_block("g400", "400", "Insurance & Legal", [
        ("401", "Negative / Production Insurance", "Package"),
        ("402", "Equipment Insurance", "Package"),
        ("403", "Cast Insurance", "Package"),
        ("404", "Errors & Omissions (E&O) Insurance", "Package"),
        ("405", "Legal Fees", "LS"),
        ("406", "Completion Bond", "Package"),
        ("407", "Miscellaneous", "LS"),
    ])
    rows += _group_block("g500", "500", "Director's Unit", [
        ("501", "Director Fee", "Package"),
        ("502", "Associate Director 1", "Package"),
        ("503", "Associate Director 2", "Package"),
        ("504", "Associate Director 3", "Package"),
        ("505", "Asst Director 1", "Package"),
        ("506", "Asst Director 2", "Package"),
        ("507", "Asst Director 3", "Package"),
        ("508", "Continuity", "Package"),
        ("509", "Script Supervisor", "Package"),
        ("510", "Miscellaneous", "LS"),
    ])
    rows += _group_block("g600", "600", "Producer's Unit", [
        ("601", "Executive Producer", "Package"),
        ("602", "Line Producer", "Package"),
        ("603", "Production Manager", "Package"),
        ("604", "Production Coordinator", "Package"),
        ("605", "Asst Production Manager 1", "Package"),
        ("606", "Asst Production Manager 2", "Package"),
        ("607", "Production Secretary", "Package"),
        ("608", "Office Assistant", "Package"),
        ("609", "Miscellaneous", "LS"),
    ])
    rows += _group_block("g700", "700", "Technicians & Other Crew", [
        ("701", "Director of Photography (DOP)", "Package"),
        ("702", "Camera Operator", "Package"),
        ("703", "Focus Puller", "Package"),
        ("704", "Clapper / Loader", "Package"),
        ("705", "Stills Photographer", "Package"),
        ("706", "Art Director", "Package"),
        ("707", "Asst Art Director 1", "Package"),
        ("708", "Asst Art Director 2", "Package"),
        ("709", "Set Decorator", "Package"),
        ("710", "Prop Master", "Package"),
        ("711", "Costume Designer", "Package"),
        ("712", "Wardrobe Supervisor 1", "Package"),
        ("713", "Wardrobe Supervisor 2", "Package"),
        ("714", "Wardrobe Asst x4", "Package"),
        ("715", "Makeup Artist", "Package"),
        ("716", "Makeup Asst x2", "Package"),
        ("717", "Hair Stylist x2", "Package"),
        ("718", "Sound Recordist", "Package"),
        ("719", "Boom Operator", "Package"),
        ("720", "Sound Asst", "Package"),
        ("721", "Gaffer", "Package"),
        ("722", "Best Boy", "Package"),
        ("723", "Electricians x4", "Package"),
        ("724", "Grip", "Package"),
        ("725", "Key Grip", "Package"),
        ("726", "Generator Operator", "Package"),
        ("727", "Stunt Coordinator", "Package"),
        ("728", "Action Director", "Package"),
        ("729", "VFX Supervisor", "Package"),
        ("730", "Choreographer", "Package"),
        ("731", "Music Director", "Package"),
        ("732", "Playback Singer", "Package"),
        ("733", "Background Score Composer", "Package"),
        ("734", "Editor", "Package"),
        ("735", "Asst Editor x2", "Package"),
        ("736", "Colourist", "Package"),
        ("737", "DI Supervisor", "Package"),
        ("738", "Miscellaneous", "LS"),
    ])
    rows += _group_block("g800", "800", "Purchase & General Production", [
        ("801", "Production Consumables", "LS"),
        ("802", "Office / Set Stationery", "LS"),
        ("803", "Petty Cash Float", "LS"),
        ("804", "Bank Charges", "LS"),
        ("805", "Miscellaneous", "LS"),
    ])
    return {
        "section_type": "PRE_PROD",
        "tab_key": "pre_prod",
        "display_name": "Pre-Prod & Technicians",
        "tab_order": 2,
        "section_order": 0,
        "column_config": DETAIL_COLUMNS,
        "rows": rows,
    }


def build_shooting_main() -> dict[str, Any]:
    rows: list[dict] = []
    rows += _group_block("g900", "900", "Location & Studio Facilities", [
        ("901", "Studio Floor Hire", "Daily"),
        ("902", "Location Fee — Principal", "LS"),
        ("903", "Location Fee — Other", "LS"),
        ("904", "Permits & Permissions", "LS"),
        ("905", "Security Deposit", "LS"),
    ])
    rows += _group_block("g1000", "1000", "Outdoor Location", [
        ("1001", "Site Rental", "Daily"),
        ("1002", "Lighting Permits", "LS"),
        ("1003", "Miscellaneous", "LS"),
    ])
    rows += _group_block("g1100", "1100", "Shooting Set Operations", [
        ("1101", "Generator Hire", "Daily"),
        ("1102", "Walkie-Talkies", "Daily"),
        ("1103", "Equipment Rental — General", "Daily"),
        ("1104", "Drone Hire", "Daily"),
        ("1105", "Crane Hire", "Daily"),
        ("1106", "Dolly / Track Hire", "Daily"),
        ("1107", "Miscellaneous", "LS"),
    ])
    rows += _group_block("g1200", "1200", "Other Staff", [
        ("1201", "Crowd Controllers", "Daily"),
        ("1202", "Security", "Daily"),
        ("1203", "Cleaners / Helpers", "Daily"),
    ])
    rows += _group_block("g1300", "1300", "Camera Operations", [
        ("1301", "Camera Body Rental", "Daily"),
        ("1302", "Lens Set Rental", "Daily"),
        ("1303", "Filters", "Daily"),
        ("1304", "Camera Cars", "Daily"),
        ("1305", "Memory / Storage Media", "LS"),
    ])
    rows += _group_block("g1400", "1400", "Lighting & Electric Operations", [
        ("1401", "HMI Lights", "Daily"),
        ("1402", "LED Panels", "Daily"),
        ("1403", "Grip Truck", "Daily"),
        ("1404", "Cables / Consumables", "LS"),
    ])
    rows += _group_block("g1500", "1500", "Grip Operations", [
        ("1501", "Grip Equipment", "Daily"),
        ("1502", "Stands / Apple Boxes / Reflectors", "LS"),
    ])
    rows += _group_block("g1600", "1600", "Production Sound", [
        ("1601", "Sound Recordist Kit", "Daily"),
        ("1602", "Wireless Mics / Lavaliers", "Daily"),
    ])
    rows += _group_block("g1700", "1700", "Wardrobe Department", [
        ("1701", "Wardrobe Hero", "Package"),
        ("1702", "Wardrobe Heroine", "Package"),
        ("1703", "Wardrobe Other Cast", "Package"),
        ("1704", "Costume Cleaning / Maintenance", "LS"),
    ])
    rows += _group_block("g1800", "1800", "Makeup & Hair Department", [
        ("1801", "Makeup Materials", "LS"),
        ("1802", "Hair Materials", "LS"),
        ("1803", "Prosthetics", "LS"),
    ])
    rows += _group_block("g1900", "1900", "Junior Artistes / Dancers", [
        ("1901", "Junior Artistes (Daily)", "Per Head"),
        ("1902", "Group Dancers (Daily)", "Per Head"),
        ("1903", "Action Fighters (Daily)", "Per Head"),
    ])
    rows += _group_block("g2000", "2000", "Lodging / Boarding", [
        ("2001", "Hotel — Crew", "Daily"),
        ("2002", "Hotel — Cast", "Daily"),
        ("2003", "Guest House", "Daily"),
    ])
    rows += _group_block("g2100", "2100", "Travel", [
        ("2101", "Flights — Domestic", "LS"),
        ("2102", "Flights — International", "LS"),
        ("2103", "Local Transport", "LS"),
    ])
    rows += _group_block("g2200", "2200", "Transportation / Car Department", [
        ("2201", "Production Vehicles", "Daily"),
        ("2202", "Fuel / Diesel", "Daily"),
        ("2203", "Driver Allowances", "Daily"),
    ])
    rows += _group_block("g2300", "2300", "Food & Beverages", [
        ("2301", "Catering — Crew", "Per Head"),
        ("2302", "Catering — Cast", "Per Head"),
        ("2303", "Snacks / Tea / Coffee", "LS"),
    ])
    rows += _group_block("g2400", "2400", "Other Daily Expenses", [
        ("2401", "Petty Cash", "LS"),
        ("2402", "Miscellaneous", "LS"),
    ])
    rows += _group_block("g2500", "2500", "Art / Set Construction & Props", [
        ("2501", "Set Construction", "LS"),
        ("2502", "Set Dressing", "LS"),
        ("2503", "Props Purchase", "LS"),
        ("2504", "Props Hire", "LS"),
    ])
    rows += _group_block("g2600", "2600", "Action / Stunts / Special Effects", [
        ("2601", "Stunt Cast", "Package"),
        ("2602", "Stunt Equipment / Rigging", "LS"),
        ("2603", "SFX Materials", "LS"),
        ("2604", "Insurance Top-up", "LS"),
    ])
    rows += _group_block("g2700", "2700", "Songs", [
        ("2701", "Song 1 — Shoot Cost", "LS"),
        ("2702", "Song 2 — Shoot Cost", "LS"),
        ("2703", "Song 3 — Shoot Cost", "LS"),
    ])
    return {
        "section_type": "SHOOTING_MAIN",
        "tab_key": "shooting",
        "display_name": "Shooting",
        "tab_order": 3,
        "section_order": 0,
        "column_config": DETAIL_COLUMNS,
        "rows": rows,
    }


def build_shooting_jr_dayrate() -> dict[str, Any]:
    rows = [_header("Junior Artistes / Dancers Day-Rate Breakdown", color="blue")]
    for i in range(1, 21):
        rows.append(_data(str(i), "", None))
    rows.append({"row_type": "TOTAL", "acct_number": "",
                 "description": "TOTAL — Junior Day-Rates",
                 "is_locked": True, "color_class": "green"})
    return {
        "section_type": "SHOOTING_JR_DAYRATE",
        "tab_key": "shooting",
        "display_name": "Junior Artistes Day-Rate",
        "tab_order": 3,
        "section_order": 1,
        "column_config": DAYRATE_COLUMNS,
        "rows": rows,
    }


def build_post_production() -> dict[str, Any]:
    rows: list[dict] = []
    rows += _group_block("g5100", "5100", "Video Editing", [
        ("5101", "Edit Suite Hire", "Monthly"),
        ("5102", "Editor Fee", "Package"),
        ("5103", "Asst Editor x2", "Package"),
        ("5104", "Storage / Backups", "LS"),
    ])
    rows += _group_block("g5200", "5200", "Post Production Sound", [
        ("5201", "Mix Studio Hire", "Daily"),
        ("5202", "Dolby / Atmos Licensing", "Package"),
        ("5203", "ADR Sessions", "Package"),
        ("5204", "Foley", "Package"),
    ])
    rows += _group_block("g5300", "5300", "Post Production Film & Lab", [
        ("5301", "DI Suite Hire", "Daily"),
        ("5302", "Conform / Online", "Package"),
        ("5303", "Deliverables / DCP / Masters", "Package"),
        ("5304", "Archival", "LS"),
    ])
    rows += _group_block("g5400", "5400", "Music & Background Score", [
        ("5401", "Music Composer Fee", "Package"),
        ("5402", "Orchestra / Live Recording", "Package"),
        ("5403", "Recording Studio", "Daily"),
        ("5404", "Mastering", "Package"),
        ("5405", "Music Rights", "LS"),
    ])
    return {
        "section_type": "POST_PRODUCTION",
        "tab_key": "post",
        "display_name": "Post Production",
        "tab_order": 4,
        "section_order": 0,
        "column_config": DETAIL_COLUMNS,
        "rows": rows,
    }


def all_blueprints() -> list[dict[str, Any]]:
    """The 7 sections (across 5 visual tabs) seeded for a new project."""
    return [
        build_summary(),
        build_atl_main(),
        build_atl_dayrate(),
        build_pre_prod(),
        build_shooting_main(),
        build_shooting_jr_dayrate(),
        build_post_production(),
    ]
