from pydantic import BaseModel, field_validator
from datetime import datetime
from decimal import Decimal
from app.constants.expense_taxonomy import is_valid_head, is_valid_pair


class _BudgetLineBase(BaseModel):
    head_of_expense: str
    sub_head_of_expense: str
    particular_name: str
    # SVC Excel decomposition: Amount = no_of_units × qty_per_units × rate.
    # All four nullable to support flat-fee/package lines that only carry
    # budgeted_amount.
    unit: str | None = None
    no_of_units: Decimal | None = None
    qty_per_units: Decimal | None = None
    rate: Decimal | None = None
    # Shoot-location axis — NULL for non-shooting heads.
    location: str | None = None
    budgeted_amount: Decimal = Decimal(0)
    vendor_name: str = ""
    description: str = ""
    pan_number: str = ""
    gst_number: str = ""
    bank_account_name: str = ""
    bank_account_number: str = ""
    ifsc_code: str = ""
    # Vendor-registration free-text field (e.g. "Linked" / "Not linked").
    pan_aadhar_link_status: str = ""
    contact_number: str = ""
    email: str = ""
    hsn_code: str = ""
    aadhar_number: str = ""
    cgst_rate: Decimal = Decimal(0)
    sgst_rate: Decimal = Decimal(0)
    igst_rate: Decimal = Decimal(0)
    kind: str = "vendor"
    extra: dict = {}
    # UX parity with movie_budget_rows.
    color_class: str | None = None
    note: str | None = None

    @field_validator("particular_name")
    @classmethod
    def _particular_not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("particular_name must not be blank")
        return v.strip()

    @field_validator("budgeted_amount")
    @classmethod
    def _amount_nonneg(cls, v: Decimal) -> Decimal:
        if v is not None and v < 0:
            raise ValueError("budgeted_amount must be 0 or greater")
        return v

    @field_validator("no_of_units", "qty_per_units", "rate")
    @classmethod
    def _decomposition_nonneg(cls, v: Decimal | None) -> Decimal | None:
        if v is not None and v < 0:
            raise ValueError("must be 0 or greater")
        return v


def compute_amount(
    no_of_units: Decimal | None,
    qty_per_units: Decimal | None,
    rate: Decimal | None,
) -> Decimal | None:
    """Multiply the three decomposition fields if all are present; else None.

    Used by routers: if caller doesn't pass budgeted_amount (or passes 0)
    and provides all three of (no_of_units, qty_per_units, rate), we
    auto-fill budgeted_amount. Explicit overrides win.
    """
    if no_of_units is None or qty_per_units is None or rate is None:
        return None
    return (
        Decimal(no_of_units) * Decimal(qty_per_units) * Decimal(rate)
    ).quantize(Decimal("0.01"))


class BudgetLineCreate(_BudgetLineBase):
    @field_validator("head_of_expense")
    @classmethod
    def _head_not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("head_of_expense must not be blank")
        return v.strip()

    @field_validator("sub_head_of_expense")
    @classmethod
    def _sub_not_blank(cls, v: str) -> str:
        # Project-scoped (head, sub_head) validation happens in the router where
        # the project (and its custom_taxonomy) is in scope. Here we only ensure
        # the value isn't blank.
        if not v or not v.strip():
            raise ValueError("sub_head_of_expense must not be blank")
        return v.strip()


class BudgetBulkCreate(BaseModel):
    lines: list[BudgetLineCreate]


class BudgetLineUpdate(BaseModel):
    # Identity fields are editable on saved lines. head/sub are validated as a
    # pair in the router (only when both are provided).
    head_of_expense: str | None = None
    sub_head_of_expense: str | None = None
    particular_name: str | None = None
    unit: str | None = None
    no_of_units: Decimal | None = None
    qty_per_units: Decimal | None = None
    rate: Decimal | None = None
    budgeted_amount: Decimal | None = None
    vendor_name: str | None = None
    description: str | None = None
    pan_number: str | None = None
    gst_number: str | None = None
    bank_account_name: str | None = None
    bank_account_number: str | None = None
    ifsc_code: str | None = None
    pan_aadhar_link_status: str | None = None
    contact_number: str | None = None
    email: str | None = None
    hsn_code: str | None = None
    aadhar_number: str | None = None
    cgst_rate: Decimal | None = None
    sgst_rate: Decimal | None = None
    igst_rate: Decimal | None = None
    kind: str | None = None
    extra: dict | None = None
    color_class: str | None = None
    note: str | None = None

    @field_validator("budgeted_amount", "no_of_units", "qty_per_units", "rate")
    @classmethod
    def _nonneg(cls, v):
        if v is not None and v < 0:
            raise ValueError("must be 0 or greater")
        return v


class VendorDocOut(BaseModel):
    """A document attached to a vendor (budget line) — enough for the Vendor
    Registration table to render a clickable view/download chip per copy."""
    id: str
    doc_type: str
    file_name: str

    model_config = {"from_attributes": True}


class BudgetLineOut(_BudgetLineBase):
    id: str
    project_id: str
    code: str | None = None
    documents: list[VendorDocOut] = []
    paid_amount: Decimal = Decimal(0)
    # Σ amount_to_be_paid (base only, excluding GST/TDS) across this line's
    # PAID-PR entries. Feeds the New-PR "Advanced / Paid Till Date" auto-fill.
    paid_base_amount: Decimal = Decimal(0)
    # Informational: Σ Cash Ledger spends (non-PR CASH-mode entries) tagged to
    # this budget line. Does NOT count toward `paid_amount` or `balance` —
    # those reflect PR-paid amounts only. Surfaced so the Budget Breakdown
    # table can render a "Float spends" column alongside "Paid".
    float_spend_amount: Decimal = Decimal(0)
    balance: Decimal = Decimal(0)
    entry_count: int = 0
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SubHeadRollup(BaseModel):
    sub_head_of_expense: str
    budgeted: Decimal = Decimal(0)
    paid: Decimal = Decimal(0)
    balance: Decimal = Decimal(0)
    line_count: int = 0


class HeadRollup(BaseModel):
    head_of_expense: str
    budgeted: Decimal = Decimal(0)
    paid: Decimal = Decimal(0)
    balance: Decimal = Decimal(0)
    sub_heads: list[SubHeadRollup] = []


class BudgetSummaryOut(BaseModel):
    heads: list[HeadRollup] = []
    total_budgeted: Decimal = Decimal(0)
    total_paid: Decimal = Decimal(0)
    total_balance: Decimal = Decimal(0)
