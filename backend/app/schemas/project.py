from pydantic import BaseModel, EmailStr
from datetime import datetime
from decimal import Decimal


class ProjectCreate(BaseModel):
    name: str
    code: str
    regulation_number: int = 1
    # Optional at creation — admins set the project up first and fill the total
    # budget later via Edit Project. Defaults to 0.
    budget_total: Decimal = Decimal(0)
    production_house_name: str = ""
    accountant_email: str = ""


class ProjectUpdate(BaseModel):
    name: str | None = None
    code: str | None = None
    budget_total: Decimal | None = None
    production_house_name: str | None = None
    accountant_email: str | None = None
    is_active: bool | None = None


class ProjectOut(BaseModel):
    id: str
    name: str
    code: str
    regulation_number: int
    budget_total: Decimal
    production_house_name: str
    accountant_email: str
    is_active: bool
    created_at: datetime
    total_spent: Decimal = Decimal(0)
    entry_count: int = 0
    # Plane B (cash position) — distinct from total_spent / budget_remaining.
    # NEVER fold these into burn % or any budget aggregation: they live in a
    # separate plane. See app.services.entry_math + app.services.cash_math.
    #
    # v2 (2026-06-03): gross / returned / net_advance kept distinct so a return
    # doesn't silently shrink "released". cash_in_hand uses CASH-mode entries
    # only — a bank transfer counts in total_spent (budget) but NOT in cash_spent.
    gross_released: Decimal = Decimal(0)   # Σ release rows
    total_returned: Decimal = Decimal(0)   # Σ return rows
    net_advance:    Decimal = Decimal(0)   # gross_released − total_returned
    cash_spent:     Decimal = Decimal(0)   # CASH-mode entries only
    cash_in_hand:   Decimal = Decimal(0)   # net_advance − cash_spent
    extra_columns: list[dict] = []
    custom_taxonomy: dict = {}
    locations: list[dict] = []
    next_payment_req_no: int = 1

    model_config = {"from_attributes": True}


class LocationEntry(BaseModel):
    """One shoot location with its day counts. Drives the Shooting tab's
    sub-tabs and the Top Sheet matrix in the budget editor."""
    name: str
    shoot_days: int = 0
    light_days: int = 0
    travel_days: int = 0
    break_days: int = 0


class LocationsUpdate(BaseModel):
    locations: list[LocationEntry]


class ExtraColumnsUpdate(BaseModel):
    extra_columns: list[dict]


class CustomTaxonomyUpdate(BaseModel):
    heads: list[str] = []
    subheads: dict[str, list[str]] = {}
    # head name → production phase ("Pre Production" | "Running Process" | "Post Production").
    # Only meaningful for custom heads; static heads come from HEAD_TO_PHASE constant.
    head_phases: dict[str, str] = {}
    # head name → taxonomy group (e.g. "ARTISTE") for custom heads.
    head_groups: dict[str, str] = {}


class CustomTaxonomyOut(BaseModel):
    heads: list[str] = []
    subheads: dict[str, list[str]] = {}
    head_phases: dict[str, str] = {}
    head_groups: dict[str, str] = {}


class TaxonomyRenameRequest(BaseModel):
    """Rename a CUSTOM head or sub-head; the change cascades into entries,
    budget lines, the Total Movie Budget and the Movie Budget workbook."""
    kind: str                 # "head" | "subhead"
    head: str | None = None   # parent head — required when kind == "subhead"
    old: str
    new: str


class TaxonomyDeleteRequest(BaseModel):
    """Delete a CUSTOM head or sub-head. Refused (409) while any entry or
    budget line still references it."""
    kind: str                 # "head" | "subhead"
    head: str | None = None   # parent head — required when kind == "subhead"
    name: str
