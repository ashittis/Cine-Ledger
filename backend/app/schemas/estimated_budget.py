"""Pydantic schemas for per-schedule Estimated Budget rows."""
from decimal import Decimal
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field

from app.models.daily_budget import DailyRowType


class EstimatedRowOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    schedule_id: str
    section_name: str
    row_order: int
    row_type: DailyRowType
    s_no: str | None = None
    description: str | None = None
    nos: Decimal | None = None
    call_sheets: Decimal | None = None
    call_sheet_amount: Decimal | None = None
    estimated_total: Decimal = Decimal("0")
    is_manual_total: bool = False
    given_total: Decimal = Decimal("0")
    is_hidden: bool = False
    is_locked: bool = False

    # Service computes before serialise. estimated_total - given_total.
    remaining_total: Decimal = Decimal("0")

    created_at: datetime
    updated_at: datetime


class EstimatedRowUpsert(BaseModel):
    """Bulk-save payload. `given_total` is server-cached and never accepted."""
    id: str | None = None
    section_name: str
    row_order: int = 0
    row_type: DailyRowType = DailyRowType.DATA
    s_no: str | None = None
    description: str | None = None
    nos: Decimal | None = None
    call_sheets: Decimal | None = None
    call_sheet_amount: Decimal | None = None
    estimated_total: Decimal | None = None
    is_manual_total: bool = False
    is_hidden: bool = False
    is_locked: bool = False


class BulkSaveEstimatedRequest(BaseModel):
    rows: list[EstimatedRowUpsert] = Field(default_factory=list)


class EstimatedBudgetOut(BaseModel):
    """Response for the schedule's Estimated Budget tab."""
    schedule_id: str
    rows: list[EstimatedRowOut] = Field(default_factory=list)
    grand_estimated: Decimal = Decimal("0")
    grand_given: Decimal = Decimal("0")
    grand_remaining: Decimal = Decimal("0")
    # Daily rows in this schedule that have no `estimated_row_id` link and
    # therefore don't contribute to any estimated row's GIVEN total. Used
    # by the Estimated Budget tab to flag invisible spend.
    unlinked_daily_count: int = 0
