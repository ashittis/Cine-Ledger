"""Pydantic schemas for the Shoot Schedule sub-module."""
from decimal import Decimal
from datetime import datetime, date
from pydantic import BaseModel, ConfigDict, Field

from app.models.shoot_schedule import ShootType


class ShootScheduleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    project_id: str
    schedule_name: str
    location: str | None = None
    created_at: datetime
    updated_at: datetime

    # Populated by the listing endpoint for the multi-schedule landing cards.
    # Default 0 keeps single-schedule serialisation backwards compatible.
    days_count: int = 0
    estimated_grand_total: Decimal = Decimal("0")
    given_grand_total: Decimal = Decimal("0")


class ShootScheduleCreate(BaseModel):
    schedule_name: str
    location: str | None = None


class ShootScheduleUpdate(BaseModel):
    schedule_name: str | None = None
    location: str | None = None


class ShootDayOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    schedule_id: str
    project_id: str
    day_number: int
    shoot_date: date
    day_of_week: str | None = None
    location: str | None = None
    call_sheet_time: str | None = None
    no_of_call_sheets: Decimal
    shoot_type: ShootType
    allocated_budget: Decimal | None = None
    actual_total: Decimal = Decimal("0")
    remarks: str | None = None
    is_locked: bool = False
    locked_at: datetime | None = None
    locked_by: str | None = None

    # Computed (set by service before serialisation).
    total_cs_cumulative: Decimal | None = None
    remaining_budget: Decimal | None = None
    burn_pct: float | None = None

    created_at: datetime
    updated_at: datetime


class ShootDayUpsert(BaseModel):
    """Bulk-save payload. `actual_total` is server-derived and never accepted."""
    id: str | None = None
    shoot_date: date
    location: str | None = None
    call_sheet_time: str | None = None
    no_of_call_sheets: Decimal = Decimal("1")
    shoot_type: ShootType = ShootType.SHOOTING
    allocated_budget: Decimal | None = None
    remarks: str | None = None


class BulkSaveDaysRequest(BaseModel):
    days: list[ShootDayUpsert] = Field(default_factory=list)


class ShootScheduleDetailOut(BaseModel):
    """Single response shape used by the Schedule tab + Burn Bar."""
    schedule: ShootScheduleOut
    days: list[ShootDayOut]

    # Project-level rollups.
    project_allocated_total: Decimal = Decimal("0")
    project_actual_total: Decimal = Decimal("0")
    project_remaining: Decimal = Decimal("0")
    project_burn_pct: float = 0.0
    days_completed: int = 0
    days_total: int = 0
    call_sheets_used: Decimal = Decimal("0")
    call_sheets_total: Decimal = Decimal("0")


class AddMultipleDaysRequest(BaseModel):
    """Convenience endpoint for bulk-inserting a date range."""
    start_date: date
    end_date: date
    exclude_sundays: bool = False
    default_shoot_type: ShootType = ShootType.SHOOTING
    default_no_of_call_sheets: Decimal = Decimal("1")


class AllocateBudgetRequest(BaseModel):
    """Budget Allocation Wizard payload."""
    method: str                          # "equal" | "by_cs" | "by_type"
    total_amount: Decimal
    overwrite: bool = True
    # Only used by method="by_type": e.g. {"SHOOTING": 18000000, "SETWORK": 2000000}.
    per_type_amounts: dict[str, Decimal] = Field(default_factory=dict)
