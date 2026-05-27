"""Seeds the canonical 8 sections + ~110 rows for a brand-new Daily Budget Sheet.

The shape mirrors spec §3 of the original feature brief. Every seeded row
ships with `is_locked=True` so cashiers can't accidentally delete the
standard format — they add custom rows alongside instead.

Row types used here:
  SUB_HEADER — bold inline header within a section (e.g. "MAKE-UP & HAIR DRESSER"
               inside BATTAS). No numeric inputs.
  DATA       — normal editable row.
  TOTAL      — section / grand total. Service recomputes on every save.
  SPACER     — empty separator (rendered as a thin blank row).
"""
from __future__ import annotations

from typing import Any


# ── Per-section row blueprints ──────────────────────────────────────────


def _data(desc: str) -> dict[str, Any]:
    return {"row_type": "DATA", "description": desc, "is_locked": True}


def _sub(desc: str) -> dict[str, Any]:
    return {"row_type": "SUB_HEADER", "description": desc, "is_locked": True}


def _spacer() -> dict[str, Any]:
    return {"row_type": "SPACER", "description": "", "is_locked": True}


def _total(desc: str = "TOTAL") -> dict[str, Any]:
    return {"row_type": "TOTAL", "description": desc, "is_locked": True}


def _battas_rows() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    # 1-15: camera/light/grip basics
    for desc in [
        "CAMERA ASSTS.",
        "DOP ASSISTANTS",
        "NAGARA",
        "FSI MONITOR ASSISTANT - PER DAY",
        "FOCUS PULLER PER DAY",
        "D I T - PER DAY",
        "ONLINE EDITOR - PER DAY",
        "LIGHTMEN - GRAFFER",
        "LIGHTMEN - HEAD",
        "LIGHTMEN",
        "UNIT VEHICLE - TRUCK DRIVER",
        "GENERATOR (OPERATOR AND DRIVER)",
        "GENERATOR (ELECT)",
        "SET LIGHTS (ELECT)",
        "ROSTRAM",
    ]:
        rows.append(_data(desc))

    rows.append(_sub("MAKE-UP & HAIR DRESSER"))
    rows.append(_data("COSTUMERS"))
    rows.append(_data("WALKIES AND SPEAKERS"))
    rows.append(_data("PORTABLE AC'S"))

    rows.append(_sub("PRODUCTION BOYS"))
    rows.append(_data("MAHILA WORKERS"))
    rows.append(_data("DRIVERS"))

    rows.append(_sub("ART DEPARTMENT"))
    for desc in [
        "SET ASSISTANTS",
        "SET HELPERS",
        "CARPENTER",
        "CARPENTER - HELPERS",
        "PAINTERS",
        "PAINTING ARTIST",
        "WELDERS",
    ]:
        rows.append(_data(desc))

    rows.append(_sub("SPECIAL EQUIPMENT BATTAS"))
    for desc in [
        "DOLLY",
        "DOLLY DRIVER",
        "GIMBLE",
        "JIMMY",
    ]:
        rows.append(_data(desc))

    rows.append(_sub("OTHERS"))
    rows.append(_data("SFX (GAS - COLOUR BLASTS - PAPER BLAST)"))
    rows.append(_data("DJ SETUP - JBL SPEAKER"))

    rows.append(_sub("ARTIST STAFF AND ASSISTANT'S BATTAS"))
    for desc in [
        "HERO STAFF",
        "HEROINE STAFF",
        "OTHER ARTIST STAFF",
    ]:
        rows.append(_data(desc))

    rows.append(_sub("DANCERS - FIGHTERS - MODELS - JUNIORS"))
    for desc in [
        "DANCERS",
        "DANCE MASTER ASSISTANT",
        "MODELS",
        "JUNIORS",
        "SPECIAL GETUPS - POTHURAJULLU - KALIMATHA GETUPS",
        "ORIGINAL BAND",
        "COMPANY ARTISTE - AVERAGE PAYMENT",
    ]:
        rows.append(_data(desc))

    rows.append(_sub("FOR COUNT"))
    for desc in [
        "DIRECTION DEPT",
        "DOP",
        "LP - MANAGERS - CASHIER",
        "HERO & FRIENDS",
        "DANCE MASTER",
        "LOCATION STAFF",
        "PRODUCER",
    ]:
        rows.append(_data(desc))

    rows.append(_total("TOTAL BATTAS"))
    return rows


def _location_rows() -> list[dict[str, Any]]:
    return [
        _data("LOCATION HIRE AND PERMISSIONS"),
        _total("TOTAL LOCATION HIRE"),
    ]


def _hires_rows() -> list[dict[str, Any]]:
    return [
        _data("EXTRA LIGHTS RENTAL"),
        _data("SET LIGHTS RENTAL"),
        _data("VEHICLES - CRYSTA"),
        _data("VEHICLES - INNOVA"),
        _data("VEHICLES - OTHER (TEMPO / QUALIS / DCM)"),
        _data("CARAVANS"),
        _data("JUNIOR BUSES"),
        _data("WALKIES - 35 AND HEAD SETS"),
        _data("DJ SETUP - JBL SPEAKER"),
        _data("NAGARA"),
        _data("SPEAKERS AND MICS"),
        _total("TOTAL HIRES"),
    ]


def _special_eq_rows() -> list[dict[str, Any]]:
    return [
        _data("DOLLY RENT"),
        _data("DOLLY TRUCK"),
        _data("DRONE"),
        _data("GIMBLE AND JIMMY"),
        _total("TOTAL SPECIAL EQUIPMENTS"),
    ]


def _expenses_rows() -> list[dict[str, Any]]:
    return [
        _data("MESS"),
        _data("DAILY PRODUCTION"),
        _data("VEHICLES DIESEL - DEPENDS ON LOCATION"),
        _data("GENERATOR DIESEL"),
        _data("SFX (GAS - COLOUR BLASTS - PAPER BLAST)"),
        _data("CASH EXPENSES - ARTIST CONVEY - TIPS - OTHERS"),
        _total("TOTAL EXPENSES"),
    ]


def _art_rows() -> list[dict[str, Any]]:
    return [
        _data("ART AND SET EXPENDITURE"),
        _data("ART PROPERTY HIRE"),
        _total("TOTAL ART EXPENSES"),
    ]


def _costume_rows() -> list[dict[str, Any]]:
    return [
        _data("COSTUMES HIRE"),
        _total("TOTAL COSTUME"),
    ]


def _hotel_rows() -> list[dict[str, Any]]:
    return [
        _data("PARK HYATT"),
        _data("FLIGHT TICKETS"),
        _data("TRAIN AND BUS TICKETS"),
        _total("TOTAL HOTELS & TICKETS"),
    ]


# ── Section blueprints (in display order) ───────────────────────────────


def all_section_blueprints() -> list[dict[str, Any]]:
    return [
        {"name": "BATTAS",                       "color_class": "gray",  "rows": _battas_rows()},
        {"name": "LOCATION HIRE AND PERMISSIONS","color_class": "gray",  "rows": _location_rows()},
        {"name": "HIRES",                        "color_class": "gray",  "rows": _hires_rows()},
        {"name": "SPECIAL EQUIPMENTS HIRE",      "color_class": "gray",  "rows": _special_eq_rows()},
        {"name": "EXPENSES",                     "color_class": "gray",  "rows": _expenses_rows()},
        {"name": "ART EXPENSES",                 "color_class": "gray",  "rows": _art_rows()},
        {"name": "COSTUME DEPARTMENT",           "color_class": "gray",  "rows": _costume_rows()},
        {"name": "HOTELS AND JOURNEY TICKETS",   "color_class": "gray",  "rows": _hotel_rows()},
    ]
