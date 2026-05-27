"""Pydantic schemas for the Movie Budget workbook."""
from decimal import Decimal
from datetime import datetime
from typing import Any
from pydantic import BaseModel, ConfigDict, Field

from app.models.movie_budget import MovieBudgetSectionType, MovieBudgetRowType


class MovieBudgetRowOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    section_id: str
    row_order: int
    row_type: MovieBudgetRowType
    group_id: str | None = None

    acct_number: str | None = None
    description: str | None = None
    unit: str | None = None
    no_of_units: Decimal | None = None
    qty_per_units: Decimal | None = None
    rate: Decimal | None = None
    amount: Decimal | None = None
    group_wise_total: Decimal | None = None
    remarks: str | None = None
    is_locked: bool = False
    color_class: str | None = None
    # Phase 2 additions
    custom_fields: dict[str, Any] = Field(default_factory=dict)
    note: str | None = None

    created_at: datetime
    updated_at: datetime


class MovieBudgetRowUpsert(BaseModel):
    """Row payload for bulk-save. Missing `id` means insert."""
    id: str | None = None
    row_order: int
    row_type: MovieBudgetRowType
    group_id: str | None = None

    acct_number: str | None = None
    description: str | None = None
    unit: str | None = None
    no_of_units: Decimal | None = None
    qty_per_units: Decimal | None = None
    rate: Decimal | None = None
    # amount and group_wise_total are NOT accepted from clients; the service
    # recomputes them on every save (single source of truth = the formula).
    remarks: str | None = None
    is_locked: bool = False
    color_class: str | None = None
    # Phase 2 additions
    custom_fields: dict[str, Any] = Field(default_factory=dict)
    note: str | None = None


class BulkSaveRequest(BaseModel):
    rows: list[MovieBudgetRowUpsert] = Field(default_factory=list)


class MovieBudgetSectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    project_id: str
    tab_key: str
    section_type: MovieBudgetSectionType
    display_name: str
    tab_order: int
    section_order: int
    column_config: list[dict[str, Any]] = Field(default_factory=list)
    # Phase 2 additions
    is_hidden: bool = False
    summary_row_id: str | None = None

    rows: list[MovieBudgetRowOut] = Field(default_factory=list)


class MovieBudgetTabOut(BaseModel):
    """A single visual tab — groups multiple sections under one tab_key."""
    tab_key: str
    display_name: str          # taken from the first section in the tab
    tab_order: int
    sections: list[MovieBudgetSectionOut]


class MovieBudgetWorkbookOut(BaseModel):
    """The whole workbook for a project: tabs in display order."""
    project_id: str
    tabs: list[MovieBudgetTabOut]


# ── Phase 2: section / row CRUD payloads ─────────────────────────────────

class SectionCreate(BaseModel):
    display_name: str
    tab_key: str | None = None    # auto-generated from slugified name if omitted
    start_from: str = "blank"     # "blank" or "copy:<sectionId>"


class SectionUpdate(BaseModel):
    display_name: str | None = None
    is_hidden: bool | None = None
    column_config: list[dict[str, Any]] | None = None
    summary_row_id: str | None = None
    tab_key: str | None = None
    tab_order: int | None = None
    section_order: int | None = None


class SectionReorderItem(BaseModel):
    id: str
    tab_order: int
    section_order: int


class SectionsReorderRequest(BaseModel):
    ordered: list[SectionReorderItem]


class RowReorderItem(BaseModel):
    id: str
    row_order: int
    group_id: str | None = None


class RowsReorderRequest(BaseModel):
    section_id: str
    updates: list[RowReorderItem]
