"""Pydantic schemas for Daily Budget Sheets (Phase B)."""
from decimal import Decimal
from datetime import date, datetime, time
from pydantic import BaseModel, ConfigDict, Field

from app.models.daily_budget import DailyRowType


class DailyBudgetRowOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    section_id: str
    sheet_id: str
    row_order: int
    row_type: DailyRowType
    s_no: int | None = None
    description: str
    nos: Decimal | None = None
    call_sheets: Decimal | None = None
    call_sheet_amount: Decimal | None = None
    total_amount: Decimal | None = None
    is_manual_total: bool = False
    is_locked: bool = False
    notes: str | None = None

    # Phase 2 linkage to the schedule-level estimated row.
    estimated_row_id: str | None = None
    cs_linked_to_day: bool = False
    is_not_applicable: bool = False

    created_at: datetime
    updated_at: datetime


class DailyBudgetRowUpsert(BaseModel):
    """Bulk-save payload. New rows arrive via add-row endpoint, not here."""
    id: str
    description: str | None = None
    nos: Decimal | None = None
    call_sheets: Decimal | None = None
    call_sheet_amount: Decimal | None = None
    total_amount: Decimal | None = None
    is_manual_total: bool = False
    notes: str | None = None
    # Phase 2 — accountant can re-link a row to a different estimated row,
    # and either side can toggle CS-link / N/A on a per-day basis.
    estimated_row_id: str | None = None
    cs_linked_to_day: bool | None = None
    is_not_applicable: bool | None = None


class DailyBudgetSectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    sheet_id: str
    section_name: str
    section_order: int
    color_class: str | None = None
    is_locked: bool = False
    rows: list[DailyBudgetRowOut] = Field(default_factory=list)


class DailyBudgetSheetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    shoot_day_id: str
    project_id: str
    shoot_date: date
    shoot_start_time: time | None = None
    pack_up_time: time | None = None
    notes: str | None = None
    is_submitted: bool = False
    submitted_at: datetime | None = None
    submitted_by: str | None = None
    created_at: datetime
    updated_at: datetime

    sections: list[DailyBudgetSectionOut] = Field(default_factory=list)
    # Computed before serialisation by the router so the frontend can render
    # the day header strip without an extra fetch.
    grand_total: Decimal = Decimal("0")


class BulkSaveSheetRequest(BaseModel):
    rows: list[DailyBudgetRowUpsert] = Field(default_factory=list)
    # Optional header-strip edits that flow into daily_budget_sheets.*.
    shoot_start_time: time | None = None
    pack_up_time: time | None = None
    notes: str | None = None
    # Day-level location edit. Lives on shoot_days (not the sheet) but the
    # Daily Sheet UI surfaces it in the Day Details card and saves it on the
    # same round-trip so the user only sees one Save button.
    shoot_day_location: str | None = None
    # Day-level date edit (also on shoot_days) — set on the Daily Sheet's Day
    # Details card so the day created via "+ Add day" can be dated there.
    shoot_date: date | None = None


class DayContributionOut(BaseModel):
    """One entry in the per-estimated-row day-history popover."""
    shoot_day_id: str
    day_number: int
    shoot_date: date
    amount: Decimal
    is_submitted: bool = False
    is_locked: bool = False


class EstimatedRowHistoryOut(BaseModel):
    """Returned by the day-history popover endpoint on the Estimated Budget tab."""
    estimated_row_id: str
    contributions: list[DayContributionOut] = Field(default_factory=list)
    total_given: Decimal = Decimal("0")
