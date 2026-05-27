from pydantic import BaseModel, EmailStr
from datetime import datetime
from decimal import Decimal


class ProjectCreate(BaseModel):
    name: str
    code: str
    regulation_number: int = 1
    budget_total: Decimal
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


class CustomTaxonomyOut(BaseModel):
    heads: list[str] = []
    subheads: dict[str, list[str]] = {}
    head_phases: dict[str, str] = {}
