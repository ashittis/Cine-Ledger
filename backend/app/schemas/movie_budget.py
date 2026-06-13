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
    head_of_expense: str | None = None
    sub_head_of_expense: str | None = None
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
    head_of_expense: str | None = None
    sub_head_of_expense: str | None = None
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
    tab_label: str | None = None
    taxonomy_head: str | None = None
    location: str | None = None
    tab_order: int
    section_order: int
    column_config: list[dict[str, Any]] = Field(default_factory=list)
    # Phase 2 additions
    is_hidden: bool = False

    rows: list[MovieBudgetRowOut] = Field(default_factory=list)


class MovieBudgetTabOut(BaseModel):
    """A single visual tab — groups multiple sections under one tab_key."""
    tab_key: str
    display_name: str          # first section's tab_label (fallback: display_name)
    tab_order: int
    sections: list[MovieBudgetSectionOut]


class ArtistBreakdownItem(BaseModel):
    """One registered artist (budget line under head Main Talent)."""
    budget_line_id: str
    artist_name: str
    sub_head_of_expense: str | None = None
    budgeted_amount: Decimal = Decimal(0)
    spent: Decimal = Decimal(0)
    remaining: Decimal = Decimal(0)


class ArtistSubHeadGroup(BaseModel):
    """One Main Talent sub-head (e.g. Lead Female Artist) with its combined
    budget and the registered artists beneath it."""
    sub_head: str
    budgeted_amount: Decimal = Decimal(0)   # Σ vendor budgets under this sub
    spent: Decimal = Decimal(0)             # Σ base released under this sub
    remaining: Decimal = Decimal(0)
    artists: list[ArtistBreakdownItem] = Field(default_factory=list)


class ArtistBreakdownOut(BaseModel):
    """Grouped artist breakdown: sub-head groups + a consolidated total."""
    groups: list[ArtistSubHeadGroup] = Field(default_factory=list)
    total_budgeted: Decimal = Decimal(0)
    total_spent: Decimal = Decimal(0)
    total_remaining: Decimal = Decimal(0)


class MovieBudgetWorkbookOut(BaseModel):
    """The whole workbook for a project: tabs in display order, plus the live
    actuals maps the frontend uses to render SPENT / REMAINING / Summary
    TOTAL cells (never stored on rows)."""
    project_id: str
    tabs: list[MovieBudgetTabOut]
    # Σ DATA-row amount per head across DETAIL + LOCATION_BLOCK sections.
    estimate_by_head: dict[str, Decimal] = Field(default_factory=dict)
    # Σ released base per head / per (head, sub).
    spent_by_head: dict[str, Decimal] = Field(default_factory=dict)
    spent_by_head_sub: dict[str, dict[str, Decimal]] = Field(default_factory=dict)
    # Location-scoped: per head → sub → location → released base. Un-located
    # spend lives under the "" key.
    spent_by_head_sub_loc: dict[str, dict[str, dict[str, Decimal]]] = Field(default_factory=dict)
    # head → location names that have a Movie Budget sheet (location blocks +
    # location tabs). Drives the New-PR location picker.
    head_locations: dict[str, list[str]] = Field(default_factory=dict)
    # Registered artists under head Main Talent, grouped by sub-head.
    artist_breakdown: ArtistBreakdownOut = Field(default_factory=ArtistBreakdownOut)


# ── Phase 2: section / row CRUD payloads ─────────────────────────────────

class SectionCreate(BaseModel):
    display_name: str
    tab_key: str | None = None    # auto-generated from slugified name if omitted
    start_from: str = "blank"     # "blank" or "copy:<sectionId>"
    # v2: kind="location_block" creates a LOCATION_BLOCK section inside an
    # existing tab (tab_key required), templated from taxonomy_head's sub-heads.
    kind: str = "custom"          # "custom" | "location_block"
    taxonomy_head: str | None = None


class SectionUpdate(BaseModel):
    display_name: str | None = None
    tab_label: str | None = None
    is_hidden: bool | None = None
    column_config: list[dict[str, Any]] | None = None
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
