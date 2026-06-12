"""Seeds the default Movie Budget workbook for a project on first access.

v2 — the workbook is generated from the expense taxonomy (single source of
truth): every tab maps to a taxonomy group (or a single head for the
location-block tabs), every block to a head of expense and every data row to
a sub-head. SPENT / REMAINING / Summary totals are computed per request from
PAID-PR entries — never stored here.

Returns blueprints — plain Python dicts the service translates into rows.

Conventions:
  - `group_key` is a short stable string used to wire `group_id` between
    a GROUP_HEADER and its DATA / TOTAL rows. The service resolves them
    to actual row UUIDs at persist time.
  - Colors map to the frontend COLOR_MAP (salmon | yellow | green | blue).
"""
from typing import Any

from app.constants.expense_taxonomy import GROUP_TO_HEADS, SUBHEADS

# Bump when the seeded structure changes — workbooks below this version are
# wiped and reseeded on next access (see ensure_workbook_seeded).
SEED_VERSION = 2

# Heads that get their own location-block tab instead of living inside the
# Shooting tab. Exact taxonomy spellings.
ART_HEAD = "ART- Set Constructions & Prop"
ACTION_HEAD = "Action & Special Effects"
SONGS_HEAD = "Songs"
LOCATION_TAB_HEADS = (ART_HEAD, ACTION_HEAD, SONGS_HEAD)


# ── Head → account-code map (derived from taxonomy order) ─────────────────

def _build_head_codes() -> dict[str, int]:
    codes: dict[str, int] = {}
    for head in GROUP_TO_HEADS["ARTISTE"]:
        codes[head] = 100  # single head: Main Talent
    for i, head in enumerate(GROUP_TO_HEADS["PRE PRODUCTION & TECHNICIANS"]):
        codes[head] = 200 + i * 100        # 200..800
    for i, head in enumerate(GROUP_TO_HEADS["PRODUCTION/SHOOTING EXP"]):
        codes[head] = 900 + i * 100        # 900..2700
    for i, head in enumerate(GROUP_TO_HEADS["POST PRODUCTION"]):
        codes[head] = 5100 + i * 100       # 5100..5400
    return codes


HEAD_CODES: dict[str, int] = _build_head_codes()

for _h in LOCATION_TAB_HEADS:
    assert _h in HEAD_CODES, f"taxonomy head missing for location tab: {_h}"


# ── Standard column configs ──────────────────────────────────────────────

_UNIT_OPTIONS = ["LS", "Package", "Monthly", "Daily", "Weekly", "Flat",
                 "Days", "Hours", "Sq.Ft", "Nos", "Per Head", "Per KM"]

# Taxonomy detail tabs (ATL main block, Pre-Prod, Shooting, Post Production).
DETAIL_COLUMNS: list[dict[str, Any]] = [
    {"key": "acct_number",   "label": "Code",          "type": "text",     "width": 80,
     "editable": False, "visible": True, "computed": False},
    {"key": "description",   "label": "Description",   "type": "text",     "width": 300,
     "editable": True,  "visible": True, "computed": False},
    {"key": "unit",          "label": "Unit",          "type": "select",   "width": 100,
     "editable": True,  "visible": True, "computed": False,
     "select_options": _UNIT_OPTIONS},
    {"key": "no_of_units",   "label": "No of Units",   "type": "number",   "width": 90,
     "editable": True,  "visible": True, "computed": False},
    {"key": "qty_per_units", "label": "Qty Per Units", "type": "number",   "width": 90,
     "editable": True,  "visible": True, "computed": False},
    {"key": "rate",          "label": "Rate",          "type": "currency", "width": 110,
     "editable": True,  "visible": True, "computed": False},
    {"key": "amount",        "label": "Amount",        "type": "currency", "width": 120,
     "editable": False, "visible": True, "computed": True,
     "formula": "no_of_units * qty_per_units * rate"},
    {"key": "spent",         "label": "Spent",         "type": "currency", "width": 120,
     "editable": False, "visible": True, "computed": True, "formula": "sub_spent"},
    {"key": "remaining",     "label": "Remaining",     "type": "currency", "width": 120,
     "editable": False, "visible": True, "computed": True, "formula": "amount_minus_spent"},
]

# Location blocks: budgeting per location only — SPENT lives in the
# consolidated section (PRs don't know location headings).
LOCATION_COLUMNS: list[dict[str, Any]] = [
    c for c in DETAIL_COLUMNS if c["key"] not in ("spent", "remaining")
]

# Summary tab — fully computed rollup per head.
SUMMARY_COLUMNS: list[dict[str, Any]] = [
    {"key": "acct_number", "label": "Code",        "type": "text",     "width": 80,
     "editable": False, "visible": True, "computed": False},
    {"key": "description", "label": "Description", "type": "text",     "width": 340,
     "editable": False, "visible": True, "computed": False},
    {"key": "total",       "label": "Total",       "type": "currency", "width": 150,
     "editable": False, "visible": True, "computed": True, "formula": "head_total"},
    {"key": "spent",       "label": "Spent",       "type": "currency", "width": 150,
     "editable": False, "visible": True, "computed": True, "formula": "head_spent"},
    {"key": "remaining",   "label": "Remaining",   "type": "currency", "width": 150,
     "editable": False, "visible": True, "computed": True, "formula": "head_remaining"},
]

# Plain layout for user-created CUSTOM sections (no taxonomy → no spent).
CUSTOM_COLUMNS: list[dict[str, Any]] = [
    c for c in DETAIL_COLUMNS if c["key"] not in ("spent", "remaining")
] + [
    {"key": "remarks", "label": "Remarks", "type": "text", "width": 220,
     "editable": True, "visible": True, "computed": False},
]


# ── Row helpers ──────────────────────────────────────────────────────────

def _data(acct: str, desc: str, head: str | None = None, sub: str | None = None,
          group_key: str | None = None, custom_fields: dict | None = None) -> dict:
    return {
        "row_type": "DATA",
        "acct_number": acct, "description": desc,
        "head_of_expense": head, "sub_head_of_expense": sub,
        "group_key": group_key,
        "is_locked": False,
        "custom_fields": custom_fields or {},
    }


def _group(key: str, acct: str, desc: str, head: str | None = None,
           color: str = "yellow") -> dict:
    return {
        "row_type": "GROUP_HEADER",
        "acct_number": acct, "description": desc,
        "head_of_expense": head,
        "is_locked": True, "color_class": color, "self_group_key": key,
    }


def _total(desc: str, group_key: str | None = None, head: str | None = None,
           color: str = "green", custom_fields: dict | None = None) -> dict:
    return {
        "row_type": "TOTAL",
        "acct_number": None, "description": desc,
        "head_of_expense": head,
        "is_locked": True, "color_class": color, "group_key": group_key,
        "custom_fields": custom_fields or {},
    }


def _spacer() -> dict:
    return {"row_type": "SPACER", "is_locked": True}


def _header(desc: str, color: str = "blue") -> dict:
    return {"row_type": "HEADER", "description": desc,
            "is_locked": True, "color_class": color}


def _head_block(head: str, color: str = "yellow") -> list[dict]:
    """One taxonomy head: GROUP_HEADER + one DATA row per sub-head + TOTAL."""
    code = HEAD_CODES[head]
    key = f"g{code}"
    rows = [_group(key, str(code), head.upper(), head=head, color=color)]
    for i, sub in enumerate(SUBHEADS.get(head, [])):
        rows.append(_data(str(code + i + 1), sub, head=head, sub=sub, group_key=key))
    rows.append(_total(f"Total ({code})", group_key=key, head=head))
    rows.append(_spacer())
    return rows


# ── Section blueprints ───────────────────────────────────────────────────

_GROUP_COLORS = {
    "ARTISTE": "salmon",
    "PRE PRODUCTION & TECHNICIANS": "yellow",
    "PRODUCTION/SHOOTING EXP": "yellow",
    "POST PRODUCTION": "yellow",
}


def build_summary() -> dict[str, Any]:
    rows: list[dict] = []
    for group, heads in GROUP_TO_HEADS.items():
        rows.append(_header(group, color=_GROUP_COLORS.get(group, "yellow")))
        for head in heads:
            rows.append(_data(str(HEAD_CODES[head]), head.upper(), head=head))
        rows.append(_total(f"TOTAL — {group}",
                           custom_fields={"summary_scope": "group"}))
        rows.append(_spacer())
    rows.append(_total("GRAND TOTAL", color="yellow",
                       custom_fields={"summary_scope": "grand"}))
    return {
        "section_type": "SUMMARY",
        "tab_key": "summary",
        "display_name": "Summary",
        "tab_label": "Summary",
        "tab_order": 0,
        "section_order": 0,
        "column_config": SUMMARY_COLUMNS,
        "rows": rows,
    }


def build_atl() -> list[dict[str, Any]]:
    main = {
        "section_type": "DETAIL",
        "tab_key": "atl",
        "display_name": "Artiste",
        "tab_label": "Artiste",
        "tab_order": 1,
        "section_order": 0,
        "column_config": DETAIL_COLUMNS,
        "rows": _head_block("Main Talent", color="salmon"),
    }
    breakdown = {
        "section_type": "ARTIST_BREAKDOWN",
        "tab_key": "atl",
        "display_name": "Artist Breakdown",
        "tab_label": "Artiste",
        "tab_order": 1,
        "section_order": 1,
        "column_config": [],
        "rows": [],
    }
    return [main, breakdown]


def _detail_tab(tab_key: str, label: str, heads: list[str], tab_order: int) -> dict[str, Any]:
    rows: list[dict] = []
    for head in heads:
        rows += _head_block(head)
    return {
        "section_type": "DETAIL",
        "tab_key": tab_key,
        "display_name": label,
        "tab_label": label,
        "tab_order": tab_order,
        "section_order": 0,
        "column_config": DETAIL_COLUMNS,
        "rows": rows,
    }


def _location_tab(tab_key: str, label: str, head: str, tab_order: int) -> dict[str, Any]:
    """A head budgeted per location: one seeded LOCATION_BLOCK; the user adds
    more ("Add location"). The consolidated rollup is rendered client-side."""
    return {
        "section_type": "LOCATION_BLOCK",
        "tab_key": tab_key,
        "display_name": "Location 1",
        "tab_label": label,
        "taxonomy_head": head,
        "tab_order": tab_order,
        "section_order": 0,
        "column_config": LOCATION_COLUMNS,
        "rows": _head_block(head),
    }


def all_blueprints() -> list[dict[str, Any]]:
    """The 9 sections (across 8 visual tabs) seeded for a new project."""
    shooting_heads = [
        h for h in GROUP_TO_HEADS["PRODUCTION/SHOOTING EXP"]
        if h not in LOCATION_TAB_HEADS
    ]
    return [
        build_summary(),
        *build_atl(),
        _detail_tab("pre_prod", "Pre-Prod & Technicians",
                    GROUP_TO_HEADS["PRE PRODUCTION & TECHNICIANS"], 2),
        _detail_tab("shooting", "Shooting", shooting_heads, 3),
        _location_tab("art", "Art", ART_HEAD, 4),
        _location_tab("action", "Action", ACTION_HEAD, 5),
        _location_tab("songs", "Songs", SONGS_HEAD, 6),
        _detail_tab("post", "Post Production",
                    GROUP_TO_HEADS["POST PRODUCTION"], 7),
    ]
