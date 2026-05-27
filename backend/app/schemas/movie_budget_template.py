"""Pydantic schemas for Movie Budget templates."""
from datetime import datetime
from typing import Any
from pydantic import BaseModel, ConfigDict, Field


class TemplateRowOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    template_id: str
    row_order: int
    row_type: str
    group_id: str | None = None
    acct_number: str | None = None
    description: str | None = None
    unit: str | None = None
    color_class: str | None = None
    is_locked: bool = False
    section_label: str | None = None


class TemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    description: str | None = None
    is_workbook: bool = False
    section_type: str | None = None
    display_name: str | None = None
    column_config: list[dict[str, Any]] = Field(default_factory=list)
    created_by_id: str
    created_at: datetime
    updated_at: datetime
    rows: list[TemplateRowOut] = Field(default_factory=list)


class TemplateListItem(BaseModel):
    """Lighter shape for list endpoint — drops `rows`."""
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    description: str | None = None
    is_workbook: bool = False
    section_type: str | None = None
    display_name: str | None = None
    created_by_id: str
    created_at: datetime
    updated_at: datetime


class TemplateCreate(BaseModel):
    name: str
    description: str | None = None
    # One of these MUST be set:
    #   source_section_id — capture a single section
    #   project_id        — capture the whole workbook (is_workbook=True)
    source_section_id: str | None = None
    project_id: str | None = None


class TemplateUpdate(BaseModel):
    name: str | None = None
    description: str | None = None


class ApplyTemplateRequest(BaseModel):
    template_id: str
