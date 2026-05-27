"""Pydantic schemas for Estimated Budget templates (Phase 3)."""
from decimal import Decimal
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field

from app.models.daily_budget import DailyRowType


class EstimatedTemplateRowOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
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
    is_hidden: bool = False
    is_locked: bool = False


class EstimatedTemplateListItem(BaseModel):
    """Lightweight item for the template picker dropdown."""
    model_config = ConfigDict(from_attributes=True)

    id: str
    template_name: str
    description: str | None = None
    is_system: bool = False
    owner_user_id: str | None = None
    row_count: int = 0
    created_at: datetime
    updated_at: datetime


class EstimatedTemplateOut(BaseModel):
    """Full template detail including rows — used by the preview / admin UI."""
    model_config = ConfigDict(from_attributes=True)

    id: str
    template_name: str
    description: str | None = None
    is_system: bool = False
    owner_user_id: str | None = None
    rows: list[EstimatedTemplateRowOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class EstimatedTemplateCreate(BaseModel):
    """Capture-from-schedule payload.

    The caller picks the source schedule (must belong to a project the
    user has access to). Rows are deep-copied minus `schedule_id` and
    `given_total`.
    """
    template_name: str
    description: str | None = None
    source_schedule_id: str


class EstimatedTemplateUpdate(BaseModel):
    template_name: str | None = None
    description: str | None = None


class ApplyEstimatedTemplateRequest(BaseModel):
    """Apply a template into an existing schedule.

    `overwrite=True` replaces every existing estimated row (soft-delete the
    old set, insert the template rows). `overwrite=False` only inserts when
    the schedule has no live estimated rows yet (used by the New Schedule
    dialog).
    """
    template_id: str
    overwrite: bool = False
