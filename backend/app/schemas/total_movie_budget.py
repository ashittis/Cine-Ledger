"""Schemas for the rebuilt Total Movie Budget sheet (isolated from budget_lines).

Columns: head · sub head · description · vendor/party · budgeted · paid · balance.
`paid` (PAID-PR spend matched by head/sub/vendor) and `balance` are derived.
"""
from pydantic import BaseModel, field_validator
from datetime import datetime
from decimal import Decimal


class TotalMovieBudgetLineBase(BaseModel):
    head_of_expense: str
    sub_head_of_expense: str
    description: str = ""
    vendor_party: str = ""
    budgeted_amount: Decimal = Decimal(0)

    @field_validator("budgeted_amount")
    @classmethod
    def _amount_nonneg(cls, v: Decimal) -> Decimal:
        if v is not None and v < 0:
            raise ValueError("budgeted_amount must be 0 or greater")
        return v


class TotalMovieBudgetLineCreate(TotalMovieBudgetLineBase):
    @field_validator("head_of_expense")
    @classmethod
    def _head_not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("head_of_expense must not be blank")
        return v.strip()

    @field_validator("sub_head_of_expense")
    @classmethod
    def _sub_not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("sub_head_of_expense must not be blank")
        return v.strip()


class TotalMovieBudgetBulkCreate(BaseModel):
    lines: list[TotalMovieBudgetLineCreate]


class TotalMovieBudgetLineUpdate(BaseModel):
    head_of_expense: str | None = None
    sub_head_of_expense: str | None = None
    description: str | None = None
    vendor_party: str | None = None
    budgeted_amount: Decimal | None = None

    @field_validator("budgeted_amount")
    @classmethod
    def _amount_nonneg(cls, v: Decimal | None) -> Decimal | None:
        if v is not None and v < 0:
            raise ValueError("budgeted_amount must be 0 or greater")
        return v


class TotalMovieBudgetLineOut(TotalMovieBudgetLineBase):
    id: str
    project_id: str
    # Derived: Σ PAID-PR spend matched by (head, sub, vendor); balance = budgeted − paid.
    paid: Decimal = Decimal(0)
    balance: Decimal = Decimal(0)
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class TMBSubHeadRollup(BaseModel):
    sub_head_of_expense: str
    budgeted: Decimal = Decimal(0)
    paid: Decimal = Decimal(0)
    balance: Decimal = Decimal(0)
    line_count: int = 0


class TMBHeadRollup(BaseModel):
    head_of_expense: str
    budgeted: Decimal = Decimal(0)
    paid: Decimal = Decimal(0)
    balance: Decimal = Decimal(0)
    sub_heads: list[TMBSubHeadRollup] = []


class TotalMovieBudgetSummaryOut(BaseModel):
    heads: list[TMBHeadRollup] = []
    total_budgeted: Decimal = Decimal(0)
    total_paid: Decimal = Decimal(0)
    total_balance: Decimal = Decimal(0)
