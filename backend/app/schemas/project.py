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

    model_config = {"from_attributes": True}
