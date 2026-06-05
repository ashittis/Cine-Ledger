from __future__ import annotations
from pydantic import BaseModel, field_validator
from datetime import datetime, date
from decimal import Decimal
from app.models.entry import PaymentMode
from app.models.fund_release import FundDirection
from app.models.fund_request import FundRequestStatus


# ── FundRelease ──────────────────────────────────────────────────────────

class FundReleaseCreate(BaseModel):
    cashier_id: str
    amount: Decimal
    mode: PaymentMode
    direction: FundDirection = FundDirection.RELEASE
    reference_no: str | None = None
    note: str | None = None
    release_date: date | None = None  # defaults to today server-side
    fund_request_id: str | None = None

    @field_validator("amount")
    @classmethod
    def _amount_positive(cls, v: Decimal) -> Decimal:
        if v is None or v <= 0:
            raise ValueError("amount must be greater than 0")
        return v


class FundReleaseOut(BaseModel):
    id: str
    project_id: str
    cashier_id: str
    cashier_name: str | None = None
    released_by_id: str
    released_by_name: str | None = None
    amount: Decimal
    direction: FundDirection
    mode: PaymentMode
    reference_no: str | None = None
    note: str | None = None
    release_date: date
    fund_request_id: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


# ── FundRequest ──────────────────────────────────────────────────────────

class FundRequestCreate(BaseModel):
    amount_requested: Decimal
    note: str | None = None

    @field_validator("amount_requested")
    @classmethod
    def _amount_positive(cls, v: Decimal) -> Decimal:
        if v is None or v <= 0:
            raise ValueError("amount_requested must be greater than 0")
        return v


class FundRequestDecide(BaseModel):
    """Body for fulfil endpoint — accountant can override amount + mode + ref
    if they fulfil with a different number than requested."""
    amount: Decimal | None = None
    mode: PaymentMode
    reference_no: str | None = None
    note: str | None = None
    release_date: date | None = None

    @field_validator("amount")
    @classmethod
    def _amount_positive(cls, v: Decimal | None) -> Decimal | None:
        if v is not None and v <= 0:
            raise ValueError("amount must be greater than 0")
        return v


class FundRequestOut(BaseModel):
    id: str
    project_id: str
    cashier_id: str
    cashier_name: str | None = None
    amount_requested: Decimal
    note: str | None = None
    status: FundRequestStatus
    decided_by_id: str | None = None
    decided_by_name: str | None = None
    decided_at: datetime | None = None
    created_at: datetime
    fulfilled_by_release_id: str | None = None

    model_config = {"from_attributes": True}


# ── Cash Ledger response (merged passbook) ──────────────────────────────

class CashLedgerSummary(BaseModel):
    """Cash-position totals (Plane B). Distinct from budget figures (Plane A).
    Never combine these with budget_spent / budget_remaining in any UI.

    Field model (v2):
        gross_released  = Σ releases
        total_returned  = Σ returns
        net_advance     = gross_released − total_returned
        cash_spent      = Σ net_payable over CASH-mode entries only
        cash_in_hand    = net_advance − cash_spent
    """
    gross_released:  Decimal
    total_returned:  Decimal
    net_advance:     Decimal
    cash_spent:      Decimal
    cash_in_hand:    Decimal
    opening_balance: Decimal = Decimal(0)


class CashLedgerRow(BaseModel):
    # kind ∈ {"release", "return", "spend", "spend_noncash"}.
    # "spend_noncash" rows are informational — they appear in the passbook
    # (so the cashier sees every transaction they handled) but `out_amount`
    # is 0 and `balance` does not move, because the payment was wired
    # from HO's bank and never came out of the cashier's pocket.
    kind: str
    date: date
    particulars: str
    in_amount: Decimal
    out_amount: Decimal
    balance: Decimal
    ref: str | None = None
    id: str
    entry_id: str | None = None
    fund_release_id: str | None = None
    department: str | None = None
    # For UI rendering of non-cash spend rows (badge + tooltip).
    payment_mode: str | None = None


class CashLedgerResponse(BaseModel):
    summary: CashLedgerSummary
    rows: list[CashLedgerRow]


# ── Project-level per-cashier breakdown (§3.6) ──────────────────────────


class CashPositionByCashierRow(BaseModel):
    cashier_id: str
    cashier_name: str
    gross_released: Decimal
    total_returned: Decimal
    net_advance: Decimal
    cash_spent: Decimal
    cash_in_hand: Decimal
