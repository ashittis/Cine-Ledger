from datetime import datetime
from pydantic import BaseModel


class BudgetTemplateOut(BaseModel):
    id: str
    name: str
    description: str
    version: str
    is_default: bool
    structure: dict
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class BudgetTemplateSummary(BaseModel):
    """List-view shape: omits the (large) structure tree."""
    id: str
    name: str
    description: str
    version: str
    is_default: bool

    model_config = {"from_attributes": True}


class SeedFromTemplate(BaseModel):
    template_id: str


class SeedResult(BaseModel):
    template_id: str
    template_name: str
    lines_created: int
    locations_seeded: int
