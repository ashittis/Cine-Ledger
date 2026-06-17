from pydantic import BaseModel, field_validator, model_validator
from datetime import datetime, date
from decimal import Decimal
from app.models.entry import EntryStatus, PaymentMode
from app.models.document import DocumentType

_NONNEG = (
    "budget_allocated", "advance_paid", "amount_to_be_paid",
    "gst_amount", "tds_amount",
    "cgst_amount", "sgst_amount", "igst_amount",
    "pending_amount",
)
_RATES = ("cgst_rate", "sgst_rate", "igst_rate", "tds_rate")


class EntryCreate(BaseModel):
    entry_date: date
    vendor_name: str
    category: str
    description: str
    department: str | None = None
    budget_allocated: Decimal = Decimal(0)
    total_bill_amount: Decimal
    advance_paid: Decimal = Decimal(0)
    balance_amt_payable: Decimal = Decimal(0)
    amount_to_be_paid: Decimal
    gst_amount: Decimal = Decimal(0)
    tds_amount: Decimal = Decimal(0)
    cgst_rate: Decimal = Decimal(0)
    cgst_amount: Decimal = Decimal(0)
    sgst_rate: Decimal = Decimal(0)
    sgst_amount: Decimal = Decimal(0)
    igst_rate: Decimal = Decimal(0)
    igst_amount: Decimal = Decimal(0)
    tds_rate: Decimal = Decimal(0)
    pending_amount: Decimal = Decimal(0)
    bank_account_name: str = ""
    bank_account_number: str = ""
    ifsc_code: str = ""
    pan_number: str = ""
    gst_number: str = ""
    contact_number: str = ""
    email: str = ""
    hsn_code: str = ""
    remarks: str = ""
    has_bill_copy: bool = False
    has_aadhar_gst_copy: bool = False
    has_agreement_copy: bool = False
    payment_mode: PaymentMode
    head_of_expense: str | None = None
    sub_head_of_expense: str | None = None
    location: str | None = None
    particular_name: str | None = None
    budget_line_id: str | None = None
    # v4 Phase 4 — advance reconciliation flag. Defaults False; only set True
    # for department-wise breakdown rows of a prior ADVANCE PR (excluded from
    # the budget spend aggregator).
    is_advance_breakdown: bool = False
    advance_pr_id: str | None = None
    extra: dict = {}

    @field_validator("vendor_name", "category", "description")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("must not be blank")
        return v.strip()

    @field_validator("total_bill_amount")
    @classmethod
    def _bill_positive(cls, v: Decimal) -> Decimal:
        if v is not None and v <= 0:
            raise ValueError("total_bill_amount must be greater than 0")
        return v

    @field_validator(*_NONNEG)
    @classmethod
    def _non_negative(cls, v: Decimal) -> Decimal:
        if v is not None and v < 0:
            raise ValueError("must be 0 or greater")
        return v

    @field_validator(*_RATES)
    @classmethod
    def _rate_range(cls, v: Decimal) -> Decimal:
        if v is not None and not (0 <= v <= 100):
            raise ValueError("rate must be between 0 and 100")
        return v

    @model_validator(mode="after")
    def _roll_up_gst_total(self):
        # If the client did not send a gst_amount (or sent 0) but DID supply
        # component amounts, treat gst_amount as the rolled-up total. Lets
        # legacy callers / partial payloads stay correct.
        components = (self.cgst_amount or Decimal(0)) + (self.sgst_amount or Decimal(0)) + (self.igst_amount or Decimal(0))
        if (not self.gst_amount or self.gst_amount == 0) and components > 0:
            self.gst_amount = components
        return self


class EntryUpdate(BaseModel):
    vendor_name: str | None = None
    category: str | None = None
    description: str | None = None
    department: str | None = None
    budget_allocated: Decimal | None = None
    total_bill_amount: Decimal | None = None
    advance_paid: Decimal | None = None
    balance_amt_payable: Decimal | None = None
    amount_to_be_paid: Decimal | None = None
    gst_amount: Decimal | None = None
    tds_amount: Decimal | None = None
    cgst_rate: Decimal | None = None
    cgst_amount: Decimal | None = None
    sgst_rate: Decimal | None = None
    sgst_amount: Decimal | None = None
    igst_rate: Decimal | None = None
    igst_amount: Decimal | None = None
    tds_rate: Decimal | None = None
    pending_amount: Decimal | None = None
    bank_account_name: str | None = None
    bank_account_number: str | None = None
    ifsc_code: str | None = None
    pan_number: str | None = None
    gst_number: str | None = None
    contact_number: str | None = None
    email: str | None = None
    hsn_code: str | None = None
    remarks: str | None = None
    has_bill_copy: bool | None = None
    has_aadhar_gst_copy: bool | None = None
    has_agreement_copy: bool | None = None
    payment_mode: PaymentMode | None = None
    head_of_expense: str | None = None
    sub_head_of_expense: str | None = None
    location: str | None = None
    particular_name: str | None = None
    budget_line_id: str | None = None
    is_advance_breakdown: bool | None = None
    advance_pr_id: str | None = None
    extra: dict | None = None

    @field_validator("vendor_name", "category", "description")
    @classmethod
    def _not_blank(cls, v):
        if v is not None and not v.strip():
            raise ValueError("must not be blank")
        return v.strip() if v is not None else v

    @field_validator("total_bill_amount")
    @classmethod
    def _bill_positive(cls, v):
        if v is not None and v <= 0:
            raise ValueError("total_bill_amount must be greater than 0")
        return v

    @field_validator(*_NONNEG)
    @classmethod
    def _non_negative(cls, v):
        if v is not None and v < 0:
            raise ValueError("must be 0 or greater")
        return v

    @field_validator(*_RATES)
    @classmethod
    def _rate_range(cls, v):
        if v is not None and not (0 <= v <= 100):
            raise ValueError("rate must be between 0 and 100")
        return v


class FlagRequest(BaseModel):
    note: str


class DocumentOut(BaseModel):
    id: str
    file_name: str
    mime_type: str
    size_bytes: int
    doc_type: DocumentType
    uploaded_at: datetime

    model_config = {"from_attributes": True}


class AuditLogOut(BaseModel):
    id: str
    action: str
    created_at: datetime
    user_name: str = ""

    model_config = {"from_attributes": True}


class EntryOut(BaseModel):
    id: str
    entry_number: int
    project_id: str
    entry_date: date
    vendor_name: str
    category: str
    description: str
    department: str | None
    head_of_expense: str | None = None
    sub_head_of_expense: str | None = None
    location: str | None = None
    particular_name: str | None = None
    budget_line_id: str | None = None
    budget_allocated: Decimal
    total_bill_amount: Decimal
    advance_paid: Decimal
    balance_amt_payable: Decimal
    amount_to_be_paid: Decimal
    gst_amount: Decimal
    tds_amount: Decimal
    cgst_rate: Decimal = Decimal(0)
    cgst_amount: Decimal = Decimal(0)
    sgst_rate: Decimal = Decimal(0)
    sgst_amount: Decimal = Decimal(0)
    igst_rate: Decimal = Decimal(0)
    igst_amount: Decimal = Decimal(0)
    tds_rate: Decimal = Decimal(0)
    pending_amount: Decimal = Decimal(0)
    net_payable: Decimal
    bank_account_name: str
    bank_account_number: str
    ifsc_code: str
    pan_number: str
    gst_number: str
    contact_number: str = ""
    email: str = ""
    hsn_code: str = ""
    remarks: str = ""
    has_bill_copy: bool
    has_aadhar_gst_copy: bool
    has_agreement_copy: bool
    has_cancelled_cheque: bool = False
    payment_mode: PaymentMode
    status: EntryStatus
    flag_note: str | None
    created_by_id: str
    reviewed_by_id: str | None
    submitted_at: datetime | None
    reviewed_at: datetime | None
    released_at: datetime | None
    created_at: datetime
    updated_at: datetime
    payment_batch_id: str | None = None
    payment_req_no: int | None = None
    released_amount: Decimal = Decimal(0)
    is_advance_breakdown: bool = False
    advance_pr_id: str | None = None
    extra: dict = {}
    documents: list[DocumentOut] = []
    audit_logs: list[AuditLogOut] = []
    created_by_name: str = ""

    model_config = {"from_attributes": True}


class EntryListResponse(BaseModel):
    entries: list[EntryOut]
    total: int
    page: int
    pages: int
    total_amount: Decimal = Decimal(0)
    total_gst: Decimal = Decimal(0)
    total_net_payable: Decimal = Decimal(0)
